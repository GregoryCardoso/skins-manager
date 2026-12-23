'use strict';

// QA 17.3 (D441): craft salvo frente a venda, desfazer venda, consumo por contrato, exclusão, desfazer importação, loja inativa, só de
// compra, moeda mudada e excluída, catálogo que não aceita mais, nomes nas bordas e invariantes. Banco em memória, CSFloat simulado.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { getDb, closeDb } = require('../../src/config/database');
const { TU, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');
const { importCatalogFixture } = require('../helpers/catalog');
const { KEY, meBody, fakeTrade, routedFetch } = require('../helpers/csfloatFixtures');
const { routedListings } = require('../helpers/listingFixtures');
const priceRateMemory = require('../../src/services/valuation/priceRateMemory');
const { createApp } = require('../../src/app');

jest.setTimeout(60000);
const NOW = new Date('2026-11-22T15:00:00.000Z');
let app;
let state;

beforeEach(() => {
  freshDb();
  importCatalogFixture();
  seedTradeUpCatalog();
  state = { me: meBody(), trades: [], transactions: [] };
  app = createApp({ now: () => new Date(NOW), fetchFn: routedFetch(state), sleepFn: async () => {} });
});
afterAll(() => closeDb());

const send = (method, url, body = {}) => request(app)[method](url).set('Content-Type', 'application/json').send(body);
const data = async (promise, status = 200) => {
  const res = await promise;
  expect([res.status, res.body.error]).toEqual([status, undefined]);
  return res.body.data;
};
const save = (craft, name = 'QA') => data(send('post', '/api/crafts', { name, craft }), 201);
const get = (id) => data(request(app).get(`/api/crafts/${id}`));
const list = async () => (await data(request(app).get('/api/crafts'))).crafts;
const make = (extra = {}) => createItemViaApi(app, purchaseBody({
  catalogId: TU.A_MS1, floatValue: 0.3, variant: 'NORMAL', purchasePriceCents: 100, acquiredAt: '2026-11-10T12:00:00.000Z', ...extra,
}));
const stockOf = (items) => ({ inputs: items.map((i) => ({ source: 'STOCK', itemId: i.id })) });

test('item vendido fica indisponível; desfeita a venda, o craft volta a calcular', async () => {
  const item = await make();
  const saved = await save(stockOf([item]));
  await data(send('post', `/api/items/${item.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: '2026-11-20T12:00:00.000Z' }));
  const sold = await get(saved.id);
  expect(sold.evaluation).toMatchObject({ status: 'BLOCKED', errors: [{ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'SOLD' }] });
  expect(sold.evaluation.inputs[0]).toMatchObject({ itemId: item.id, name: item.name, cost: { usdCents: null }, sale: null });
  await data(send('post', `/api/items/${item.id}/unsell`));
  const back = await get(saved.id);
  expect(back.evaluation).toMatchObject({ status: 'PARTIAL', errors: [] });
  expect(back.evaluation.inputs[0].unavailable).toBeNull();
});

test('entradas consumidas por um contrato registrado ficam CONSUMED; desfeito o contrato, voltam', async () => {
  const items = [];
  for (let i = 0; i < 10; i += 1) items.push(await make());
  const saved = await save(stockOf(items));
  const registered = await data(send('post', '/api/trade-ups', {
    inputItemIds: items.map((i) => i.id), contractAt: '2026-11-20T12:00:00.000Z', result: { catalogId: TU.A_R1, floatValue: 0.05 },
  }), 201);
  const consumed = await get(saved.id);
  expect(consumed.evaluation.inputs.map((i) => i.unavailable)).toEqual(Array(10).fill('CONSUMED'));
  expect((await list())[0]).toMatchObject({ unavailableCount: 10, status: 'BLOCKED' });
  await data(send('post', `/api/operations/${registered.operation.id}/undo`));
  expect((await get(saved.id)).evaluation.errors).toEqual([]);
});

test('desfazer a importação que criou o item: o craft não impede e fica com o retrato', async () => {
  await data(send('put', '/api/integrations/csfloat/api-key', { apiKey: KEY }));
  state.trades = [fakeTrade({ id: '7301' })];
  const { batch } = await data(send('post', '/api/imports/csfloat/run', { cutoffAt: '2026-11-01T00:00:00.000Z' }));
  const imported = (await data(request(app).get('/api/items'))).items.find((i) => i.externalSource);
  const saved = await save(stockOf([imported]));
  const preview = await data(request(app).get(`/api/imports/batches/${batch.id}/undo-preview`));
  expect(preview).toMatchObject({ undoable: true, blockers: [] });
  await data(send('post', `/api/imports/batches/${batch.id}/undo`, { confirmWarnings: true }));
  const after = await get(saved.id);
  expect(after.evaluation.inputs[0]).toMatchObject({ unavailable: 'DELETED', itemId: null, name: imported.name });
  expect(getDb().pragma('foreign_key_check')).toEqual([]);
});

test('loja inativa e só de compra continuam valendo com aviso; moeda mudada converte da gravada; excluída volta à padrão', async () => {
  const shop = await data(send('post', '/api/stores', { name: 'Revenda', currency: 'USD', saleFeeType: 'DEDUCTED', saleFeeRate: 0.1, sellsHere: true }), 201);
  const items = [];
  for (let i = 0; i < 10; i += 1) items.push(await make());
  const probe = await data(send('post', '/api/crafts/evaluate', { craft: stockOf(items) }));
  const [first] = probe.outcomes;
  const ref = { catalogId: first.catalogIds[0], exterior: first.predictedExterior, stattrak: false };
  const saved = await save({ ...stockOf(items), saleStoreId: shop.id, outcomePrices: [{ ...ref, price: { cents: 1000, currency: 'USD' } }] });
  const netOf = (c) => c.evaluation.outcomes.find((o) => o.outcomeKey === first.outcomeKey).netUsdCents;
  expect(netOf(saved)).toBe(900);

  await data(send('patch', `/api/stores/${shop.id}`, { isActive: false }));
  let read = await get(saved.id);
  expect(read.evaluation.warnings).toContainEqual({ type: 'STORE_NOT_FOR_SALE', storeId: shop.id });
  expect(netOf(read)).toBe(900);
  await data(send('patch', `/api/stores/${shop.id}`, { isActive: true, sellsHere: false }));
  expect((await get(saved.id)).evaluation.warnings).toContainEqual({ type: 'STORE_NOT_FOR_SALE', storeId: shop.id });

  await data(send('put', '/api/settings/fx-rate', { usdBrlRate: 5 }));
  await data(send('patch', `/api/stores/${shop.id}`, { sellsHere: true, currency: 'BRL' }));
  read = await get(saved.id);
  expect(read.craft.outcomePrices[0].price).toEqual({ cents: 1000, currency: 'USD' });
  expect(netOf(read)).toBe(900);

  await data(request(app).delete(`/api/stores/${shop.id}`));
  read = await get(saved.id);
  expect(read.craft.saleStoreId).toBeNull();
  expect(read.evaluation.saleStore.source).not.toBe('CHOSEN');
  expect(read.craft.outcomePrices[0]).toMatchObject({ storeId: null, price: { cents: 1000, currency: 'USD' } });
});

test('variante que o catálogo não aceita mais: listar e abrir funcionam; avaliar e salvar o que foi aberto também', async () => {
  const saved = await save({ inputs: [{ source: 'CATALOG', catalogId: TU.A_MS1, floatValue: 0.3, variant: 'STATTRAK' }] });
  getDb().prepare('UPDATE catalog_items SET has_stattrak = 0 WHERE id = ?').run(TU.A_MS1);
  const read = await get(saved.id);
  expect(read.evaluation.errors).toEqual([{ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'NOT_VALID_IN_CATALOG' }]);
  expect((await list())[0]).toMatchObject({ unavailableCount: 1, status: 'BLOCKED' });
  expect((await data(send('post', '/api/crafts/evaluate', { craft: read.craft }))).errors).toEqual([{ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'NOT_VALID_IN_CATALOG' }]);
  await data(send('put', `/api/crafts/${saved.id}`, { name: 'x', craft: read.craft }));
  expect((await send('post', '/api/crafts/prices/fetch', { craft: read.craft })).body.error?.code).not.toBe('VARIANT_NOT_AVAILABLE');
});

test('nomes: 100 caracteres, emojis, repetidos e só espaços ou quebras', async () => {
  const craft = { inputs: [{ source: 'CATALOG', catalogId: TU.A_MS1, floatValue: 0.3 }] };
  expect((await save(craft, 'x'.repeat(100))).name).toHaveLength(100);
  expect((await save(craft, `  ${'y'.repeat(100)}  `)).name).toHaveLength(100);
  await save(craft, '🔫'.repeat(50));
  await save(craft, 'igual');
  await save(craft, 'igual');
  expect((await list()).filter((c) => c.name === 'igual')).toHaveLength(2);
  expectError(await send('post', '/api/crafts', { name: '\t\n ', craft }), 400, 'REQUIRED_FIELD', { field: 'name' });
  expectError(await send('post', '/api/crafts', { name: 123, craft }), 400, 'INVALID_FIELD', { field: 'name' });
});

test('substituir um craft já excluído não recria nada; excluir duas vezes dá 404', async () => {
  const craft = { inputs: [{ source: 'CATALOG', catalogId: TU.A_MS1, floatValue: 0.3 }] };
  const saved = await save(craft);
  await data(request(app).delete(`/api/crafts/${saved.id}`));
  expectError(await send('put', `/api/crafts/${saved.id}`, { name: 'x', craft }), 404, 'CRAFT_NOT_FOUND');
  expectError(await request(app).delete(`/api/crafts/${saved.id}`), 404, 'CRAFT_NOT_FOUND');
  expect(getDb().prepare('SELECT COUNT(*) AS n FROM craft_plans').get().n).toBe(0);
});

test('salvar, abrir, listar, sugerir e buscar preços não mudam itens, saldos, estatísticas nem lucro real', async () => {
  const items = [];
  for (let i = 0; i < 10; i += 1) items.push(await make());
  await data(send('put', '/api/integrations/csfloat/api-key', { apiKey: KEY }));
  priceRateMemory.resetForTests();
  app = createApp({ now: () => new Date(NOW), fetchFn: routedListings({}), sleepFn: async () => {} });
  const snapshot = async () => {
    const out = {};
    for (const url of ['/api/items', '/api/items/sales-stats', '/api/profit/summary', '/api/stores', '/api/trade-ups']) {
      // O valor de mercado informativo lê o cache de preços, que a busca preenche (é o esperado): fica fora da comparação.
      out[url] = JSON.parse(JSON.stringify((await request(app).get(url)).body, (key, value) => (/^market/i.test(key) ? undefined : value)));
    }
    for (const t of ['items', 'item_operations', 'store_balances', 'deposits', 'withdrawals', 'stores', 'settings']) {
      out[t] = getDb().prepare(`SELECT * FROM ${t}`).all();
    }
    return out;
  };
  const before = await snapshot();
  const saved = await save(stockOf(items));
  await get(saved.id);
  await list();
  await data(request(app).get('/api/crafts/suggestions'));
  await data(send('post', '/api/crafts/prices/fetch', { craft: saved.craft }));
  await data(send('post', '/api/crafts/prices/fetch', { suggestions: { includeHolding: true } }));
  await data(request(app).delete(`/api/crafts/${saved.id}`));
  expect(await snapshot()).toEqual(before);
});
