const { getDb } = require('../config/database');
const { mapRow } = require('./modelHelpers');

const BOOLEAN_FIELDS = ['hasStattrak', 'hasSouvenir'];
const IDS_CHUNK = 500;

const UPSERT_SQL = `
  INSERT INTO catalog_items (
    id, source, category, name, name_key, search_text, image_url, min_float, max_float,
    has_stattrak, has_souvenir, phase, rarity, updated_at
  ) VALUES (
    @id, @source, @category, @name, @nameKey, @searchText, @imageUrl, @minFloat, @maxFloat,
    @hasStattrak, @hasSouvenir, @phase, @rarity, @updatedAt
  )
  ON CONFLICT(id) DO UPDATE SET
    source = excluded.source, category = excluded.category, name = excluded.name,
    name_key = excluded.name_key, search_text = excluded.search_text,
    image_url = excluded.image_url, min_float = excluded.min_float, max_float = excluded.max_float,
    has_stattrak = excluded.has_stattrak, has_souvenir = excluded.has_souvenir, phase = excluded.phase,
    rarity = excluded.rarity, updated_at = excluded.updated_at`;

// Nomes traduzidos (D369, 11.5): uma linha por item e idioma. Só exibição; o nome canônico é `catalog_items.name`.
const UPSERT_NAME_SQL = `
  INSERT INTO catalog_item_names (catalog_id, language, name) VALUES (@catalogId, @language, @name)
  ON CONFLICT(catalog_id, language) DO UPDATE SET name = excluded.name`;

const mapItem = (row) => mapRow(row, BOOLEAN_FIELDS);

const bit = (v) => (v === true || v === 1 ? 1 : 0);

// Recebe linhas camelCase com `nameKey` e `searchText` já calculados (o model não calcula nada).
function upsertMany(rows, { now = new Date() } = {}) {
  const db = getDb();
  const stmt = db.prepare(UPSERT_SQL);
  const nameStmt = db.prepare(UPSERT_NAME_SQL);
  const updatedAt = now.toISOString();
  db.transaction(() => {
    for (const row of rows) {
      stmt.run({
        id: row.id,
        source: row.source,
        category: row.category,
        name: row.name,
        nameKey: row.nameKey,
        searchText: row.searchText,
        imageUrl: row.imageUrl ?? null,
        minFloat: row.minFloat ?? null,
        maxFloat: row.maxFloat ?? null,
        hasStattrak: bit(row.hasStattrak),
        hasSouvenir: bit(row.hasSouvenir),
        phase: row.phase ?? null,
        rarity: row.rarity ?? null,
        updatedAt,
      });
      for (const [language, name] of Object.entries(row.names || {})) {
        if (typeof name === 'string' && name.trim() !== '') nameStmt.run({ catalogId: row.id, language, name });
      }
    }
  })();
  return rows.length;
}

// Nomes de um idioma: [{ catalogId, name }] (os ids sem tradução não aparecem).
function findNames(ids, language) {
  const unique = [...new Set(ids)];
  const out = [];
  for (let i = 0; i < unique.length; i += IDS_CHUNK) {
    const chunk = unique.slice(i, i + IDS_CHUNK);
    const sql = `SELECT catalog_id, name FROM catalog_item_names WHERE language = ? AND catalog_id IN (${chunk.map(() => '?').join(',')})`;
    for (const row of getDb().prepare(sql).all(language, ...chunk)) out.push({ catalogId: row.catalog_id, name: row.name });
  }
  return out;
}

// Todos os nomes gravados (todos os idiomas): [{ catalogId, language, name }].
function findAllNames() {
  return getDb()
    .prepare('SELECT catalog_id, language, name FROM catalog_item_names')
    .all()
    .map((row) => ({ catalogId: row.catalog_id, language: row.language, name: row.name }));
}

function findById(id) {
  return mapItem(getDb().prepare('SELECT * FROM catalog_items WHERE id = ?').get(id));
}

function findByIds(ids) {
  const unique = [...new Set(ids)];
  const out = [];
  for (let i = 0; i < unique.length; i += IDS_CHUNK) {
    const chunk = unique.slice(i, i + IDS_CHUNK);
    const sql = `SELECT * FROM catalog_items WHERE id IN (${chunk.map(() => '?').join(',')})`;
    for (const row of getDb().prepare(sql).all(...chunk)) out.push(mapItem(row));
  }
  return out;
}

