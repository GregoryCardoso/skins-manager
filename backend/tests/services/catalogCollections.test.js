'use strict';

// 16.1 (D412): coleções e caixas das skins no catálogo. Migração v031, adaptador, snapshot formato 3, mesclagem no refresh e no
// catálogo embutido, e o caso "download sem coleções".
const fs = require('fs');
const os = require('os');
const path = require('path');
const { closeDb, getDb, openDatabase } = require('../../src/config/database');
const { MIGRATIONS } = require('../../src/config/migrations');
const { CATALOG_BASE_URL, CATALOG_SNAPSHOT_PATH } = require('../../src/config/constants');
const CatalogItem = require('../../src/models/CatalogItem');
const CatalogItemCollection = require('../../src/models/CatalogItemCollection');
const Setting = require('../../src/models/Setting');
const svc = require('../../src/services/catalogService');
const adapter = require('../../src/services/catalog/csgoApiAdapter');
const { freshDb } = require('../helpers/fixtures');

const API_FIX = path.join(__dirname, '..', 'fixtures', 'csgo-api');
const NOW = new Date('2026-12-22T12:00:00.000Z');
const FILES = ['skins', 'stickers', 'crates', 'keychains', 'agents', 'patches', 'collectibles', 'highlights'];

let tmpRoot;
beforeAll(() => { tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-collections-')); });
afterAll(() => {
  closeDb();
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* temporário */ }
});
beforeEach(() => { freshDb(); jest.restoreAllMocks(); });

const group = (id, name) => ({ id, name, image: 'https://example.com/x.png' });
const COL_A = group('collection-set-a', 'The A Collection');
const COL_B = group('collection-set-b', 'The B Collection');
const CASE_1 = group('crate-1', 'Revolver Case');
const CASE_2 = group('crate-2', 'Chroma Case');

// Fixture da CSGO-API com coleções e caixas injetadas em skins escolhidas (o resto do fixture não traz grupos).
function skinsJson({ withGroups = true } = {}) {
  const skins = JSON.parse(fs.readFileSync(path.join(API_FIX, 'en', 'skins.json'), 'utf8'));
  if (!withGroups) return JSON.stringify(skins);
  const byId = (id) => skins.find((s) => s.id === id);
  byId('skin-ak-redline').collections = [COL_A];
  byId('skin-ak-redline').crates = [CASE_1, CASE_2];
  byId('skin-deagle-ddpat').collections = [COL_A, COL_B];
  byId('skin-karambit-doppler-p1').collections = [];
  byId('skin-karambit-doppler-p1').crates = [CASE_1];
  byId('skin-sport-gloves-pandora').crates = [CASE_2];
  return JSON.stringify(skins);
}

function makeFetch({ withGroups = true } = {}) {
  return async (url) => {
    const rel = url.slice(CATALOG_BASE_URL.length);
    const [lang, file] = rel.split('/');
    if (!fs.existsSync(path.join(API_FIX, lang))) return { ok: false, status: 404, text: async () => '[]' };
    const name = file.replace('.json', '');
    const body = name === 'skins' && lang === 'en' ? skinsJson({ withGroups }) : fs.readFileSync(path.join(API_FIX, lang, file), 'utf8');
    return { ok: true, status: 200, text: async () => body };
  };
}

const groupsOf = (id) => CatalogItemCollection.findByCatalogIds([id]).map((g) => `${g.kind}:${g.groupId}`);

describe('migração v031', () => {
  const UP_TO_30 = MIGRATIONS.filter((m) => m.version <= 30);

  test('banco v30 com dados vira v31: nada se perde, tabela nasce vazia, backup da v30', () => {
    const dbPath = path.join(tmpRoot, 'a', 'inventory.sqlite');
    const seed = openDatabase(dbPath, { migrations: UP_TO_30 });
    seed.prepare(
      `INSERT INTO catalog_items (id, source, category, name, name_key, search_text, updated_at)
       VALUES ('skin-x', 'SKINS', 'SKIN', 'X | Y', 'x | y', 'x | y', 'u')`
    ).run();
    seed.prepare("INSERT INTO catalog_item_names VALUES ('skin-x', 'pt-BR', 'X Y')").run();
    const csf = seed.prepare("SELECT id FROM stores WHERE name = 'CSFloat'").get().id;
    seed.prepare(
      `INSERT INTO items (name, category, variant, acquisition_type, purchase_store_id, purchase_price_cents, acquired_at, created_at, updated_at)
       VALUES ('AK-47 | Redline', 'SKIN', 'NORMAL', 'COMPRA', ?, 1000, '2026-10-01T00:00:00.000Z', 'c', 'u')`
    ).run(csf);
    const tables = ['catalog_items', 'catalog_item_names', 'items', 'stores', 'settings', 'item_operations'];
    const before = Object.fromEntries(tables.map((t) => [t, seed.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()]));
    seed.close();

    const db = openDatabase(dbPath, { now: NOW });
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(33);
      expect(db.pragma('foreign_key_check')).toEqual([]);
      for (const t of tables) expect(db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()).toEqual(before[t]);
      expect(db.prepare('SELECT COUNT(*) AS n FROM catalog_item_collections').get().n).toBe(0);
      expect(db.prepare("SELECT strict FROM pragma_table_list('catalog_item_collections')").get().strict).toBe(1);
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_catalog_item_collections_group'").get()).toBeTruthy();

      const ins = db.prepare('INSERT INTO catalog_item_collections (catalog_id, kind, group_id, group_name) VALUES (?, ?, ?, ?)');
      ins.run('skin-x', 'COLLECTION', 'c1', 'The C1 Collection');
      expect(() => ins.run('skin-x', 'COLLECTION', 'c1', 'repetido')).toThrow(); // PK
      expect(() => ins.run('skin-x', 'OUTRO', 'c2', 'x')).toThrow(/CHECK/);
      expect(() => ins.run('skin-x', 'CRATE', '', 'x')).toThrow(/CHECK/);
      expect(() => ins.run('skin-x', 'CRATE', 'g'.repeat(101), 'x')).toThrow(/CHECK/);
      expect(() => ins.run('skin-x', 'CRATE', 'c3', '  \t')).toThrow(/CHECK/);
      expect(() => ins.run('nao-existe', 'CRATE', 'c4', 'x')).toThrow(/FOREIGN KEY/);
      ins.run('skin-x', 'CRATE', 'c1', 'Mesmo id em outro tipo vale'); // a chave inclui o tipo
      db.prepare("DELETE FROM catalog_items WHERE id = 'skin-x'").run(); // ON DELETE CASCADE
      expect(db.prepare('SELECT COUNT(*) AS n FROM catalog_item_collections').get().n).toBe(0);
    } finally {
      db.close();
    }
    const backups = fs.readdirSync(path.join(path.dirname(dbPath), 'backups')).filter((f) => f.startsWith('inventory-v30-'));
    expect(backups).toHaveLength(1);
  });
});

