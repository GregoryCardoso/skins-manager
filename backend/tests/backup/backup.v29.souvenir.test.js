const fs = require('fs');
const os = require('os');
const path = require('path');

// Etapa 15 (v029): backup v28 com operações importado migra para a v29 sem perder dados; exportar e importar um v29 com a conversão preserva tudo.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-backup-v29-'));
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
  app = require('../../src/app').createApp({ backupMaxBytes: 60 * 1024 * 1024, now: () => new Date('2026-12-21T12:00:00.000Z') });
  database.getDb();
});

afterAll(() => {
  database.closeDb();
  process.env.DB_PATH = ':memory:';
  fs.rmSync(dir, { recursive: true, force: true });
});

const octet = (buf) => request(app).post('/api/backup/import').set('Content-Type', 'application/octet-stream').send(buf);

test('importar um backup v28 com operações migra para a v29 e mantém operações, vínculos e componentes', async () => {
  const file = path.join(dir, 'v28.sqlite');
  const seed = database.openDatabase(file, { migrations: MIGRATIONS.filter((m) => m.version <= 28) });
  const csf = seed.prepare("SELECT id FROM stores WHERE name = 'CSFloat'").get().id;
  const insert = seed.prepare(
    `INSERT INTO items (name, category, variant, acquisition_type, purchase_store_id, purchase_price_cents, acquired_at, created_at, updated_at)
     VALUES (?, ?, ?, 'COMPRA', ?, ?, '2026-10-01T00:00:00.000Z', 'c', 'u')`
  );
  const ak = Number(insert.run('AK-47 | Redline', 'SKIN', 'NORMAL', csf, 1000).lastInsertRowid);
  const charm = Number(insert.run("Charm | Lil' Ava", 'PINGENTE', null, csf, 300).lastInsertRowid);
  const op = Number(seed.prepare("INSERT INTO item_operations (kind, outcome, occurred_at, created_at) VALUES ('APPLY_COMPONENT', 'TRANSFERRED', '2026-10-05T00:00:00.000Z', 'c')").run().lastInsertRowid);
  seed.prepare("INSERT INTO item_operation_links (operation_id, item_id, role) VALUES (?, ?, 'CONSUMED')").run(op, charm);
  seed.prepare("INSERT INTO item_operation_links (operation_id, item_id, role) VALUES (?, ?, 'TARGET')").run(op, ak);
  seed.prepare("UPDATE items SET status = 'CONSUMIDO', consumed_at = '2026-10-05T00:00:00.000Z' WHERE id = ?").run(charm);
  seed.close();

  const res = await octet(fs.readFileSync(file));
  expect(res.status).toBe(200);
  expect(res.body.data).toMatchObject({ fileVersion: 28, schemaVersion: 33, migrationsApplied: [29, 30, 31, 32, 33] });
  const db = database.getDb();
  expect(db.prepare('SELECT id, kind FROM item_operations').all()).toEqual([{ id: op, kind: 'APPLY_COMPONENT' }]);
  expect(db.prepare('SELECT COUNT(*) AS n FROM item_operation_links').get().n).toBe(2);
  expect(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'item_operations'").get().sql).toContain('SOUVENIR_CONVERSION');
});

test('exportar e importar de volta um banco v29 com uma conversão ativa', async () => {
  const db = database.getDb();
  const ak = db.prepare("SELECT id FROM items WHERE name = 'AK-47 | Redline'").get().id;
  db.prepare("INSERT INTO item_operations (kind, outcome, occurred_at, created_at, detail_json) VALUES ('SOUVENIR_CONVERSION', 'TRANSFERRED', '2026-12-01T00:00:00.000Z', 'c', '{}')").run();
  const id = db.prepare("SELECT id FROM item_operations WHERE kind = 'SOUVENIR_CONVERSION'").get().id;
  db.prepare("INSERT INTO item_operation_links (operation_id, item_id, role) VALUES (?, ?, 'TARGET')").run(id, ak);
  const chunks = [];
  const exported = (await request(app).get('/api/backup/export').buffer(true).parse((r, cb) => {
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => cb(null, Buffer.concat(chunks)));
  })).body;
  db.prepare('DELETE FROM item_operations WHERE id = ?').run(id);
  const res = await octet(exported);
  expect(res.status).toBe(200);
  expect(res.body.data).toMatchObject({ fileVersion: 33, schemaVersion: 33, migrationsApplied: [] });
  expect(database.getDb().prepare("SELECT kind FROM item_operations WHERE kind = 'SOUVENIR_CONVERSION'").all()).toHaveLength(1);
});