function findByNameKey(nameKey, category) {
  return getDb()
    .prepare('SELECT * FROM catalog_items WHERE name_key = ? AND category = ? ORDER BY id')
    .all(nameKey, category)
    .map(mapItem);
}

// Várias chaves de nome de uma categoria de uma vez (S1, sem uma consulta por item): as linhas por id.
function findByNameKeys(nameKeys, category) {
  const unique = [...new Set(nameKeys)];
  const out = [];
  for (let i = 0; i < unique.length; i += IDS_CHUNK) {
    const chunk = unique.slice(i, i + IDS_CHUNK);
    const sql = `SELECT * FROM catalog_items WHERE category = ? AND name_key IN (${chunk.map(() => '?').join(',')}) ORDER BY id`;
    for (const row of getDb().prepare(sql).all(category, ...chunk)) out.push(mapItem(row));
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// Todas as entradas de um nome normalizado, de qualquer categoria (importação: o tipo do trade não diz a categoria do app).
function findByNameKeyAnyCategory(nameKey) {
  return getDb().prepare('SELECT * FROM catalog_items WHERE name_key = ? ORDER BY id').all(nameKey).map(mapItem);
}

const LIKE_ESCAPE = '\\';
const escapeLike = (text) => text.replace(/[\\%_]/g, (c) => LIKE_ESCAPE + c);

// Cada token precisa aparecer em search_text (LIKE com ESCAPE, `%`, `_` e `\` literais).
// `dedupe` (D115): colapsa entradas funcionalmente idênticas (categoria, nome, fase, faixa de float, StatTrak/Souvenir);
// o representante tem imagem primeiro e depois o menor id. `total` conta grupos.
function search({ tokens, category, limit, dedupe = false }) {
  const conditions = tokens.map(() => `search_text LIKE ? ESCAPE '${LIKE_ESCAPE}'`);
  const params = tokens.map((t) => `%${escapeLike(t)}%`);
  if (category !== undefined) {
    conditions.push('category = ?');
    params.push(category);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const db = getDb();
  const first = tokens.length ? `${escapeLike(tokens[0])}%` : '%';
  const order = `ORDER BY (CASE WHEN name_key LIKE ? ESCAPE '${LIKE_ESCAPE}' THEN 0 ELSE 1 END), length(name), name, id`;

  if (!dedupe) {
    const total = db.prepare(`SELECT COUNT(*) AS n FROM catalog_items ${where}`).get(...params).n;
    const rows = db.prepare(`SELECT * FROM catalog_items ${where} ${order} LIMIT ?`).all(...params, first, limit).map(mapItem);
    return { rows, total };
  }

  const ranked = `
    WITH ranked AS (
      SELECT *, ROW_NUMBER() OVER (
        PARTITION BY category, name_key, COALESCE(phase, ''), min_float, max_float, has_stattrak, has_souvenir
        ORDER BY (image_url IS NULL), id
      ) AS rn
      FROM catalog_items ${where}
    )`;
  const total = db.prepare(`${ranked} SELECT COUNT(*) AS n FROM ranked WHERE rn = 1`).get(...params).n;
  const rows = db
    .prepare(`${ranked} SELECT * FROM ranked WHERE rn = 1 ${order} LIMIT ?`)
    .all(...params, first, limit)
    .map(({ rn, ...row }) => mapItem(row));
  return { rows, total };
}

function countBySource() {
  const counts = { SKINS: 0, STICKERS: 0, CRATES: 0, KEYCHAINS: 0, AGENTS: 0, PATCHES: 0, COLLECTIBLES: 0 };
  for (const row of getDb().prepare('SELECT source, COUNT(*) AS n FROM catalog_items GROUP BY source').all()) {
    counts[row.source] = row.n;
  }
  return counts;
}

module.exports = { upsertMany, findNames, findAllNames, findById, findByIds, findByNameKey, findByNameKeys, findByNameKeyAnyCategory, search, countBySource };
