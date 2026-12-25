const { getDb } = require('../config/database');

const IDS_CHUNK = 500;

// Só grava para ids que existem no catálogo (a FK não deixa gravar grupo de item inexistente).
const INSERT_SQL = `
  INSERT OR REPLACE INTO catalog_item_collections (catalog_id, kind, group_id, group_name)
  SELECT @catalogId, @kind, @groupId, @groupName WHERE EXISTS (SELECT 1 FROM catalog_items WHERE id = @catalogId)`;

// `entries`: [{ catalogId, kind, groupId, groupName }]. Para cada id de `catalogIds`, apaga os grupos gravados dos tipos `kinds` e regrava
// os informados (D412). Os outros ids e os tipos fora de `kinds` não são tocados.
function replaceForCatalogIds(catalogIds, entries, kinds = ['COLLECTION', 'CRATE']) {
  const db = getDb();
  const del = db.prepare('DELETE FROM catalog_item_collections WHERE catalog_id = ? AND kind = ?');
  const ins = db.prepare(INSERT_SQL);
  db.transaction(() => {
    for (const id of new Set(catalogIds)) for (const kind of kinds) del.run(id, kind);
    for (const e of entries) ins.run({ catalogId: e.catalogId, kind: e.kind, groupId: e.groupId, groupName: e.groupName });
  })();
  return entries.length;
}

// Grava sem apagar nada (preenchimento do catálogo já instalado a partir do embutido). Devolve quantas linhas entraram de fato.
function insertMissing(entries) {
  const ins = getDb().prepare(INSERT_SQL.replace('INSERT OR REPLACE', 'INSERT OR IGNORE'));
  let inserted = 0;
  getDb().transaction(() => {
    for (const e of entries) inserted += ins.run({ catalogId: e.catalogId, kind: e.kind, groupId: e.groupId, groupName: e.groupName }).changes;
  })();
  return inserted;
}

const mapEntry = (row) => ({ catalogId: row.catalog_id, kind: row.kind, groupId: row.group_id, groupName: row.group_name });

function count() {
  return getDb().prepare('SELECT COUNT(*) AS n FROM catalog_item_collections').get().n;
}

// Grupos dos itens informados: [{ catalogId, kind, groupId, groupName }].
function findByCatalogIds(ids) {
  const unique = [...new Set(ids)];
  const out = [];
  for (let i = 0; i < unique.length; i += IDS_CHUNK) {
    const chunk = unique.slice(i, i + IDS_CHUNK);
    const sql = `SELECT * FROM catalog_item_collections WHERE catalog_id IN (${chunk.map(() => '?').join(',')}) ORDER BY catalog_id, kind, group_id`;
    for (const row of getDb().prepare(sql).all(...chunk)) out.push(mapEntry(row));
  }
  return out;
}

// Todos os itens de um grupo: [{ catalogId, kind, groupId, groupName }].
function findByGroup(kind, groupId) {
  return getDb()
    .prepare('SELECT * FROM catalog_item_collections WHERE kind = ? AND group_id = ? ORDER BY catalog_id')
    .all(kind, groupId)
    .map(mapEntry);
}

// Membros dos grupos informados (D412, D418): cada linha é um item do catálogo que pertence ao grupo, com os campos que o contrato de troca
// usa: [{ kind, groupId, groupName, catalogId, category, name, phase, rarity, minFloat, maxFloat, hasStattrak, hasSouvenir }].
function findMembers(kind, groupIds) {
  const unique = [...new Set(groupIds)];
  const out = [];
  for (let i = 0; i < unique.length; i += IDS_CHUNK) {
    const chunk = unique.slice(i, i + IDS_CHUNK);
    const sql = `
      SELECT g.kind, g.group_id, g.group_name, c.id AS catalog_id, c.category, c.name, c.phase, c.rarity, c.min_float, c.max_float, c.has_stattrak, c.has_souvenir
        FROM catalog_item_collections g JOIN catalog_items c ON c.id = g.catalog_id
       WHERE g.kind = ? AND g.group_id IN (${chunk.map(() => '?').join(',')})
       ORDER BY g.group_id, c.id`;
    for (const row of getDb().prepare(sql).all(kind, ...chunk)) {
      out.push({
        kind: row.kind, groupId: row.group_id, groupName: row.group_name, catalogId: row.catalog_id, category: row.category, name: row.name,
        phase: row.phase, rarity: row.rarity, minFloat: row.min_float, maxFloat: row.max_float, hasStattrak: row.has_stattrak === 1, hasSouvenir: row.has_souvenir === 1,
      });
    }
  }
  return out;
}

// Quantos itens tem cada grupo informado: Map groupId -> n (só os grupos com ao menos um item).
function countByGroups(kind, groupIds) {
  const unique = [...new Set(groupIds)];
  const out = new Map();
  for (let i = 0; i < unique.length; i += IDS_CHUNK) {
    const chunk = unique.slice(i, i + IDS_CHUNK);
    const sql = `SELECT g.group_id AS group_id, COUNT(*) AS n FROM catalog_item_collections g
                  WHERE g.kind = ? AND g.group_id IN (${chunk.map(() => '?').join(',')}) GROUP BY g.group_id`;
    for (const row of getDb().prepare(sql).all(kind, ...chunk)) out.set(row.group_id, row.n);
  }
  return out;
}

function countByKind() {
  const counts = { COLLECTION: 0, CRATE: 0 };
  for (const row of getDb().prepare('SELECT kind, COUNT(*) AS n FROM catalog_item_collections GROUP BY kind').all()) counts[row.kind] = row.n;
  return counts;
}

// Quantos vínculos com caixas e cápsulas há por fonte do item: { SKINS: n, STICKERS: n, PATCHES: n, COLLECTIBLES: n } (fonte sem vínculo não aparece).
function countCratesBySource() {
  const sql = `SELECT c.source AS source, COUNT(*) AS n FROM catalog_item_collections g JOIN catalog_items c ON c.id = g.catalog_id
                WHERE g.kind = 'CRATE' GROUP BY c.source`;
  return Object.fromEntries(getDb().prepare(sql).all().map((row) => [row.source, row.n]));
}

module.exports = { replaceForCatalogIds, insertMissing, count, countByKind, countCratesBySource, findByCatalogIds, findByGroup, findMembers, countByGroups };
