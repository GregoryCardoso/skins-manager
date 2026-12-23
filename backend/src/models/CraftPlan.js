const { getDb } = require('../config/database');
const { mapRow } = require('./modelHelpers');

const toPlan = (row) => mapRow(row);
const toOutcome = (row) => mapRow(row, ['stattrak']);

// Mais recentes primeiro.
function findAll() {
  return getDb().prepare('SELECT * FROM craft_plans ORDER BY updated_at DESC, id DESC').all().map(toPlan);
}

function findById(id) {
  return toPlan(getDb().prepare('SELECT * FROM craft_plans WHERE id = ?').get(id));
}

function create({ name, saleStoreId, saleStoreName }, { now = new Date() } = {}) {
  const stamp = now.toISOString();
  const info = getDb()
    .prepare('INSERT INTO craft_plans (name, sale_store_id, sale_store_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(name, saleStoreId, saleStoreName, stamp, stamp);
  return Number(info.lastInsertRowid);
}

function update(id, { name, saleStoreId, saleStoreName }, { now = new Date() } = {}) {
  getDb()
    .prepare('UPDATE craft_plans SET name = ?, sale_store_id = ?, sale_store_name = ?, updated_at = ? WHERE id = ?')
    .run(name, saleStoreId, saleStoreName, now.toISOString(), id);
}

// Apaga e regrava as entradas e os preços de resultado do craft (quem chama abre a transação).
function replaceChildren(planId, { inputs, outcomes }) {
  const db = getDb();
  db.prepare('DELETE FROM craft_plan_inputs WHERE plan_id = ?').run(planId);
  db.prepare('DELETE FROM craft_plan_outcomes WHERE plan_id = ?').run(planId);
  const input = db.prepare(`
    INSERT INTO craft_plan_inputs (plan_id, position, source, item_id, catalog_id, name, variant, float_value, price_cents, price_currency, store_id, store_name)
    VALUES (@planId, @position, @source, @itemId, @catalogId, @name, @variant, @floatValue, @priceCents, @priceCurrency, @storeId, @storeName)`);
  for (const row of inputs) input.run({ planId, ...row });
  const outcome = db.prepare(`
    INSERT INTO craft_plan_outcomes (plan_id, catalog_id, exterior, stattrak, price_cents, price_currency, store_id, store_name)
    VALUES (@planId, @catalogId, @exterior, @stattrak, @priceCents, @priceCurrency, @storeId, @storeName)`);
  for (const row of outcomes) outcome.run({ planId, ...row, stattrak: row.stattrak ? 1 : 0 });
}

function listInputs(planId) {
  return getDb().prepare('SELECT * FROM craft_plan_inputs WHERE plan_id = ? ORDER BY position').all(planId).map((row) => mapRow(row));
}

// Na ordem em que foram gravados (a primeira entrada que casa com um resultado vence).
function listOutcomes(planId) {
  return getDb().prepare('SELECT * FROM craft_plan_outcomes WHERE plan_id = ? ORDER BY rowid').all(planId).map(toOutcome);
}

function remove(id) {
  return getDb().prepare('DELETE FROM craft_plans WHERE id = ?').run(id).changes > 0;
}

module.exports = { findAll, findById, create, update, replaceChildren, listInputs, listOutcomes, remove };
