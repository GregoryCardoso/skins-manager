const fs = require('fs');
const os = require('os');
const path = require('path');

// Etapa 15 (QA): exportar e importar de volta um banco com uma conversão em lembrança REAL (feita pela API) ativa e depois desfeita:
// operação, vínculos, tokens, componentes, saldo da Steam e desfazer continuam funcionando depois da importação. Banco em arquivo temporário.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-backup-v29qa-'));
const dbFile = path.join(dir, 'inventory.sqlite');
jest.setTimeout(60000);
let request;
let database;
let app;
let CAT;

beforeAll(() => {
  jest.resetModules();
  process.env.DB_PATH = dbFile;
  request = require('supertest');
  database = require('../../src/config/database');
  ({ CAT } = require('../helpers/catalog'));
  require('../../src/services/catalogService').setDefaultCatalogValidation({ minRows: {}, maxSkippedRatio: 1, requireSkinShape: false });
  database.getDb();
  require('../helpers/catalog').importCatalogFixture();
  app = require('../../src/app').createApp({ backupMaxBytes: 60 * 1024 * 1024, now: () => new Date('2026-11-19T15:00:00.000Z') });
});

afterAll(() => {
  database.closeDb();
  process.env.DB_PATH = ':memory:';
  fs.rmSync(dir, { recursive: true, force: true });
});

const binary = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};
const exportBuffer = async () => (await request(app).get('/api/backup/export').buffer(true).parse(binary)).body;
const octet = (buf) => request(app).post('/api/backup/import').set('Content-Type', 'application/octet-stream').send(buf);
const json = async (url) => (await request(app).get(url)).body.data;
const post = (url, body = {}) => request(app).post(url).send(body);
const storeIdOf = async (name) => (await json('/api/stores')).find((s) => s.name === name).id;

test('conversão ativa: exportar, apagar tudo, importar; a conversão e o desfazer funcionam; o saldo da Steam bate; exportar a desfeita e importar', async () => {
  const steam = await storeIdOf('Steam');
  const csf = await storeIdOf('CSFloat');
  expect((await request(app).patch(`/api/stores/${steam}`).send({ currency: 'BRL' })).status).toBe(200); // instalação nova: Steam em USD
  expect((await request(app).put('/api/settings/steam-store').send({ storeId: steam })).status).toBe(200);
  await request(app).put('/api/settings/fx-rate').send({ usdBrlRate: 5 });
  const created = await post('/api/items', {
    catalogId: CAT.AK_REDLINE, acquisitionType: 'COMPRA', purchaseStoreId: csf, purchasePriceCents: 1000, acquiredAt: '2026-11-10T12:00:00.000Z',
    exterior: 'FT', floatValue: 0.2, components: [{ kind: 'STICKER', catalogId: CAT.STICKER_TITAN, slot: 0 }, { kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 5 }],
  });
  expect(created.status).toBe(201);
  const akId = created.body.data.id;
  const before = await json('/api/profit/summary');
  const done = await post(`/api/items/${akId}/convert-souvenir`, {
    convertedAt: '2026-11-15T12:00:00.000Z', paidPriceCents: 1000, fxRateAtPurchase: 5, stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 0 }], note: 'major',
  });
  expect(done.body.error ?? null).toBeNull();
  const { operation, tokenItemId } = done.body.data;
  const activeProfit = await json('/api/profit/summary');
  const activeItem = await json(`/api/items/${akId}`);

  const backup = await exportBuffer();
  // Estado diferente antes de importar: tudo some do banco atual.
  const db = database.getDb();
  db.prepare('PRAGMA foreign_keys = OFF').run();
  for (const table of ['item_operation_links', 'item_components', 'item_operations', 'items']) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare('PRAGMA foreign_keys = ON').run();
  expect((await json('/api/items')).items).toEqual([]);

  const res = await octet(backup);
  expect(res.status).toBe(200);
  expect(database.getDb().pragma('foreign_key_check')).toEqual([]);
  const restoredItem = await json(`/api/items/${akId}`);
  expect(restoredItem).toMatchObject({ variant: 'SOUVENIR', forSaleSince: '2026-11-15T12:00:00.000Z', convertedToSouvenir: { operationId: operation.id } });
  expect(restoredItem.cost).toEqual(activeItem.cost);
  expect(restoredItem.components.map((c) => [c.kind, c.catalogId, c.origin])).toEqual(activeItem.components.map((c) => [c.kind, c.catalogId, c.origin]));
  expect(await json(`/api/items/${tokenItemId}`)).toMatchObject({ status: 'CONSUMIDO', purchasePriceCents: 1000, consumedIn: { kind: 'SOUVENIR_CONVERSION', targetItemId: akId } });
  const restoredProfit = await json('/api/profit/summary');
  expect(restoredProfit.realProfitUsdCents).toBe(activeProfit.realProfitUsdCents);
  expect(restoredProfit.stockUsdCents).toBe(activeProfit.stockUsdCents);
  expect(restoredProfit.balancesByStore.map((b) => b.availableCents)).toEqual(activeProfit.balancesByStore.map((b) => b.availableCents));

  // Desfazer depois da importação.
  const undone = await post(`/api/operations/${operation.id}/undo`);
  expect(undone.status).toBe(200);
  const back = await json('/api/profit/summary');
  expect(back.stockUsdCents).toBe(before.stockUsdCents);
  expect(back.realProfitUsdCents).toBe(before.realProfitUsdCents);
  expect((await json(`/api/items/${akId}`))).toMatchObject({ variant: 'NORMAL', convertedToSouvenir: null });

  // Exportar com a conversão desfeita e importar de volta.
  const undoneBackup = await exportBuffer();
  database.getDb().prepare("UPDATE items SET variant = 'STATTRAK' WHERE id = ?").run(akId); // estado diferente
  expect((await octet(undoneBackup)).status).toBe(200);
  const history = await json(`/api/items/${akId}/operations`);
  expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({ kind: 'SOUVENIR_CONVERSION', undoneAt: expect.any(String) });
  expect(history[0].detail.souvenir).toMatchObject({ paymentUndone: true, payment: { priceCents: 1000, fxRate: 5 } });
  expect((await request(app).get(`/api/items/${tokenItemId}`)).status).toBe(404);
  expect(await json(`/api/items/${akId}`)).toMatchObject({ variant: 'NORMAL', souvenirConversion: { allowed: true } });
  // Converter de novo depois da importação.
  expect((await post(`/api/items/${akId}/convert-souvenir`, { convertedAt: '2026-11-16T12:00:00.000Z', paidPriceCents: 1000, fxRateAtPurchase: 5 })).status).toBe(201);
});
