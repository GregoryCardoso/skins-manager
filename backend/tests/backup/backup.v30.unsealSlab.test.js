const fs = require('fs');
const os = require('os');
const path = require('path');

// 16.5 (D429, D432): sem migração nova. Um backup v30 importado grava `UNSEAL_SLAB` (a última versão passou a 33 na D444) e a ida e volta com a
// retirada feita pela API (ativa e desfeita) é idêntica. Bancos temporários, nunca o %APPDATA%.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-backup-unseal-'));
const dbFile = path.join(dir, 'inventory.sqlite');
jest.setTimeout(120000);
let request;
let database;
let app;
let MIGRATIONS;

beforeAll(() => {
  jest.resetModules();
  process.env.DB_PATH = dbFile;
  request = require('supertest');
  database = require('../../src/config/database');
  ({ MIGRATIONS } = require('../../src/config/migrations'));
  require('../../src/services/catalogService').setDefaultCatalogValidation({ minRows: {}, maxSkippedRatio: 1, requireSkinShape: false });
  app = require('../../src/app').createApp({ backupMaxBytes: 60 * 1024 * 1024, now: () => new Date('2026-12-22T12:00:00.000Z') });
  database.getDb();
});

afterAll(() => {
  database.closeDb();
  process.env.DB_PATH = ':memory:';
  fs.rmSync(dir, { recursive: true, force: true });
});

const octet = (buf) => request(app).post('/api/backup/import').set('Content-Type', 'application/octet-stream').send(buf);
const json = (url, body) => request(app).post(url).set('Content-Type', 'application/json').send(body);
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
    items: db.prepare('SELECT id, name, status, acquisition_type, consumed_at, trade_unlock_at FROM items ORDER BY id').all(),
  };
};

test('a última versão do esquema é a 33', () => {
  expect(MIGRATIONS[MIGRATIONS.length - 1].version).toBe(33);
});

test('um backup v30 importado migra, aceita a retirada e volta idêntico (ativa e desfeita)', async () => {
  const file = path.join(dir, 'v30.sqlite');
  const seed = database.openDatabase(file, { migrations: MIGRATIONS.filter((m) => m.version <= 30) });
  const csf = seed.prepare("SELECT id FROM stores WHERE name = 'CSFloat'").get().id;
  const slabId = Number(seed.prepare(
    `INSERT INTO items (name, category, acquisition_type, purchase_store_id, purchase_price_cents, purchase_currency, acquired_at, created_at, updated_at)
     VALUES ('Sticker Slab | Titan | Katowice 2014', 'OUTRO', 'COMPRA', ?, 500, 'USD', '2026-12-01T00:00:00.000Z', 'c', 'u')`
  ).run(csf).lastInsertRowid);
  seed.close();
  const imported = await octet(fs.readFileSync(file));
  expect(imported.status).toBe(200);
  expect(imported.body.data).toMatchObject({ fileVersion: 30, schemaVersion: 33, migrationsApplied: [31, 32, 33] });
  require('../helpers/catalog').importCatalogFixture();

  const res = await json(`/api/items/${slabId}/unseal-slab`, { unsealedAt: '2026-12-10T12:00:00.000Z' });
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  const active = snapshot();
  expect(active.ops.map((o) => o.kind)).toEqual(['UNSEAL_SLAB']);
  const profit = (await request(app).get('/api/profit/summary')).body.data;
  const file1 = await exportBackup();
  database.getDb().prepare('DELETE FROM item_operation_links').run();
  database.getDb().prepare('DELETE FROM item_operations').run();
  expect((await octet(file1)).status).toBe(200);
  expect(snapshot()).toEqual(active);
  expect((await request(app).get('/api/profit/summary')).body.data).toEqual(profit);

  expect((await json(`/api/operations/${res.body.data.operation.id}/undo`, {})).status).toBe(200);
  const undone = snapshot();
  expect(undone.items.map((i) => i.status)).toEqual(['EM_ESTOQUE']);
  const file2 = await exportBackup();
  database.getDb().prepare('UPDATE item_operations SET undone_at = NULL').run();
  expect((await octet(file2)).status).toBe(200);
  expect(snapshot()).toEqual(undone);
});
