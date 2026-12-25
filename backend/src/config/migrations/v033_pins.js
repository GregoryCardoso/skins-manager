'use strict';

// Migração 33 (D444, v2.4.1): broches no catálogo.
// - Reconstrói `items` e `catalog_items` (o SQLite não altera CHECK de tabela) só para aceitar a categoria `BROCHE` e, no catálogo, a fonte
//   `COLLECTIBLES`. O texto das tabelas é o que está gravado no banco, com apenas essas listas trocadas; se alguma lista não for encontrada
//   exatamente uma vez, lança erro e o banco continua na v032.
// - Preserva todas as linhas, os índices, o contador AUTOINCREMENT e as chaves estrangeiras; confere tudo dentro da transação. O backup
//   automático roda antes. Migração publicada nunca é editada (D69).
const CATEGORIES_BEFORE = "'PASSE_BATALHA','OUTRO','PATCH')";
const CATEGORIES_AFTER = "'PASSE_BATALHA','OUTRO','PATCH','BROCHE')";
const SOURCES_BEFORE = "'KEYCHAINS','AGENTS','PATCHES')";
const SOURCES_AFTER = "'KEYCHAINS','AGENTS','PATCHES','COLLECTIBLES')";

function replaceOnce(sql, from, to, table) {
  if (sql.split(from).length !== 2) throw new Error(`A migração 33 não reconheceu o esquema da tabela ${table}. Nada foi gravado.`);
  return sql.replace(from, to);
}

function rebuild(db, table, replacements) {
  const original = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table).sql;
  const indexes = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name").all(table);
  const header = new RegExp(`^CREATE TABLE "?${table}"?\\s*\\(`);
  if (!header.test(original)) throw new Error(`A migração 33 não reconheceu o esquema da tabela ${table}. Nada foi gravado.`);
  let sql = original.replace(header, `CREATE TABLE ${table}_new (`);
  for (const [from, to] of replacements) sql = replaceOnce(sql, from, to, table);
  db.exec(sql);
  // Mesmas colunas, na mesma ordem: a tabela nova sai do texto da antiga.
  db.exec(`INSERT INTO ${table}_new SELECT * FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${table}_new RENAME TO ${table};`);
  for (const index of indexes) db.exec(index.sql);
}

// Contagens e somas que a reconstrução não pode mudar.
function snapshot(db) {
  const items = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(id), 0) AS ids, COALESCE(SUM(purchase_price_cents), 0) AS purchase,
              COALESCE(SUM(net_received_cents), 0) AS net, COALESCE(SUM(fx_rate_at_purchase), 0) AS fxp, COALESCE(SUM(fx_rate_at_sale), 0) AS fxs FROM items`
    )
    .get();
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  return {
    items, catalog: count('catalog_items'), names: count('catalog_item_names'), collections: count('catalog_item_collections'),
    components: count('item_components'), links: count('item_operation_links'), craftInputs: count('craft_plan_inputs'),
  };
}

// Preserva o contador AUTOINCREMENT: a reconstrução o reiniciaria em MAX(id), reutilizando ids de itens apagados.
function restoreSequence(db, table, previous) {
  if (!previous) return;
  const current = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(table);
  if (current) db.prepare('UPDATE sqlite_sequence SET seq = ? WHERE name = ?').run(Math.max(current.seq, previous.seq), table);
  else db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(table, previous.seq);
}

module.exports = {
  version: 33,
  name: 'pins',
  disableForeignKeys: true,
  up(db) {
    const before = snapshot(db);
    const itemsSeq = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get('items');
    rebuild(db, 'items', [[CATEGORIES_BEFORE, CATEGORIES_AFTER]]);
    rebuild(db, 'catalog_items', [[CATEGORIES_BEFORE, CATEGORIES_AFTER], [SOURCES_BEFORE, SOURCES_AFTER]]);
    restoreSequence(db, 'items', itemsSeq);
    if (JSON.stringify(before) !== JSON.stringify(snapshot(db))) {
      throw new Error('A migração 33 alterou contagens ou somas dos dados (itens, catálogo, componentes ou vínculos). Nada foi gravado.');
    }
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length > 0) throw new Error('A migração 33 deixou referências quebradas entre as tabelas. Nada foi gravado.');
  },
};