describe('adaptador: coleções e caixas', () => {
  const raw = (extra) => [{ id: 'skin-1', name: 'AK-47 | Teste', category: { id: 'csgo_inventory_weapon_category_rifles' }, ...extra }];

  test('mapSkins lê collections e crates ([{ id, name }]; imagem ignorada)', () => {
    const { rows } = adapter.mapSkins(raw({ collections: [COL_A], crates: [CASE_1, CASE_2] }), {});
    expect(rows[0].collections).toEqual([{ id: 'collection-set-a', name: 'The A Collection' }]);
    expect(rows[0].crates).toEqual([{ id: 'crate-1', name: 'Revolver Case' }, { id: 'crate-2', name: 'Chroma Case' }]);
  });

  test('sem os campos (ou inválidos): listas vazias; ids inválidos, nomes vazios e repetidos são ignorados', () => {
    expect(adapter.mapSkins(raw({}), {}).rows[0]).toMatchObject({ collections: [], crates: [] });
    expect(adapter.mapSkins(raw({ collections: 'x', crates: null }), {}).rows[0]).toMatchObject({ collections: [], crates: [] });
    const messy = [null, {}, { id: 'a b', name: 'espaço' }, { id: 'ok', name: '   ' }, { id: 'g'.repeat(101), name: 'longo' },
      { id: 'dup', name: ' Primeiro ' }, { id: 'dup', name: 'Segundo' }, { id: 'ok2', name: 'Bom' }];
    expect(adapter.mapSkins(raw({ crates: messy }), {}).rows[0].crates).toEqual([{ id: 'dup', name: 'Primeiro' }, { id: 'ok2', name: 'Bom' }]);
  });

  test('facas e luvas também trazem as caixas (skins.json)', () => {
    const knife = [{ id: 'k1', name: '★ Karambit | Fade', category: { id: 'sfui_invpanel_filter_melee' }, crates: [CASE_1] },
      { id: 'g1', name: '★ Sport Gloves | Pandora', category: { id: 'sfui_invpanel_filter_gloves' }, crates: [CASE_2] }];
    const { rows } = adapter.mapSkins(knife, {});
    expect(rows.map((r) => [r.category, r.crates.map((c) => c.id)])).toEqual([['FACA', ['crate-1']], ['LUVA', ['crate-2']]]);
  });

  test('collections/crates do próprio sticker são ignorados (o conteúdo das cápsulas vem do crates.json)', () => {
    const { rows } = adapter.mapCatalog({ en: { STICKERS: [{ id: 's1', name: 'Sticker | A', collections: [COL_A] }] } });
    expect(rows[0].collections).toBeUndefined();
  });
});

