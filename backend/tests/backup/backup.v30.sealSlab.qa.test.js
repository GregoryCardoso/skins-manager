const fs = require('fs');
const os = require('os');
const path = require('path');

// 15.3 (QA): ida e volta do backup com uma selagem feita pela API (ativa e desfeita): operação, vínculos, unidades e números idênticos.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-backup-v30-qa-'));
const dbFile = path.join(dir, 'inventory.sqlite');
jest.setTimeout(120000);
let request;
let database;
let app;

beforeAll(() => {
  jest.resetModules();
  process.env.DB_PATH = dbFile;
  request = require('supertest');
  database = require('../../src/config/database');
  require('../../src/services/catalogService').setDefaultCatalogValidation({ minRows: {}, maxSkippedRatio: 1, requireSkinShape: false });
  app = require('../../src/app').createApp({ backupMaxBytes: 60 * 1024 * 1024, now: () => new Date('2026-12-21T12:00:00.000Z') });
  database.getDb();
  require('../helpers/catalog').importCatalogFixture();
});

afterAll(() => {
  database.closeDb();
  process.env.DB_PATH = ':memory:';
  fs.rmSync(dir, { recursive: true, force: true });
});

const octet = (buf) => request(app).post('/api/backup/import').set('Content-Type', 'application/octet-stream').send(buf);
const json = (method, url, body) => request(app)[method](url).set('Content-Type', 'application/json').send(body);
const exportBackup = async () => {
  const chunks = [];
  return (await request(app).get('/api/backup/export').buffer(true).parse((r, cb) => {
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => cb(null, Buffer.concat(chunks)));
  })).body;
};
const snapshot = () => {
  const db = database.getDb();
  return {
    ops: db.prepare('SELECT id, kind, outcome, occurred_at, undone_at, detail_json FROM item_operations ORDER BY id').all(),
    links: db.prepare('SELECT operation_id, item_id, role FROM item_operation_links ORDER BY id').all(),
    items: db.prepare('SELECT id, name, status, acquisition_type, consumed_at FROM items ORDER BY id').all(),
  };
};

test('backup com a selagem ativa e depois com ela desfeita volta idêntico', async () => {
  const db = database.getDb();
  const steam = db.prepare("SELECT id FROM stores WHERE name = 'Steam'").get().id;
  const csf = db.prepare("SELECT id FROM stores WHERE name = 'CSFloat'").get().id;
  db.prepare('UPDATE settings SET steam_store_id = ?, usd_brl_rate = 5').run(steam);
  const created = await json('post', '/api/items', {
    catalogId: 'sticker-titan-kato14', acquisitionType: 'COMPRA', purchaseStoreId: csf, purchasePriceCents: 200, acquiredAt: '2026-11-10T12:00:00.000Z',
  });
  expect(created.status).toBe(201);
  const sealed = await json('post', `/api/items/${created.body.data.id}/seal-slab`, { sealedAt: '2026-11-15T12:00:00.000Z', paidPriceCents: 1100 });
  expect([sealed.status, sealed.body.error]).toEqual([201, undefined]);

  // Ativa.
  const before = snapshot();
  expect(before.ops.map((o) => o.kind)).toEqual(['SEAL_SLAB']);
  expect(before.links).toHaveLength(3);
  const profitBefore = (await request(app).get('/api/profit/summary')).body.data;
  const file = await exportBackup();
  database.getDb().prepare('DELETE FROM item_operation_links').run();
  database.getDb().prepare('DELETE FROM item_operations').run();
  const res = await octet(file);
  expect(res.status).toBe(200);
  expect(res.body.data).toMatchObject({ fileVersion: 33, schemaVersion: 33, migrationsApplied: [] });
  expect(snapshot()).toEqual(before);
  expect((await request(app).get('/api/profit/summary')).body.data).toEqual(profitBefore);
  // A selagem importada continua desfazível.
  const history = (await request(app).get(`/api/items/${sealed.body.data.slabItem.id}/operations`)).body.data;
  expect(history[0]).toMatchObject({ kind: 'SEAL_SLAB', undoable: true });

  // Desfeita.
  expect((await json('post', `/api/operations/${sealed.body.data.operation.id}/undo`, {})).status).toBe(200);
  const undone = snapshot();
  expect(undone.ops[0].undone_at).not.toBeNull();
  expect(undone.items.map((i) => i.status)).toEqual(['EM_ESTOQUE']);
  const file2 = await exportBackup();
  database.getDb().prepare('UPDATE item_operations SET undone_at = NULL').run();
  expect((await octet(file2)).status).toBe(200);
  expect(snapshot()).toEqual(undone);
  const hist2 = (await request(app).get(`/api/items/${created.body.data.id}/operations`)).body.data;
  expect(hist2[0]).toMatchObject({ kind: 'SEAL_SLAB', undoneAt: expect.any(String) });
  expect(hist2[0].detail.seal).toMatchObject({ paymentUndone: true });
});
