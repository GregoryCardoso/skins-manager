'use strict';

// QA da 16.1 (D412/D420): casos de borda da migração v031, do preenchimento a partir do embutido, do refresh, do adaptador e do snapshot
// formato 3. Só bancos temporários (arquivo em tmpdir ou :memory:); nunca o banco real.
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const Database = require('better-sqlite3');
const { closeDb, getDb, openDatabase } = require('../../src/config/database');
const { MIGRATIONS } = require('../../src/config/migrations');
const { CATALOG_BASE_URL, CATALOG_SNAPSHOT_PATH } = require('../../src/config/constants');
const CatalogItem = require('../../src/models/CatalogItem');
const CatalogItemCollection = require('../../src/models/CatalogItemCollection');
const Setting = require('../../src/models/Setting');
const svc = require('../../src/services/catalogService');
const adapter = require('../../src/services/catalog/csgoApiAdapter');
const { freshDb } = require('../helpers/fixtures');
const { makeApp } = require('../helpers/apiFixtures');

const API_FIX = path.join(__dirname, '..', 'fixtures', 'csgo-api');
const NOW = new Date('2026-12-22T12:00:00.000Z');
const OLD = new Date('2026-11-25T00:00:00.000Z');

let tmpRoot;
beforeAll(() => { tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-collections-qa-')); });
afterAll(() => {
  closeDb();
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* temporário */ }
});
beforeEach(() => { freshDb(); });

const groupsOf = (id) => CatalogItemCollection.findByCatalogIds([id]).map((g) => `${g.kind}:${g.groupId}`);
const dumpAll = (db, skip = []) => {
  const out = {};
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
    if (skip.includes(name)) continue;
    out[name] = db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
  }
  return out;
};