describe('snapshot formato 3', () => {
  const row = (id, extra = {}) => ({
    id, source: 'SKINS', category: 'SKIN', name: `Nome ${id}`, names: {}, imageUrl: null, minFloat: null, maxFloat: null,
    hasStattrak: 0, hasSouvenir: 0, phase: null, rarity: 'Restricted', ...extra,
  });

  test('serializa 14 colunas (collections e crates no fim, ordenadas por id, nulo quando vazio) e a ida e volta preserva', () => {
    const rows = [
      row('b', { collections: [{ id: 'z-col', name: 'Z' }, { id: 'a-col', name: 'A' }], crates: [{ id: 'crate-1', name: 'Case 1' }] }),
      row('a', { collections: [], crates: undefined }),
    ];
    const json = JSON.parse(svc.serializeSnapshot(rows, { now: NOW }));
    expect(json.formatVersion).toBe(3);
    expect(json.columns.slice(-2)).toEqual(['collections', 'crates']);
    expect(json.rows[0]).toHaveLength(14);
    expect(json.rows[0].slice(-2)).toEqual([null, null]);
    expect(json.rows[1].slice(-2)).toEqual([[['a-col', 'A'], ['z-col', 'Z']], [['crate-1', 'Case 1']]]);
    const parsed = svc.parseSnapshot(svc.serializeSnapshot(rows, { now: NOW })).rows;
    expect(parsed[0]).toMatchObject({ id: 'a', collections: [], crates: [] });
    expect(parsed[1]).toMatchObject({
      id: 'b', collections: [{ id: 'a-col', name: 'A' }, { id: 'z-col', name: 'Z' }], crates: [{ id: 'crate-1', name: 'Case 1' }],
    });
  });

  test.each([
    ['coleções que não são lista', (r) => { r[12] = 'x'; }],
    ['par com um só item', (r) => { r[12] = [['a']]; }],
    ['id com espaço', (r) => { r[13] = [['a b', 'Nome']]; }],
    ['id com 101 caracteres', (r) => { r[13] = [['x'.repeat(101), 'Nome']]; }],
    ['nome vazio', (r) => { r[12] = [['a', '  ']]; }],
    ['nome que não é texto', (r) => { r[12] = [['a', 5]]; }],
    ['id repetido na mesma linha', (r) => { r[13] = [['a', 'A'], ['a', 'B']]; }],
    ['linha com 12 colunas no formato 3', (r) => { r.length = 12; }],
  ])('parseSnapshot recusa: %s', (_name, mutate) => {
    const snap = JSON.parse(svc.serializeSnapshot([row('a')], { now: NOW }));
    mutate(snap.rows[0]);
    expect(() => svc.parseSnapshot(snap)).toThrow(expect.objectContaining({ status: 502, code: 'CATALOG_INVALID_FORMAT' }));
  });

  test('formatos 1 e 2 (12 colunas) continuam aceitos, sem coleções', () => {
    const snap = JSON.parse(svc.serializeSnapshot([row('a')], { now: NOW }));
    snap.formatVersion = 2;
    snap.columns = snap.columns.slice(0, 12);
    snap.rows = snap.rows.map((r) => r.slice(0, 12));
    expect(svc.parseSnapshot(snap).rows[0]).toMatchObject({ id: 'a', collections: [], crates: [] });
  });

  test('o catálogo embutido do projeto (data/seed/catalog.json) é formato 3 e traz coleções e caixas', () => {
    const text = fs.readFileSync(CATALOG_SNAPSHOT_PATH, 'utf8');
    expect(JSON.parse(text).formatVersion).toBe(3);
    const skins = svc.parseSnapshot(text).rows.filter((r) => r.source === 'SKINS');
    const withCollection = skins.filter((r) => r.collections.length > 0);
    expect(withCollection.length).toBeGreaterThan(1000);
    expect(skins.filter((r) => r.category === 'FACA' && r.crates.length > 0).length).toBeGreaterThan(400);
    expect(skins.filter((r) => r.category === 'LUVA' && r.crates.length > 0).length).toBeGreaterThan(50);
    expect(new Set(skins.flatMap((r) => r.collections.map((g) => g.id))).size).toBeGreaterThan(50);
    // fora das skins, só o conteúdo das cápsulas (D434): stickers e patches com caixas, nunca com coleções
    const others = svc.parseSnapshot(text).rows.filter((r) => r.source !== 'SKINS');
    expect(others.every((r) => r.collections.length === 0)).toBe(true);
    expect(others.filter((r) => !['STICKERS', 'PATCHES', 'COLLECTIBLES'].includes(r.source)).every((r) => r.crates.length === 0)).toBe(true);
    const capsules = new Set(others.filter((r) => r.category === 'CAPSULA').map((r) => r.id));
    const linked = new Set(others.flatMap((r) => r.crates.map((g) => g.id)));
    expect([...linked].every((id) => capsules.has(id))).toBe(true);
    // só ficam sem conteúdo as que a fonte não descreve; as 4 de broches têm (D444)
    expect([...capsules].filter((id) => !linked.has(id)).length).toBeLessThanOrEqual(4);
    for (const id of ['crate-4235', 'crate-4284', 'crate-4481', 'crate-4693']) expect(linked.has(id)).toBe(true);
    // AK-47 | Redline: coleção Phoenix (sanidade com o jogo)
    const redline = skins.find((r) => r.name === 'AK-47 | Redline');
    expect(redline.collections.map((g) => g.name)).toContain('The Phoenix Collection');
  });
});

