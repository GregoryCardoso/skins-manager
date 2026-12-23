'use strict';

// Migração 32 (D441, Etapa 17, subetapa 17.3): crafts salvos (Revisão 42, 2.2.4).
// - Grava as ESCOLHAS (entradas, preços digitados e lojas), nunca os resultados: eles são recalculados com os valores de hoje.
// - `craft_plan_inputs.item_id` vira nulo quando o item é excluído (`ON DELETE SET NULL`): por isso não há CHECK exigindo o id em `STOCK`.
// - Craft salvo não é lançamento: excluir item ou loja não é impedido por ele.
// - Só CREATE: nenhuma linha existente muda. O backup automático roda antes. Migração publicada nunca é editada (D69).
const SQL = `
CREATE TABLE craft_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  sale_store_id INTEGER NULL REFERENCES stores(id) ON DELETE SET NULL,
  sale_store_name TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE craft_plan_inputs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER NOT NULL REFERENCES craft_plans(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 9),
  source TEXT NOT NULL CHECK (source IN ('STOCK','CATALOG')),
  item_id INTEGER NULL REFERENCES items(id) ON DELETE SET NULL,
  catalog_id TEXT NULL,
  name TEXT NOT NULL,
  variant TEXT NULL,
  float_value REAL NULL,
  price_cents INTEGER NULL CHECK (price_cents >= 0),
  price_currency TEXT NULL,
  store_id INTEGER NULL REFERENCES stores(id) ON DELETE SET NULL,
  store_name TEXT NULL,
  CHECK ((price_cents IS NULL) = (price_currency IS NULL)),
  UNIQUE (plan_id, position)
) STRICT;
CREATE TABLE craft_plan_outcomes (
  plan_id INTEGER NOT NULL REFERENCES craft_plans(id) ON DELETE CASCADE,
  catalog_id TEXT NOT NULL,
  exterior TEXT NOT NULL DEFAULT '',
  stattrak INTEGER NOT NULL CHECK (stattrak IN (0,1)),
  price_cents INTEGER NULL CHECK (price_cents > 0),
  price_currency TEXT NULL,
  store_id INTEGER NULL REFERENCES stores(id) ON DELETE SET NULL,
  store_name TEXT NULL,
  CHECK ((price_cents IS NULL) = (price_currency IS NULL)),
  PRIMARY KEY (plan_id, catalog_id, exterior, stattrak)
) STRICT;
`;

module.exports = {
  version: 32,
  name: 'craft_plans',
  up(db) {
    db.exec(SQL);
  },
};
