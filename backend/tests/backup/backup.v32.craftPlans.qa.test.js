'use strict';

// QA 17.3 (D441): v031 -> v032 num banco CHEIO (nada perdido, backup automático com os mesmos dados, foreign keys), backup v031 importado
// sobre um banco que tem crafts, e exportar/importar um v032 com crafts. Bancos temporários, nunca o %APPDATA%.
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-backup-v32-'));
jest.setTimeout(120000);
const NOW = new Date('2026-12-22T12:00:00.000Z');
const CRAFT_TABLES = ['craft_plan_inputs', 'craft_plan_outcomes', 'craft_plans'];
let request;
let database;
let app;
let MIGRATIONS;
let TU;

beforeAll(() => {
  jest.resetModules();
  process.env.DB_PATH = path.join(dir, 'inventory.sqlite');
  request = require('supertest');
  database = require('../../src/config/database');
  ({ MIGRATIONS } = require('../../src/config/migrations'));
  require('../../src/services/catalogService').setDefaultCatalogValidation({ minRows: {}, maxSkippedRatio: 1, requireSkinShape: false });
  app = require('../../src/app').createApp({ backupMaxBytes: 60 * 1024 * 1024, now: () => NOW });
  database.getDb();
  require('../helpers/catalog').importCatalogFixture();
  const helpers = require('../helpers/tradeUpCatalog');
  TU = helpers.TU;
  helpers.seedTradeUpCatalog();
});

afterAll(() => {
  database.closeDb();
  process.env.DB_PATH = ':memory:';
  fs.rmSync(dir, { recursive: true, force: true });
});

const post = (url, body = {}) => request(app).post(url).set('Content-Type', 'application/json').send(body);
const ok = async (promise, status) => {
  const res = await promise;
  expect([res.status, res.body.error]).toEqual([status, undefined]);
  return res.body.data;
};
const octet = (buf) => request(app).post('/api/backup/import').set('Content-Type', 'application/octet-stream').send(buf);
const exportBackup = async () => {
  const chunks = [];
  return (await request(app).get('/api/backup/export').buffer(true).parse((r, cb) => {
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => cb(null, Buffer.concat(chunks)));
  })).body;
};
const tablesOf = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name);
const dump = (db, skip = []) => Object.fromEntries(tablesOf(db).filter((t) => !skip.includes(t))
  .map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()]));
const schemaOf = (db) => db.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY type, name').all();

async function fill() {
  const store = (name) => database.getDb().prepare('SELECT id FROM stores WHERE name = ?').get(name).id;
  database.getDb().prepare('UPDATE settings SET usd_brl_rate = 5').run();
  const items = [];
  for (let i = 0; i < 25; i += 1) {
    items.push(await ok(post('/api/items', {
      catalogId: TU.A_MS1, floatValue: 0.3, variant: 'NORMAL', acquisitionType: 'COMPRA', purchaseStoreId: store('CSFloat'), purchasePriceCents: 100 + i,
      acquiredAt: '2026-12-01T12:00:00.000Z',
    }), 201));
  }
  await ok(post('/api/trade-ups', { inputItemIds: items.slice(0, 10).map((i) => i.id), contractAt: '2026-12-10T12:00:00.000Z', result: { catalogId: TU.A_R1, floatValue: 0.05 } }), 201);
  await ok(post(`/api/items/${items[10].id}/sell`, { saleStoreId: store('CSFloat'), salePriceCents: 500, soldAt: '2026-12-20T12:00:00.000Z' }), 200);
  await ok(post('/api/deposits', { amountBrlCents: 10000, amountStoreCents: 2000, storeId: store('CSFloat'), depositedAt: '2026-12-01T12:00:00.000Z' }), 201);
  return { items, store };
}