describe('refreshCatalog com coleções', () => {
  test('grava os grupos, por skin, e o status passa a ter hasCollections', async () => {
    expect(svc.getCatalogStatus().hasCollections).toBe(false);
    const result = await svc.refreshCatalog({ fetchFn: makeFetch(), now: NOW });
    expect(result.collectionsMissing).toBe(false);
    expect(result.hasCollections).toBe(true);
    expect(groupsOf('skin-ak-redline')).toEqual(['COLLECTION:collection-set-a', 'CRATE:crate-1', 'CRATE:crate-2']);
    expect(groupsOf('skin-deagle-ddpat')).toEqual(['COLLECTION:collection-set-a', 'COLLECTION:collection-set-b']); // mais de uma coleção
    expect(groupsOf('skin-karambit-doppler-p1')).toEqual(['CRATE:crate-1']);
    expect(groupsOf('skin-sport-gloves-pandora')).toEqual(['CRATE:crate-2']);
    expect(groupsOf('skin-karambit-fade')).toEqual([]);
    expect(CatalogItemCollection.countByKind()).toEqual({ COLLECTION: 3, CRATE: 4 });
    expect(CatalogItemCollection.findByGroup('CRATE', 'crate-2').map((g) => g.catalogId)).toEqual(['skin-ak-redline', 'skin-sport-gloves-pandora']);
  });

  test('um novo refresh substitui os grupos das skins do download (saiu da caixa, sai do banco) e é idempotente', async () => {
    await svc.refreshCatalog({ fetchFn: makeFetch(), now: NOW });
    const again = await svc.refreshCatalog({ fetchFn: makeFetch(), now: NOW });
    expect(again.collectionsMissing).toBe(false);
    expect(CatalogItemCollection.count()).toBe(7);
    const changed = async (url) => {
      const res = await makeFetch()(url);
      if (!url.endsWith('en/skins.json')) return res;
      const skins = JSON.parse(await res.text());
      skins.find((s) => s.id === 'skin-ak-redline').crates = [CASE_2];
      skins.find((s) => s.id === 'skin-deagle-ddpat').collections = [COL_B];
      return { ok: true, status: 200, text: async () => JSON.stringify(skins) };
    };
    await svc.refreshCatalog({ fetchFn: changed, now: NOW });
    expect(groupsOf('skin-ak-redline')).toEqual(['COLLECTION:collection-set-a', 'CRATE:crate-2']);
    expect(groupsOf('skin-deagle-ddpat')).toEqual(['COLLECTION:collection-set-b']);
  });

  test('download SEM nenhuma coleção: os grupos gravados ficam, o resto atualiza e o refresh avisa (collectionsMissing)', async () => {
    await svc.refreshCatalog({ fetchFn: makeFetch(), now: NOW });
    const grouped = CatalogItemCollection.findByCatalogIds(['skin-ak-redline', 'skin-deagle-ddpat', 'skin-karambit-doppler-p1', 'skin-sport-gloves-pandora']);
    expect(grouped).toHaveLength(7);
    const later = new Date('2026-12-23T12:00:00.000Z');
    const result = await svc.refreshCatalog({ fetchFn: makeFetch({ withGroups: false }), now: later });
    expect(result.collectionsMissing).toBe(true);
    expect(result.hasCollections).toBe(true); // as antigas continuam
    expect(result.catalogUpdatedAt).toBe(later.toISOString()); // não é erro: o catálogo atualizou
    expect(CatalogItemCollection.findByCatalogIds(grouped.map((g) => g.catalogId))).toEqual(grouped);
  });

  test('o refresh não apaga grupos de skins que não vieram no download', async () => {
    await svc.refreshCatalog({ fetchFn: makeFetch(), now: NOW });
    CatalogItem.upsertMany([{
      id: 'skin-antiga', source: 'SKINS', category: 'SKIN', name: 'Antiga | Skin', names: {}, nameKey: 'antiga | skin', searchText: 'antiga | skin',
    }], { now: NOW });
    CatalogItemCollection.insertMissing([{ catalogId: 'skin-antiga', kind: 'COLLECTION', groupId: 'col-antiga', groupName: 'Antiga' }]);
    await svc.refreshCatalog({ fetchFn: makeFetch(), now: NOW });
    expect(groupsOf('skin-antiga')).toEqual(['COLLECTION:col-antiga']);
  });

  test('o refresh com coleções mantém os nomes já gravados de outro idioma (sem regressão da 11.5)', async () => {
    await svc.refreshCatalog({ fetchFn: makeFetch(), now: NOW });
    getDb().prepare("INSERT INTO catalog_item_names VALUES ('skin-ak-redline', 'ja', 'AK-47 | レッドライン')").run();
    await svc.refreshCatalog({ fetchFn: makeFetch(), now: NOW });
    expect(CatalogItem.findNames(['skin-ak-redline'], 'ja').map((n) => n.name)).toEqual(['AK-47 | レッドライン']);
  });
});

