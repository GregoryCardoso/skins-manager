'use strict';

// D444: migração v33 (categoria BROCHE e fonte COLLECTIBLES). Bancos temporários, nunca o %APPDATA%.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../../src/config/database');
const { MIGRATIONS } = require('../../src/config/migrations');

const UP_TO_32 = MIGRATIONS.filter((m) => m.version <= 32);
const NOW = new Date('2026-12-25T12:00:00.000Z');
let tmpRoot;
beforeAll(() => { tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-mig-v33-')); });
afterAll(() => {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* temporário */ }
});

const dump = (db) => Object.fromEntries(
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map(({ name }) => [name, db.prepare(`SELECT * FROM ${name} ORDER BY 1, 2`).all()])
);
const schemaOf = (db) => db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()
  .map((r) => ({ ...r, sql: r.sql && r.sql.replace(/^CREATE TABLE "?(\w+)"?\s*\(/, 'CREATE TABLE $1 (') }));

function seedV32(dbPath) {
  const db = openDatabase(dbPath, { migrations: UP_TO_32 });
  const store = db.prepare("SELECT id FROM stores WHERE name = 'CSFloat'").get().id;
  const insert = db.prepare(
    `INSERT INTO items (name, category, variant, acquisition_type, purchase_store_id, purchase_price_cents, purchase_currency, fx_rate_at_purchase, acquired_at, created_at, updated_at)
     VALUES (?, ?, ?, 'COMPRA', ?, ?, ?, ?, '2026-10-01T00:00:00.000Z', 'c', 'u')`
  );
  const ak = Number(insert.run('AK-47 | Redline', 'SKIN', 'NORMAL', store, 1000, 'USD', null).lastInsertRowid);
  const sticker = Number(insert.run('Sticker | A', 'STICKER', null, store, 300, 'EUR', 1.1).lastInsertRowid);
  const dropped = Number(insert.run('Apagado', 'OUTRO', null, store, 1, 'USD', null).lastInsertRowid);
  db.prepare('DELETE FROM items WHERE id = ?').run(dropped);
  const op = Number(db.prepare("INSERT INTO item_operations (kind, outcome, occurred_at, created_at) VALUES ('APPLY_COMPONENT', 'TRANSFERRED', 'x', 'c')").run().lastInsertRowid);
  db.prepare("INSERT INTO item_operation_links (operation_id, item_id, role) VALUES (?, ?, 'CONSUMED')").run(op, sticker);
  db.prepare("UPDATE items SET status = 'CONSUMIDO', consumed_at = 'x' WHERE id = ?").run(sticker);
  db.prepare(
    `INSERT INTO item_components (item_id, kind, name, slot, source, origin, source_item_id, operation_id, created_at, updated_at)
     VALUES (?, 'STICKER', 'Sticker | A', 0, 'MANUAL', 'APPLIED_FROM_STOCK', ?, ?, 'c', 'u')`
  ).run(ak, sticker, op);
  db.prepare("INSERT INTO catalog_items (id, source, category, name, name_key, search_text, updated_at) VALUES ('skin-1', 'SKINS', 'SKIN', 'AK-47 | Redline', 'k', 'k', 'u')").run();
  db.prepare("INSERT INTO catalog_item_names (catalog_id, language, name) VALUES ('skin-1', 'pt-BR', 'AK')").run();
  db.prepare("INSERT INTO catalog_item_collections (catalog_id, kind, group_id, group_name) VALUES ('skin-1', 'COLLECTION', 'c1', 'C1')").run();
  const plan = Number(db.prepare("INSERT INTO craft_plans (name, created_at, updated_at) VALUES ('P', 'c', 'u')").run().lastInsertRowid);
  db.prepare("INSERT INTO craft_plan_inputs (plan_id, position, source, item_id, name) VALUES (?, 0, 'STOCK', ?, 'AK')").run(plan, ak);
  const before = { data: dump(db), schema: schemaOf(db), dropped };
  db.close();
  return before;
}

test('v33 sobre v32 com dados: tudo idêntico, só as listas do CHECK mudam; aceita broche; backup da v32', () => {
  const dbPath = path.join(tmpRoot, 'a', 'inventory.sqlite');
  const before = seedV32(dbPath);
  const db = openDatabase(dbPath, { now: NOW });
  try {
    expect(db.pragma('user_version', { simple: true })).toBe(33);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(dump(db)).toEqual(before.data);
    const back = schemaOf(db).map((r) => ({ ...r, sql: r.sql && r.sql.replace(",'BROCHE'", '').replace(",'COLLECTIBLES'", '') }));
    expect(back).toEqual(before.schema);

    db.prepare("INSERT INTO catalog_items (id, source, category, name, name_key, search_text, updated_at) VALUES ('p', 'COLLECTIBLES', 'BROCHE', 'Howl Pin', 'k', 'k', 'u')").run();
    const insert = db.prepare("INSERT INTO items (name, category, variant, acquisition_type, acquired_at, created_at, updated_at) VALUES ('Howl Pin', ?, ?, 'GANHEI', 'x', 'c', 'u')");
    expect(Number(insert.run('BROCHE', null).lastInsertRowid)).toBe(before.dropped + 1); // id apagado não é reutilizado
    expect(() => insert.run('NOPE', null)).toThrow(/CHECK/);
    expect(() => insert.run('BROCHE', 'NORMAL')).toThrow(/CHECK/); // atributo de arma continua recusado
  } finally {
    db.close();
  }
  expect(fs.readdirSync(path.join(path.dirname(dbPath), 'backups')).filter((f) => f.startsWith('inventory-v32-'))).toHaveLength(1);
});

test('falha no meio da migração: o banco continua na v32, sem perder dados', () => {
  const dbPath = path.join(tmpRoot, 'b', 'inventory.sqlite');
  const before = seedV32(dbPath);
  const broken = { ...MIGRATIONS[32], up(db) { MIGRATIONS[32].up(db); throw new Error('falha no fim'); } };
  expect(() => openDatabase(dbPath, { now: NOW, migrations: [...UP_TO_32, broken] })).toThrow();
  const db = openDatabase(dbPath, { migrations: UP_TO_32 });
  try {
    expect(db.pragma('user_version', { simple: true })).toBe(32);
    expect(dump(db)).toEqual(before.data);
    expect(schemaOf(db)).toEqual(before.schema);
  } finally {
    db.close();
  }
});
