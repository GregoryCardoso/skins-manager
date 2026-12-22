'use strict';

// Etapa 15 (D402): migração v30 (D402) reconstrói `item_operations` para aceitar 'SEAL_SLAB' e 'UNSEAL_SLAB' no CHECK de `kind`. Bancos temporários
// (nunca o %APPDATA%): ids, contagens, contador AUTOINCREMENT, índice, FKs e backup da v29 antes de migrar.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../../src/config/database');
const { MIGRATIONS } = require('../../src/config/migrations');

const UP_TO_29 = MIGRATIONS.filter((m) => m.version <= 29);
const NOW = new Date('2026-12-21T12:00:00.000Z');
let tmpRoot;
beforeAll(() => { tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-mig-v30-')); });
afterAll(() => {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* temporário */ }
});

const dump = (db) => ({
  items: db.prepare('SELECT * FROM items ORDER BY id').all(),
  operations: db.prepare('SELECT * FROM item_operations ORDER BY id').all(),
  links: db.prepare('SELECT * FROM item_operation_links ORDER BY id').all(),
  components: db.prepare('SELECT * FROM item_components ORDER BY id').all(),
});

function seedV29(dbPath) {
  const seed = openDatabase(dbPath, { migrations: UP_TO_29 });
  const csf = seed.prepare("SELECT id FROM stores WHERE name = 'CSFloat'").get().id;
  const insert = seed.prepare(
    `INSERT INTO items (name, category, variant, acquisition_type, purchase_store_id, purchase_price_cents, acquired_at, created_at, updated_at)
     VALUES (?, ?, ?, 'COMPRA', ?, ?, '2026-10-01T00:00:00.000Z', 'c', 'u')`
  );
  const ak = Number(insert.run('AK-47 | Redline', 'SKIN', 'NORMAL', csf, 1000).lastInsertRowid);
  const charm = Number(insert.run("Charm | Lil' Ava", 'PINGENTE', null, csf, 300).lastInsertRowid);
  const sticker = Number(insert.run('Sticker | Titan | Katowice 2014', 'STICKER', null, csf, 50).lastInsertRowid);
  const op = seed.prepare("INSERT INTO item_operations (kind, outcome, occurred_at, created_at, detail_json) VALUES (?, 'TRANSFERRED', ?, 'c', ?)");
  const link = seed.prepare('INSERT INTO item_operation_links (operation_id, item_id, role, cost_share_bp) VALUES (?, ?, ?, ?)');
  const applyCharm = Number(op.run('APPLY_COMPONENT', '2026-10-05T00:00:00.000Z', null).lastInsertRowid);
  link.run(applyCharm, charm, 'CONSUMED', null);
  link.run(applyCharm, ak, 'TARGET', null);
  seed.prepare("UPDATE items SET status = 'CONSUMIDO', consumed_at = '2026-10-05T00:00:00.000Z' WHERE id = ?").run(charm);
  seed.prepare(
    `INSERT INTO item_components (item_id, kind, catalog_id, name, slot, source, origin, source_item_id, operation_id, created_at, updated_at)
     VALUES (?, 'CHARM', NULL, 'Charm | Lil Ava', 0, 'MANUAL', 'APPLIED_FROM_STOCK', ?, ?, 'c', 'u')`
  ).run(ak, charm, applyCharm);
  // Aplicação encerrada por uma separação (ended_by_operation_id com FK própria).
  const detach = Number(op.run('DETACH_COMPONENT', '2026-10-06T00:00:00.000Z', '{"mode":"RETURN"}').lastInsertRowid);
  link.run(detach, ak, 'TARGET', null);
  seed.prepare('UPDATE item_operations SET ended_by_operation_id = ? WHERE id = ?').run(detach, applyCharm);
  // Desfeita, e uma operação apagada depois (o contador AUTOINCREMENT passa do maior id existente).
  const undone = Number(op.run('APPLY_COMPONENT', '2026-10-07T00:00:00.000Z', null).lastInsertRowid);
  seed.prepare("UPDATE item_operations SET undone_at = '2026-10-08T00:00:00.000Z' WHERE id = ?").run(undone);
  link.run(undone, sticker, 'CONSUMED', null);
  link.run(undone, ak, 'TARGET', null);
  // Conversão em lembrança (tipo da v029) nos dados antigos: segue idêntica depois da v30.
  const conversion = Number(op.run('SOUVENIR_CONVERSION', '2026-10-08T12:00:00.000Z', '{"tokenItemId":1}').lastInsertRowid);
  link.run(conversion, ak, 'TARGET', null);
  const dropped = Number(op.run('OPEN_CASE', '2026-10-09T00:00:00.000Z', '{"container":"CASE"}').lastInsertRowid);
  seed.prepare('DELETE FROM item_operations WHERE id = ?').run(dropped);
  const before = { ...dump(seed), seq: seed.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'item_operations'").get().seq };
  seed.close();
  return before;
}

test('v30 sobre v29 cheio de operações: dados, ids, contador, índice e FKs idênticos; CHECK aceita o tipo novo; backup da v29', () => {
  const dbPath = path.join(tmpRoot, 'a', 'inventory.sqlite');
  const before = seedV29(dbPath);
  const db = openDatabase(dbPath, { now: NOW });
  try {
    expect(db.pragma('user_version', { simple: true })).toBe(31);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect({ ...dump(db), seq: db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'item_operations'").get().seq }).toEqual(before);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_item_operations_ended_by'").all()).toHaveLength(1);
    // FKs que apontam para a tabela continuam apontando para ela pelo nome.
    const sql = (name) => db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(name).sql;
    expect(sql('item_operation_links')).toMatch(/REFERENCES item_operations\(id\) ON DELETE CASCADE/);
    expect(sql('item_components')).toMatch(/REFERENCES item_operations\(id\) ON DELETE RESTRICT/);
    expect(sql('item_operations')).toMatch(/ended_by_operation_id INTEGER NULL REFERENCES item_operations\(id\)/);
    // O CHECK aceita o tipo novo e recusa um inválido; o contador continua de onde estava (sem reutilizar ids apagados).
    const insert = db.prepare("INSERT INTO item_operations (kind, outcome, occurred_at, created_at) VALUES (?, 'TRANSFERRED', 'x', 'y')");
    const id = Number(insert.run('SEAL_SLAB').lastInsertRowid);
    expect(id).toBe(before.seq + 1);
    expect(Number(insert.run('UNSEAL_SLAB').lastInsertRowid)).toBe(id + 1); // reservado: sem nova reconstrução se um dia entrar
    expect(Number(insert.run('SOUVENIR_CONVERSION').lastInsertRowid)).toBe(id + 2); // o tipo da v029 continua aceito
    expect(() => insert.run('NOPE')).toThrow(/CHECK/);
    // Excluir uma operação continua em cascata nos vínculos.
    const ak = db.prepare("SELECT id FROM items WHERE name = 'AK-47 | Redline'").get().id;
    db.prepare("INSERT INTO item_operation_links (operation_id, item_id, role) VALUES (?, ?, 'TARGET')").run(id, ak);
    db.prepare('DELETE FROM item_operations WHERE id = ?').run(id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM item_operation_links WHERE operation_id = ?').get(id).n).toBe(0);
  } finally {
    db.close();
  }
  const backups = fs.readdirSync(path.join(path.dirname(dbPath), 'backups')).filter((f) => f.startsWith('inventory-v29-'));
  expect(backups).toHaveLength(1);
});

test('v30 em banco sem operações e aplicada duas vezes (idempotente pelo user_version)', () => {
  const dbPath = path.join(tmpRoot, 'b', 'inventory.sqlite');
  openDatabase(dbPath, { migrations: UP_TO_29 }).close();
  const first = openDatabase(dbPath, { now: NOW });
  expect(first.prepare('SELECT COUNT(*) AS n FROM item_operations').get().n).toBe(0);
  first.close();
  const again = openDatabase(dbPath, { now: NOW });
  try {
    expect(again.pragma('user_version', { simple: true })).toBe(31);
  } finally {
    again.close();
  }
});

test('banco novo nasce com o CHECK do tipo novo', () => {
  const db = openDatabase(path.join(tmpRoot, 'c', 'inventory.sqlite'), { now: NOW });
  try {
    expect(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'item_operations'").get().sql).toContain("'SEAL_SLAB','UNSEAL_SLAB'");
  } finally {
    db.close();
  }
});