describe('syncBundledCatalog com coleções (catálogo já instalado)', () => {
  const snapRow = (id, name, extra = {}) => ({
    id, source: 'SKINS', category: 'SKIN', name, names: {}, imageUrl: null, minFloat: null, maxFloat: null,
    hasStattrak: 0, hasSouvenir: 0, phase: null, rarity: 'Mil-Spec Grade', ...extra,
  });
  const writeSnap = (file, rows, now) => {
    const p = path.join(tmpRoot, file);
    fs.writeFileSync(p, svc.serializeSnapshot(rows, { now }));
    return p;
  };

  function installNewerCatalog() {
    // catálogo "atualizado" depois do embutido, com nome e imagem mais novos e sem grupos (como quem veio de uma versão sem coleções)
    CatalogItem.upsertMany([
      { ...snapRow('a', 'Alpha Novo'), nameKey: 'alpha novo', searchText: 'alpha novo', imageUrl: 'https://example.com/novo.png' },
      { ...snapRow('b', 'Beta'), nameKey: 'beta', searchText: 'beta' },
    ], { now: NOW });
    Setting.update({ catalogUpdatedAt: '2026-12-10T00:00:00.000Z' }, { now: NOW });
  }

  test('tabela vazia e embutido mais antigo: importa só os grupos, sem regravar nomes/imagens nem a data', () => {
    installNewerCatalog();
    const file = writeSnap('older.json', [
      snapRow('a', 'Alpha Velho', { imageUrl: 'https://example.com/velho.png', collections: [{ id: 'col-1', name: 'Col 1' }], crates: [{ id: 'cr-1', name: 'Case 1' }] }),
      snapRow('b', 'Beta', { collections: [{ id: 'col-2', name: 'Col 2' }] }),
      snapRow('c-fora', 'Fora do catálogo', { collections: [{ id: 'col-3', name: 'Col 3' }] }), // id que o catálogo instalado não tem
    ], new Date('2026-11-25T00:00:00.000Z'));
    const result = svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    expect(result.error).toBeNull();
    expect(result.imported).toBe(0);
    expect(result.collectionsImported).toBe(3) // a linha do id fora do catálogo não conta;
    expect(groupsOf('a')).toEqual(['COLLECTION:col-1', 'CRATE:cr-1']);
    expect(groupsOf('b')).toEqual(['COLLECTION:col-2']);
    expect(groupsOf('c-fora')).toEqual([]);
    expect(CatalogItem.findById('a')).toMatchObject({ name: 'Alpha Novo', imageUrl: 'https://example.com/novo.png' });
    expect(CatalogItem.findById('c-fora')).toBeFalsy();
    expect(Setting.get().catalogUpdatedAt).toBe('2026-12-10T00:00:00.000Z');
    expect(svc.getCatalogStatus().hasCollections).toBe(true);
  });

  test('segunda chamada não faz nada (tabela já preenchida) e não desfaz grupos mais novos', () => {
    installNewerCatalog();
    const file = writeSnap('older2.json', [snapRow('a', 'A', { collections: [{ id: 'col-1', name: 'Col 1' }] })], new Date('2026-11-25T00:00:00.000Z'));
    svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    CatalogItemCollection.replaceForCatalogIds(['a'], [{ catalogId: 'a', kind: 'COLLECTION', groupId: 'col-9', groupName: 'Col 9' }]);
    const again = svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    expect(again.collectionsImported).toBe(0);
    expect(groupsOf('a')).toEqual(['COLLECTION:col-9']);
  });

  test('embutido antigo (formato 2, sem grupos) em catálogo mais novo: nada é gravado e a tabela fica vazia', () => {
    installNewerCatalog();
    const snap = JSON.parse(svc.serializeSnapshot([snapRow('a', 'A')], { now: new Date('2026-11-25T00:00:00.000Z') }));
    snap.formatVersion = 2;
    snap.columns = snap.columns.slice(0, 12);
    snap.rows = snap.rows.map((r) => r.slice(0, 12));
    const file = path.join(tmpRoot, 'v2.json');
    fs.writeFileSync(file, JSON.stringify(snap));
    const result = svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    expect(result).toMatchObject({ error: null, imported: 0, collectionsImported: 0 });
    expect(CatalogItemCollection.count()).toBe(0);
  });

  test('embutido mais novo: importação completa grava catálogo e grupos; um banco novo sem catálogo recebe tudo', () => {
    const file = writeSnap('newer.json', [snapRow('a', 'Alpha', { collections: [{ id: 'col-1', name: 'Col 1' }] })], new Date('2026-12-22T00:00:00.000Z'));
    const result = svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    expect(result).toMatchObject({ imported: 1, error: null });
    expect(groupsOf('a')).toEqual(['COLLECTION:col-1']);
    expect(Setting.get().catalogUpdatedAt).toBe('2026-12-22T00:00:00.000Z');
  });

  test('o catálogo embutido real, num banco novo, deixa todas as skins com coleção ou caixa consultáveis', () => {
    freshDb();
    const result = svc.syncBundledCatalog({ now: NOW });
    expect(result.error).toBeNull();
    const kinds = CatalogItemCollection.countByKind();
    expect(kinds.COLLECTION).toBeGreaterThan(1000);
    expect(kinds.CRATE).toBeGreaterThan(3000);
    expect(svc.getCatalogStatus().hasCollections).toBe(true);
  });
});

describe('model CatalogItemCollection', () => {
  test('replaceForCatalogIds ignora ids inexistentes (sem violar a FK) e apaga só os ids informados', () => {
    CatalogItem.upsertMany([
      { id: 'a', source: 'SKINS', category: 'SKIN', name: 'A', names: {}, nameKey: 'a', searchText: 'a' },
      { id: 'b', source: 'SKINS', category: 'SKIN', name: 'B', names: {}, nameKey: 'b', searchText: 'b' },
    ], { now: NOW });
    CatalogItemCollection.replaceForCatalogIds(['a', 'b'], [
      { catalogId: 'a', kind: 'COLLECTION', groupId: 'c1', groupName: 'C1' },
      { catalogId: 'b', kind: 'COLLECTION', groupId: 'c1', groupName: 'C1' },
      { catalogId: 'fantasma', kind: 'COLLECTION', groupId: 'c1', groupName: 'C1' },
    ]);
    expect(CatalogItemCollection.count()).toBe(2);
    CatalogItemCollection.replaceForCatalogIds(['a'], []);
    expect(CatalogItemCollection.findByGroup('COLLECTION', 'c1').map((g) => g.catalogId)).toEqual(['b']);
  });
});