// ---------------------------------------------------------------------------------------------------------------------------------
describe('migração v031 com dados reais de exemplo', () => {
  const UP_TO_30 = MIGRATIONS.filter((m) => m.version <= 30);

  function seedV30(dbPath) {
    const db = openDatabase(dbPath, { migrations: UP_TO_30 });
    const insCat = db.prepare(
      `INSERT INTO catalog_items (id, source, category, name, name_key, search_text, image_url, min_float, max_float, has_stattrak,
         has_souvenir, phase, rarity, updated_at) VALUES (?, 'SKINS', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    );
    insCat.run('skin-a', 'SKIN', 'AK-47 | Redline', 'ak-47 | redline', 'ak-47 | redline', 'https://x/a.png', 0.1, 0.7, 1, null, 'Classified', '2026-12-10T00:00:00.000Z');
    insCat.run('skin-k', 'FACA', '★ Karambit | Doppler', '★ karambit | doppler', 'karambit doppler', null, 0, 0.08, 0, 'Phase 2', 'Covert', '2026-12-10T00:00:00.000Z');
    db.prepare("INSERT INTO catalog_item_names VALUES ('skin-a', 'ja', 'AK-47 | レッドライン')").run();
    db.prepare("INSERT INTO catalog_item_names VALUES ('skin-a', 'pt-BR', 'AK-47 | Linha Vermelha')").run();
    db.prepare('UPDATE settings SET catalog_updated_at = ?').run('2026-12-10T00:00:00.000Z');
    const csf = db.prepare("SELECT id FROM stores WHERE name = 'CSFloat'").get().id;
    const insItem = db.prepare(
      `INSERT INTO items (name, category, variant, acquisition_type, purchase_store_id, purchase_price_cents, acquired_at, catalog_id,
         created_at, updated_at) VALUES (?, ?, 'NORMAL', 'COMPRA', ?, ?, '2026-10-01T00:00:00.000Z', ?, 'c', 'u')`
    );
    insItem.run('AK-47 | Redline', 'SKIN', csf, 1000, 'skin-a');
    insItem.run('★ Karambit | Doppler', 'FACA', csf, 90000, 'skin-k');
    db.close();
  }

  test('nenhuma linha de nenhuma tabela existente muda; backup v30 feito e íntegro; a tabela nova nasce vazia', () => {
    const dbPath = path.join(tmpRoot, 'm1', 'inventory.sqlite');
    seedV30(dbPath);
    const raw = new Database(dbPath, { readonly: true });
    const before = dumpAll(raw);
    raw.close();

    const db = openDatabase(dbPath, { now: NOW });
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(33);
      expect(dumpAll(db, ['catalog_item_collections', 'craft_plans', 'craft_plan_inputs', 'craft_plan_outcomes'])).toEqual(before);
      expect(db.prepare('SELECT COUNT(*) AS n FROM catalog_item_collections').get().n).toBe(0);
      expect(db.pragma('foreign_key_check')).toEqual([]);
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      db.close();
    }
    const dir = path.join(path.dirname(dbPath), 'backups');
    const backups = fs.readdirSync(dir).filter((f) => f.startsWith('inventory-v30-'));
    expect(backups).toHaveLength(1);
    const bk = new Database(path.join(dir, backups[0]), { readonly: true });
    try {
      expect(bk.pragma('user_version', { simple: true })).toBe(30);
      expect(dumpAll(bk)).toEqual(before); // cópia idêntica ao estado anterior
      expect(bk.prepare("SELECT name FROM sqlite_master WHERE name = 'catalog_item_collections'").get()).toBeUndefined();
    } finally {
      bk.close();
    }
  });

  test('reabrir o banco já na v031: sem novo backup, sem alterar nada, sem duplicar grupos', () => {
    const dbPath = path.join(tmpRoot, 'm2', 'inventory.sqlite');
    seedV30(dbPath);
    let db = openDatabase(dbPath, { now: NOW });
    const ins = db.prepare('INSERT INTO catalog_item_collections VALUES (?, ?, ?, ?)');
    ins.run('skin-a', 'COLLECTION', 'c1', 'The Phoenix Collection');
    ins.run('skin-k', 'CRATE', 'cr1', 'Chroma Case');
    const snapshot = dumpAll(db);
    db.close();
    const dir = path.join(path.dirname(dbPath), 'backups');
    const filesBefore = fs.readdirSync(dir).sort();

    for (let i = 0; i < 3; i += 1) {
      db = openDatabase(dbPath, { now: new Date(NOW.getTime() + 60000 * (i + 1)) });
      expect(db.pragma('user_version', { simple: true })).toBe(33);
      expect(dumpAll(db)).toEqual(snapshot);
      db.close();
    }
    expect(fs.readdirSync(dir).sort()).toEqual(filesBefore);
  });

  test('banco novo (v0 até v31) funciona e a coluna do índice existe', () => {
    const db = openDatabase(path.join(tmpRoot, 'm3', 'inventory.sqlite'));
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
      const cols = db.prepare("SELECT name FROM pragma_table_info('catalog_item_collections')").all().map((c) => c.name);
      expect(cols).toEqual(['catalog_id', 'kind', 'group_id', 'group_name']);
      expect(db.prepare("SELECT 1 FROM pragma_index_list('catalog_item_collections') WHERE name = 'idx_catalog_item_collections_group'").get()).toBeTruthy();
    } finally {
      db.close();
    }
  });

  test('o group_id aceita exatamente 100 caracteres e o nome aceita Unicode', () => {
    const db = getDb();
    CatalogItem.upsertMany([{ id: 'u1', source: 'SKINS', category: 'SKIN', name: 'U', names: {}, nameKey: 'u', searchText: 'u' }], { now: NOW });
    const ins = db.prepare('INSERT INTO catalog_item_collections VALUES (?, ?, ?, ?)');
    ins.run('u1', 'COLLECTION', 'g'.repeat(100), 'コレクション');
    expect(CatalogItemCollection.count()).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('syncBundledCatalog: preenchimento a partir do embutido', () => {
  const snapRow = (id, name, extra = {}) => ({
    id, source: 'SKINS', category: 'SKIN', name, names: {}, imageUrl: null, minFloat: null, maxFloat: null,
    hasStattrak: 0, hasSouvenir: 0, phase: null, rarity: 'Mil-Spec Grade', ...extra,
  });
  const writeSnap = (file, rows, now) => {
    const p = path.join(tmpRoot, file);
    fs.writeFileSync(p, svc.serializeSnapshot(rows, { now }));
    return p;
  };
  const catalogRowDump = () => getDb().prepare('SELECT * FROM catalog_items ORDER BY id').all();
  const namesDump = () => getDb().prepare('SELECT * FROM catalog_item_names ORDER BY catalog_id, language').all();

  function installRichCatalog() {
    CatalogItem.upsertMany([
      {
        id: 'a', source: 'SKINS', category: 'SKIN', name: 'Alpha Novo', nameKey: 'alpha novo', searchText: 'alpha novo ja nome',
        names: { ja: 'アルファ', 'pt-BR': 'Alfa' }, imageUrl: 'https://example.com/novo.png', minFloat: 0.12, maxFloat: 0.66,
        hasStattrak: 1, hasSouvenir: 1, phase: 'Phase 1', rarity: 'Covert',
      },
      { id: 'b', source: 'SKINS', category: 'FACA', name: 'Beta', nameKey: 'beta', searchText: 'beta', names: {} },
      { id: 's', source: 'STICKERS', category: 'STICKER', name: 'Sticker S', nameKey: 'sticker s', searchText: 'sticker s', names: {} },
    ], { now: NOW });
    Setting.update({ catalogUpdatedAt: '2026-12-10T00:00:00.000Z' }, { now: NOW });
  }

  test('embutido mais antigo + tabela vazia: nomes (todos os idiomas), imagens, floats, raridade e data ficam intactos', () => {
    installRichCatalog();
    const catBefore = catalogRowDump();
    const namesBefore = namesDump();
    const file = writeSnap('o1.json', [
      snapRow('a', 'Alpha Velho', {
        names: { ja: 'Velho', de: 'Alt' }, imageUrl: 'https://old/x.png', minFloat: 0, maxFloat: 1, rarity: 'Consumer', phase: 'Phase 9',
        collections: [{ id: 'col-1', name: 'Col 1' }], crates: [{ id: 'cr-1', name: 'Case 1' }],
      }),
      snapRow('b', 'Beta', { category: 'FACA', crates: [{ id: 'cr-1', name: 'Case 1' }, { id: 'cr-2', name: 'Case 2' }] }),
    ], OLD);
    const result = svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    expect(result).toMatchObject({ error: null, imported: 0, collectionsImported: 4 });
    expect(catalogRowDump()).toEqual(catBefore); // inclusive updated_at das linhas
    expect(namesDump()).toEqual(namesBefore); // nenhum nome 'de' novo, 'ja' não regravado
    expect(Setting.get().catalogUpdatedAt).toBe('2026-12-10T00:00:00.000Z');
    expect(groupsOf('a')).toEqual(['COLLECTION:col-1', 'CRATE:cr-1']);
    expect(groupsOf('b')).toEqual(['CRATE:cr-1', 'CRATE:cr-2']);
    expect(groupsOf('s')).toEqual([]);
  });

  test('embutido com a MESMA data do catálogo instalado também importa os grupos', () => {
    installRichCatalog();
    const file = writeSnap('same.json', [snapRow('a', 'Alpha', { collections: [{ id: 'col-1', name: 'C' }] })], new Date('2026-12-10T00:00:00.000Z'));
    const result = svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    expect(result.imported).toBe(0);
    expect(result.collectionsImported).toBe(1);
  });

  test('tabela já preenchida: nada muda, nem grupos novos do embutido nem os existentes', () => {
    installRichCatalog();
    CatalogItemCollection.insertMissing([{ catalogId: 'b', kind: 'CRATE', groupId: 'mine', groupName: 'Mine' }]);
    const file = writeSnap('full.json', [snapRow('a', 'A', { collections: [{ id: 'col-1', name: 'C' }] })], OLD);
    const r = svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    expect(r.collectionsImported).toBe(0);
    expect(CatalogItemCollection.count()).toBe(1);
    expect(groupsOf('a')).toEqual([]);
  });

  test('idempotente: chamar três vezes grava uma vez só', () => {
    installRichCatalog();
    const file = writeSnap('idem.json', [snapRow('a', 'A', { collections: [{ id: 'col-1', name: 'C' }], crates: [{ id: 'cr', name: 'X' }] })], OLD);
    const counts = [1, 2, 3].map(() => svc.syncBundledCatalog({ now: NOW, snapshotPath: file }).collectionsImported);
    expect(counts).toEqual([2, 0, 0]);
    expect(CatalogItemCollection.count()).toBe(2);
  });

  test('embutido mais novo SEM grupos (formato 2) não apaga os grupos já gravados', () => {
    installRichCatalog();
    CatalogItemCollection.insertMissing([{ catalogId: 'a', kind: 'COLLECTION', groupId: 'keep', groupName: 'Keep' }]);
    const snap = JSON.parse(svc.serializeSnapshot([snapRow('a', 'Alpha Novo')], { now: new Date('2026-12-21T00:00:00.000Z') }));
    snap.formatVersion = 2;
    snap.columns = snap.columns.slice(0, 12);
    snap.rows = snap.rows.map((r) => r.slice(0, 12));
    const file = path.join(tmpRoot, 'newer-v2.json');
    fs.writeFileSync(file, JSON.stringify(snap));
    const r = svc.syncBundledCatalog({ now: NOW, snapshotPath: file });
    expect(r.error).toBeNull();
    expect(r.imported).toBe(1);
    expect(groupsOf('a')).toEqual(['COLLECTION:keep']);
  });

  test('embutido corrompido/ausente: não lança, devolve o erro e o banco não muda', () => {
    installRichCatalog();
    const before = dumpAll(getDb());
    const bad = path.join(tmpRoot, 'bad.json');
    fs.writeFileSync(bad, '{ não é json');
    expect(svc.syncBundledCatalog({ now: NOW, snapshotPath: bad }).error).toBeTruthy();
    expect(svc.syncBundledCatalog({ now: NOW, snapshotPath: path.join(tmpRoot, 'nao-existe.json') }).error).toBeTruthy();
    expect(dumpAll(getDb())).toEqual(before);
  });

  test('embutido formato 3 com grupo malformado: erro devolvido, nada gravado (catálogo mais novo e vazio de grupos)', () => {
    installRichCatalog();
    const snap = JSON.parse(svc.serializeSnapshot([snapRow('a', 'A', { collections: [{ id: 'c', name: 'C' }] })], { now: OLD }));
    snap.rows[0][12] = [['c']];
    const file = path.join(tmpRoot, 'malformed.json');
    fs.writeFileSync(file, JSON.stringify(snap));
    const before = dumpAll(getDb());
    expect(svc.syncBundledCatalog({ now: NOW, snapshotPath: file }).error).toBeTruthy();
    expect(dumpAll(getDb())).toEqual(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('refreshCatalog: variações do download', () => {
  const g = (id, name) => ({ id, name, image: 'x' });
  function fetchWith(mutate) {
    return async (url) => {
      const rel = url.slice(CATALOG_BASE_URL.length);
      const [lang, file] = rel.split('/');
      if (!fs.existsSync(path.join(API_FIX, lang))) return { ok: false, status: 404, text: async () => '[]' };
      let body = fs.readFileSync(path.join(API_FIX, lang, file), 'utf8');
      if (lang === 'en' && file === 'skins.json') {
        const skins = JSON.parse(body);
        mutate(skins);
        body = JSON.stringify(skins);
      }
      return { ok: true, status: 200, text: async () => body };
    };
  }
  const byId = (skins, id) => skins.find((s) => s.id === id);
  const full = (skins) => {
    byId(skins, 'skin-ak-redline').collections = [g('col-a', 'A')];
    byId(skins, 'skin-ak-redline').crates = [g('cr-1', 'Case 1')];
    byId(skins, 'skin-deagle-ddpat').collections = [g('col-b', 'B')];
    byId(skins, 'skin-karambit-doppler-p2').crates = [g('cr-2', 'Case 2')];
  };

  test('download sem coleções em banco vazio: collectionsMissing true e hasCollections false', async () => {
    const r = await svc.refreshCatalog({ fetchFn: fetchWith(() => {}), now: NOW });
    expect(r.collectionsMissing).toBe(true);
    expect(r.hasCollections).toBe(false);
    expect(CatalogItemCollection.count()).toBe(0);
  });

  test('download com arrays vazios e tipos errados em todas as skins também conta como "sem coleções"', async () => {
    await svc.refreshCatalog({ fetchFn: fetchWith(full), now: NOW });
    const before = CatalogItemCollection.findByCatalogIds(['skin-ak-redline', 'skin-deagle-ddpat', 'skin-karambit-doppler-p2']);
    const r = await svc.refreshCatalog({
      fetchFn: fetchWith((skins) => skins.forEach((s, i) => { s.collections = i % 2 ? [] : 'x'; s.crates = i % 2 ? {} : null; })),
      now: NOW,
    });
    expect(r.collectionsMissing).toBe(true);
    expect(CatalogItemCollection.findByCatalogIds(['skin-ak-redline', 'skin-deagle-ddpat', 'skin-karambit-doppler-p2'])).toEqual(before);
  });

  test('skin que perdeu a coleção no download (outras mantêm): os grupos dela somem, os das outras ficam', async () => {
    await svc.refreshCatalog({ fetchFn: fetchWith(full), now: NOW });
    const r = await svc.refreshCatalog({
      fetchFn: fetchWith((skins) => { full(skins); byId(skins, 'skin-ak-redline').collections = []; delete byId(skins, 'skin-karambit-doppler-p2').crates; }),
      now: NOW,
    });
    expect(r.collectionsMissing).toBe(false);
    expect(groupsOf('skin-ak-redline')).toEqual(['CRATE:cr-1']);
    expect(groupsOf('skin-karambit-doppler-p2')).toEqual([]);
    expect(groupsOf('skin-deagle-ddpat')).toEqual(['COLLECTION:col-b']);
  });

  test('o mesmo id de grupo em COLLECTION e CRATE na mesma skin são dois registros', async () => {
    await svc.refreshCatalog({ fetchFn: fetchWith((skins) => {
      byId(skins, 'skin-ak-redline').collections = [g('same', 'Mesmo')];
      byId(skins, 'skin-ak-redline').crates = [g('same', 'Mesmo')];
    }), now: NOW });
    expect(groupsOf('skin-ak-redline')).toEqual(['COLLECTION:same', 'CRATE:same']);
  });

  test('download só com crates: as coleções gravadas ficam, as caixas são substituídas e collectionsMissing volta true', async () => {
    await svc.refreshCatalog({ fetchFn: fetchWith(full), now: NOW });
    const r = await svc.refreshCatalog({
      fetchFn: fetchWith((skins) => { byId(skins, 'skin-ak-redline').crates = [g('cr-9', 'Case 9')]; }),
      now: NOW,
    });
    expect(r.collectionsMissing).toBe(true);
    expect(r.hasCollections).toBe(true);
    expect(groupsOf('skin-ak-redline')).toEqual(['COLLECTION:col-a', 'CRATE:cr-9']);
    expect(groupsOf('skin-deagle-ddpat')).toEqual(['COLLECTION:col-b']);
    expect(groupsOf('skin-karambit-doppler-p2')).toEqual([]); // o tipo que veio vale para todas as skins do lote
  });

  test('download só com collections: as caixas gravadas ficam, as coleções são substituídas e collectionsMissing volta true', async () => {
    await svc.refreshCatalog({ fetchFn: fetchWith(full), now: NOW });
    const r = await svc.refreshCatalog({
      fetchFn: fetchWith((skins) => { byId(skins, 'skin-ak-redline').collections = [g('col-9', 'Nine')]; }),
      now: NOW,
    });
    expect(r.collectionsMissing).toBe(true);
    expect(groupsOf('skin-ak-redline')).toEqual(['COLLECTION:col-9', 'CRATE:cr-1']);
    expect(groupsOf('skin-deagle-ddpat')).toEqual([]);
    expect(groupsOf('skin-karambit-doppler-p2')).toEqual(['CRATE:cr-2']);
  });

  test('só caixas em banco vazio: hasCollections false (só as coleções contam)', async () => {
    const r = await svc.refreshCatalog({ fetchFn: fetchWith((skins) => { byId(skins, 'skin-ak-redline').crates = [g('cr-1', 'Case 1')]; }), now: NOW });
    expect(r).toMatchObject({ collectionsMissing: true, hasCollections: false });
    expect(CatalogItemCollection.countByKind()).toEqual({ COLLECTION: 0, CRATE: 1 });
  });

  test('download inválido (falha de rede) não toca nos grupos', async () => {
    await svc.refreshCatalog({ fetchFn: fetchWith(full), now: NOW });
    const before = CatalogItemCollection.countByKind();
    await expect(svc.refreshCatalog({ fetchFn: async () => { throw new Error('rede'); }, now: NOW })).rejects.toBeTruthy();
    expect(CatalogItemCollection.countByKind()).toEqual(before);
  });

  test('refresh não mexe nos nomes de outros idiomas das skins com grupo e sem grupo (11.5)', async () => {
    await svc.refreshCatalog({ fetchFn: fetchWith(full), now: NOW });
    getDb().prepare("INSERT INTO catalog_item_names VALUES ('skin-deagle-ddpat', 'ko', '한글 이름')").run();
    await svc.refreshCatalog({ fetchFn: fetchWith(() => {}), now: NOW });
    expect(CatalogItem.findNames(['skin-deagle-ddpat'], 'ko').map((n) => n.name)).toEqual(['한글 이름']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('adaptador: entradas inválidas', () => {
  const raw = (extra) => [{ id: 'skin-1', name: 'AK-47 | Teste', category: { id: 'csgo_inventory_weapon_category_rifles' }, ...extra }];
  const rowOf = (extra) => adapter.mapSkins(raw(extra), {}).rows[0];

  test.each([
    ['collections objeto', { collections: { id: 'a', name: 'b' } }],
    ['collections número', { collections: 5 }],
    ['collections string', { collections: 'abc' }],
    ['collections undefined/null', { collections: undefined, crates: null }],
    ['crates boolean', { crates: true }],
  ])('não-array (%s) vira lista vazia, sem lançar', (_n, extra) => {
    expect(rowOf(extra)).toMatchObject({ collections: [], crates: [] });
  });

  test('ids: número, vazio, null, símbolos, acento, 100 (ok) e 101 (descartado)', () => {
    const list = [
      { id: 1, name: 'num' }, { id: '', name: 'vazio' }, { id: null, name: 'nulo' }, { id: 'a/b', name: 'barra' }, { id: 'ç', name: 'acento' },
      { id: 'x'.repeat(100), name: 'cem' }, { id: 'y'.repeat(101), name: 'cento e um' }, { id: 'ok_1-2', name: 'bom' },
    ];
    expect(rowOf({ collections: list }).collections.map((c) => c.name)).toEqual(['cem', 'bom']);
  });

  test('nomes: vazio, só espaços, número, objeto e ausente são descartados; espaços das pontas são aparados', () => {
    const list = [
      { id: 'a', name: '' }, { id: 'b', name: ' \t ' }, { id: 'c', name: 7 }, { id: 'd', name: { x: 1 } }, { id: 'e' }, { id: 'f', name: '  Nome  ' },
    ];
    expect(rowOf({ crates: list }).crates).toEqual([{ id: 'f', name: 'Nome' }]);
  });

  test('repetidos: fica o primeiro; entradas primitivas (string, número, array) são ignoradas', () => {
    const list = ['texto', 3, [], { id: 'r', name: 'Um' }, { id: 'r', name: 'Dois' }];
    expect(rowOf({ collections: list }).collections).toEqual([{ id: 'r', name: 'Um' }]);
  });

  test('mapGroups direto: undefined e null devolvem []', () => {
    expect(adapter.mapGroups(undefined)).toEqual([]);
    expect(adapter.mapGroups(null)).toEqual([]);
  });

  test('um grupo inválido não descarta a skin', () => {
    const { rows, skipped } = adapter.mapSkins(raw({ collections: [{ id: '!', name: 'x' }] }), {});
    expect(rows).toHaveLength(1);
    expect(skipped).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('snapshot formato 3: estrutura inválida', () => {
  const row = (id, extra = {}) => ({
    id, source: 'SKINS', category: 'SKIN', name: `Nome ${id}`, names: {}, imageUrl: null, minFloat: null, maxFloat: null,
    hasStattrak: 0, hasSouvenir: 0, phase: null, rarity: 'Restricted', ...extra,
  });
  const base = () => JSON.parse(svc.serializeSnapshot([row('a', { collections: [{ id: 'c', name: 'C' }] })], { now: OLD }));
  const bad = (snap) => expect(() => svc.parseSnapshot(snap)).toThrow(expect.objectContaining({ status: 502, code: 'CATALOG_INVALID_FORMAT' }));

  test('colunas a mais no cabeçalho e na linha', () => {
    const snap = base();
    snap.columns.push('extra');
    snap.rows = snap.rows.map((r) => [...r, null]);
    bad(snap);
  });

  test('cabeçalho do formato 3 mas linhas com 12 colunas, e linhas de 14 sob cabeçalho de 12', () => {
    const a = base();
    a.rows = a.rows.map((r) => r.slice(0, 12));
    bad(a);
    const b = base();
    b.columns = b.columns.slice(0, 12);
    bad(b);
  });

  test('formato 2 com linhas de 14 colunas, e formato 2 com cabeçalho de 14', () => {
    const a = base();
    a.formatVersion = 2;
    a.columns = a.columns.slice(0, 12);
    bad(a); // linhas ainda com 14
    const b = base();
    b.formatVersion = 2;
    b.rows = b.rows.map((r) => r.slice(0, 12));
    bad(b); // cabeçalho com 14
  });

  test('colunas fora de ordem ou com nome trocado', () => {
    const a = base();
    [a.columns[12], a.columns[13]] = [a.columns[13], a.columns[12]];
    bad(a);
    const b = base();
    b.columns[13] = 'caixas';
    bad(b);
  });

  test.each([
    ['formatVersion 4', (s) => { s.formatVersion = 4; }],
    ['formatVersion 0', (s) => { s.formatVersion = 0; }],
    ['formatVersion __proto__', (s) => { s.formatVersion = '__proto__'; }],
    ['formatVersion constructor', (s) => { s.formatVersion = 'constructor'; }],
    ['grupos como objeto', (s) => { s.rows[0][12] = { c: 'C' }; }],
    ['grupos como string', (s) => { s.rows[0][13] = 'x'; }],
    ['grupos como número', (s) => { s.rows[0][12] = 0; }],
    ['grupos undefined não existe em JSON: lista vazia dentro de lista', (s) => { s.rows[0][12] = [[]]; }],
    ['par com 3 itens', (s) => { s.rows[0][12] = [['a', 'b', 'c']]; }],
    ['par com id número', (s) => { s.rows[0][13] = [[1, 'n']]; }],
    ['par com id null', (s) => { s.rows[0][13] = [[null, 'n']]; }],
    ['par com id vazio', (s) => { s.rows[0][13] = [['', 'n']]; }],
    ['par com nome null', (s) => { s.rows[0][13] = [['a', null]]; }],
    ['par com string solta', (s) => { s.rows[0][13] = ['ab']; }],
    ['par com objeto', (s) => { s.rows[0][13] = [{ id: 'a', name: 'b' }]; }],
    ['id com caractere inválido', (s) => { s.rows[0][12] = [['a.b', 'N']]; }],
    ['id duplicado em crates', (s) => { s.rows[0][13] = [['d', 'N'], ['d', 'M']]; }],
  ])('recusa: %s', (_n, mutate) => {
    const snap = base();
    mutate(snap);
    bad(snap);
  });

  // Antes da correção, `"3"` (texto) passava pelo hasOwnProperty; agora exige Number.isInteger.
  test('formatVersion como texto ("3") deveria ser recusado', () => {
    const snap = base();
    snap.formatVersion = '3';
    bad(snap);
  });

  test('id com exatamente 100 caracteres é aceito; mesmo id em coleção e caixa na mesma linha é aceito', () => {
    const snap = base();
    snap.rows[0][12] = [['x'.repeat(100), 'N']];
    snap.rows[0][13] = [['x'.repeat(100), 'N']];
    const parsed = svc.parseSnapshot(snap);
    expect(parsed.rows[0].collections).toHaveLength(1);
    expect(parsed.rows[0].crates).toHaveLength(1);
  });

  test('snapshot recusado em importSnapshot não corrompe o catálogo instalado', () => {
    CatalogItem.upsertMany([{ id: 'a', source: 'SKINS', category: 'SKIN', name: 'A', names: {}, nameKey: 'a', searchText: 'a' }], { now: NOW });
    CatalogItemCollection.insertMissing([{ catalogId: 'a', kind: 'COLLECTION', groupId: 'g', groupName: 'G' }]);
    const before = dumpAll(getDb());
    const snap = base();
    snap.rows[0][13] = [['a b', 'N']];
    expect(() => svc.importSnapshot(snap, { now: NOW })).toThrow();
    expect(dumpAll(getDb())).toEqual(before);
  });

  test('formato 1 (namePtBr, 12 colunas) continua aceito e gera grupos vazios', () => {
    const snap = base();
    snap.formatVersion = 1;
    snap.columns = snap.columns.slice(0, 12).map((c) => (c === 'names' ? 'namePtBr' : c));
    snap.rows = snap.rows.map((r) => { const x = r.slice(0, 12); x[4] = null; return x; });
    expect(svc.parseSnapshot(snap).rows[0]).toMatchObject({ collections: [], crates: [] });
  });

  test('ida e volta: serializar o que o parse devolveu reproduz o mesmo texto (embutido real)', () => {
    const text = fs.readFileSync(CATALOG_SNAPSHOT_PATH, 'utf8');
    const parsed = svc.parseSnapshot(text);
    const again = svc.serializeSnapshot(parsed.rows, { now: new Date(parsed.generatedAt) });
    expect(svc.parseSnapshot(again).rows).toEqual(parsed.rows);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('catálogo embutido real (data/seed/catalog.json)', () => {
  let skins;
  beforeAll(() => {
    skins = svc.parseSnapshot(fs.readFileSync(CATALOG_SNAPSHOT_PATH, 'utf8')).rows.filter((r) => r.source === 'SKINS');
  });
  const find = (name) => skins.filter((r) => r.name === name);

  test('AK-47 | Redline está na Phoenix Collection e na caixa Phoenix', () => {
    const [r] = find('AK-47 | Redline');
    expect(r.collections.map((c) => c.name)).toEqual(['The Phoenix Collection']);
    expect(r.crates.map((c) => c.name)).toContain('Operation Phoenix Weapon Case');
  });

  test('facas e luvas de caixa conhecida mapeiam para a caixa, e não têm coleção', () => {
    const karambit = find('★ Karambit | Doppler');
    expect(karambit.length).toBeGreaterThan(0);
    for (const k of karambit) {
      expect(k.crates.map((c) => c.name)).toEqual(expect.arrayContaining(['Chroma Case', 'Chroma 2 Case', 'Chroma 3 Case']));
      expect(k.collections).toEqual([]);
    }
    expect(find('★ Butterfly Knife | Fade')[0].crates.map((c) => c.name)).toEqual(['Operation Breakout Weapon Case']);
    expect(find("★ Sport Gloves | Pandora's Box")[0].crates.map((c) => c.name)).toEqual(expect.arrayContaining(['Glove Case']));
  });

  test('toda luva tem caixa; praticamente toda skin de arma tem coleção (só contrabando fica de fora)', () => {
    expect(skins.filter((r) => r.category === 'LUVA' && r.crates.length === 0)).toEqual([]);
    const noCollection = skins.filter((r) => r.category === 'SKIN' && r.collections.length === 0).map((r) => r.name);
    expect(noCollection.length).toBeLessThanOrEqual(5);
    expect(noCollection).toContain('M4A4 | Howl');
  });

  test('ids de grupo e nomes bem formados em todo o embutido; mesmo id sempre com o mesmo nome', () => {
    const names = new Map();
    for (const r of skins) {
      for (const [kind, list] of [['C', r.collections], ['K', r.crates]]) {
        for (const gr of list) {
          expect(gr.id).toMatch(/^[A-Za-z0-9_-]{1,100}$/);
          expect(gr.name.trim()).toBe(gr.name);
          expect(gr.name.length).toBeGreaterThan(0);
          const key = `${kind}:${gr.id}`;
          if (names.has(key)) expect(names.get(key)).toBe(gr.name);
          names.set(key, gr.name);
        }
      }
    }
    expect(names.size).toBeGreaterThan(50);
  });

  test('importado num banco novo, todos os grupos entram e as FKs fecham', () => {
    freshDb();
    const r = svc.syncBundledCatalog({ now: NOW });
    expect(r.error).toBeNull();
    const all = svc.parseSnapshot(fs.readFileSync(CATALOG_SNAPSHOT_PATH, 'utf8')).rows; // skins e, desde a D434, stickers e patches
    const expected = all.reduce((n, row) => n + row.collections.length + row.crates.length, 0);
    expect(CatalogItemCollection.count()).toBe(expected);
    expect(getDb().pragma('foreign_key_check')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('API: GET /api/catalog/status e POST /api/catalog/refresh', () => {
  const post = (app) => request(app).post('/api/catalog/refresh').set('Content-Type', 'application/json').send({});
  const fetchFn = (withGroups) => async (url) => {
    const rel = url.slice(CATALOG_BASE_URL.length);
    const [lang, file] = rel.split('/');
    if (!fs.existsSync(path.join(API_FIX, lang))) return { ok: false, status: 404, text: async () => '[]' };
    let body = fs.readFileSync(path.join(API_FIX, lang, file), 'utf8');
    if (withGroups && lang === 'en' && file === 'skins.json') {
      const skins = JSON.parse(body);
      skins.find((s) => s.id === 'skin-ak-redline').collections = [{ id: 'col-a', name: 'A' }];
      skins.find((s) => s.id === 'skin-ak-redline').crates = [{ id: 'cr-a', name: 'A Case' }];
      body = JSON.stringify(skins);
    }
    return { ok: true, status: 200, text: async () => body };
  };

  test('status: false antes, true depois do refresh com coleções; refresh sem coleções devolve collectionsMissing', async () => {
    const app = makeApp(NOW, { fetchFn: fetchFn(false) });
    let res = await request(app).get('/api/catalog/status');
    expect(res.status).toBe(200);
    expect(res.body.data.hasCollections).toBe(false);

    res = await post(app);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ collectionsMissing: true, hasCollections: false });

    const app2 = makeApp(NOW, { fetchFn: fetchFn(true) });
    res = await post(app2);
    expect(res.body.data).toMatchObject({ collectionsMissing: false, hasCollections: true });
    res = await request(app2).get('/api/catalog/status');
    expect(res.body.data.hasCollections).toBe(true);
    expect(res.body.data).toEqual(expect.objectContaining({ catalogUpdatedAt: NOW.toISOString(), total: expect.any(Number), countsBySource: expect.any(Object) }));

    // refresh seguinte sem coleções mantém as gravadas
    res = await post(makeApp(NOW, { fetchFn: fetchFn(false) }));
    expect(res.body.data).toMatchObject({ collectionsMissing: true, hasCollections: true });
  });

  test('status reflete o preenchimento pelo embutido (sem refresh)', async () => {
    const app = makeApp(NOW);
    expect((await request(app).get('/api/catalog/status')).body.data.hasCollections).toBe(false);
    svc.syncBundledCatalog({ now: NOW });
    expect((await request(app).get('/api/catalog/status')).body.data.hasCollections).toBe(true);
  });
});