test('v031 cheio migra sem perder nada, com backup igual; backup v031 importa; v032 com crafts volta idêntico', async () => {
  const { items, store } = await fill();
  const live = database.getDb();

  // Cópia do banco como era na v031 (a v032 só cria as três tabelas).
  const v31File = path.join(dir, 'old', 'inventory.sqlite');
  fs.mkdirSync(path.dirname(v31File));
  await live.backup(v31File);
  const Database = require('better-sqlite3');
  const raw = new Database(v31File);
  for (const table of CRAFT_TABLES) raw.exec(`DROP TABLE ${table}`);
  // Desfaz também as listas da v033 (broches), que só mudam o CHECK de `items` e `catalog_items`.
  raw.unsafeMode(true);
  raw.pragma('writable_schema = ON');
  raw.prepare("UPDATE sqlite_master SET sql = replace(replace(sql, ',''BROCHE''', ''), ',''COLLECTIBLES''', '') WHERE name IN ('items', 'catalog_items')").run();
  raw.pragma('writable_schema = RESET');
  raw.unsafeMode(false);
  raw.pragma('user_version = 31');
  const reference = database.openDatabase(path.join(dir, 'ref31.sqlite'), { migrations: MIGRATIONS.filter((m) => m.version <= 31) });
  expect(schemaOf(raw)).toEqual(schemaOf(reference));
  reference.close();
  const before = dump(raw);
  raw.close();
  expect(before.items.length).toBeGreaterThan(20);
  for (const t of ['item_operations', 'item_operation_links', 'deposits', 'catalog_items']) expect(before[t].length).toBeGreaterThan(0);
  const oldBytes = fs.readFileSync(v31File);

  const migrated = database.openDatabase(v31File, { now: NOW });
  expect(migrated.pragma('user_version', { simple: true })).toBe(33);
  // As tabelas do catálogo ficam de fora: ao abrir, o app pode completar o catálogo embutido (não é dado do usuário).
  const userData = (d) => Object.fromEntries(Object.entries(d).filter(([t]) => !t.startsWith('catalog')));
  expect(userData(dump(migrated, CRAFT_TABLES))).toEqual(userData(before));
  for (const table of CRAFT_TABLES) expect(migrated.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n).toBe(0);
  expect(migrated.pragma('foreign_key_check')).toEqual([]);
  expect(migrated.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(migrated.pragma('foreign_keys', { simple: true })).toBe(1);
  migrated.close();
  const backups = fs.readdirSync(path.join(dir, 'old', 'backups')).filter((n) => n.startsWith('inventory-v31-'));
  expect(backups).toHaveLength(1);
  const copy = new Database(path.join(dir, 'old', 'backups', backups[0]), { readonly: true });
  expect(userData(dump(copy))).toEqual(userData(before));
  copy.close();

  // Crafts no banco atual; o backup exportado leva tudo e volta idêntico.
  const extra = await ok(post('/api/stores', { name: 'Achado', currency: 'BRL' }), 201);
  const craft = {
    saleStoreId: store('CSFloat'),
    inputs: [{ source: 'STOCK', itemId: items[11].id, price: { cents: 700, currency: 'USD' } },
      { source: 'STOCK', itemId: null, name: 'Sumiu', variant: 'NORMAL', floatValue: 0.2 },
      { source: 'CATALOG', catalogId: TU.B_MS, floatValue: 0.3, price: { cents: 500, currency: 'BRL', storeId: extra.id } }],
    outcomePrices: [{ catalogId: TU.B_R1, exterior: 'FT', stattrak: false, price: { cents: 900, currency: 'BRL' }, storeId: extra.id }],
  };
  const saved = await ok(post('/api/crafts', { name: 'No backup', craft }), 201);
  const full = dump(database.getDb());
  const file = await exportBackup();
  await ok(request(app).delete(`/api/crafts/${saved.id}`), 200);
  expect((await octet(file)).status).toBe(200);
  // `settings` e o `updated_at` da integração são ajustados pela própria importação (comportamento anterior à v032).
  const comparable = (d) => Object.fromEntries(Object.entries(userData(d)).filter(([t]) => t !== 'settings')
    .map(([t, rows]) => [t, t === 'integrations' ? rows.map(({ updated_at: _updatedAt, ...row }) => row) : rows]));
  expect(comparable(dump(database.getDb()))).toEqual(comparable(full));
  expect(await ok(request(app).get(`/api/crafts/${saved.id}`), 200)).toEqual(saved);
  expect(database.getDb().pragma('foreign_key_check')).toEqual([]);

  // Backup v031 por cima: migra, os dados são os dele e os crafts ficam vazios.
  const imported = await octet(oldBytes);
  expect(imported.body.data).toMatchObject({ fileVersion: 31, schemaVersion: 33, migrationsApplied: [32, 33] });
  expect(await ok(request(app).get('/api/crafts'), 200)).toEqual({ crafts: [] });
  expect(database.getDb().prepare('SELECT COUNT(*) AS n FROM items').get().n).toBe(before.items.length);
  expect(database.getDb().pragma('foreign_key_check')).toEqual([]);
});
