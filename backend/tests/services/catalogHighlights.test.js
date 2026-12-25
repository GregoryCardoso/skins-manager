'use strict';

// D445 (v2.4.1): chaveiros de destaque (highlights.json) no catálogo como PINGENTE, na importação, como componente e nos itens antigos.
// Só banco em memória e arquivos temporários; sem rede.
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { closeDb } = require('../../src/config/database');
const CatalogItem = require('../../src/models/CatalogItem');
const adapter = require('../../src/services/catalog/csgoApiAdapter');
const svc = require('../../src/services/catalogService');
const { mapTradeItem, mapComponents } = require('../../src/services/imports/externalItemMapper');
const { buildPriceTarget } = require('../../src/services/valuation/marketHashName');
const { freshDb } = require('../helpers/fixtures');
const { makeCatalogApp, createItemViaApi } = require('../helpers/apiFixtures');

const NOW = new Date('2026-12-25T12:00:00.000Z');
const NAME = 'Souvenir Charm | Austin 2025 Highlight | chopper Double Kill';
const raw = () => ({
  KEYCHAINS: [{ id: 'keychain-1', name: "Charm | Lil' Ava" }],
  HIGHLIGHTS: [{ id: 'highlight-1', name: NAME, image: 'https://img.test/h.png' }, { id: 'highlight-2', name: 'Souvenir Charm | Austin 2025 Highlight | 1v2 Denied' }],
});
const rows = () => adapter.mapCatalog({ en: raw() }).rows;
const lookup = { findByNameKeyAnyCategory: CatalogItem.findByNameKeyAnyCategory };

let tmp;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-highlights-')); });
beforeEach(() => { freshDb(); });
afterAll(() => { closeDb(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('adaptador: entram como chaveiros; não contam no mínimo de chaveiros do download', () => {
  expect(rows().map((r) => [r.id, r.source, r.category])).toEqual([
    ['keychain-1', 'KEYCHAINS', 'PINGENTE'], ['highlight-1', 'KEYCHAINS', 'PINGENTE'], ['highlight-2', 'KEYCHAINS', 'PINGENTE'],
  ]);
  const validate = (min) => () => svc.validateDownloadedCatalog({ rows: rows(), skipped: 0 }, { minRows: { KEYCHAINS: min }, requireSkinShape: false });
  expect(validate(1)).not.toThrow();
  expect(validate(2)).toThrow(/KEYCHAINS tem 1/);
});

test('importação: chaveiro solto casa pelo nome inteiro, com e sem a marca de Souvenir; pendurado vira componente CHARM', () => {
  CatalogItem.upsertMany(rows(), { now: NOW });
  for (const isSouvenir of [true, false]) {
    expect(mapTradeItem({ marketHashName: NAME, isStattrak: false, isSouvenir }, lookup)).toMatchObject({ ok: true, category: 'PINGENTE', name: NAME, variant: null });
  }
  expect(mapComponents([{ from: 'KEYCHAIN', name: NAME, slot: 0 }], { category: 'SKIN', ...lookup })).toEqual({
    components: [{ kind: 'CHARM', catalogId: 'highlight-1', slot: 0 }], warnings: [],
  });
  expect(buildPriceTarget({ category: 'PINGENTE', name: NAME })).toMatchObject({ marketHashName: NAME });
});

test('catálogo instalado mais novo que o embutido: só os de destaque entram, uma vez', () => {
  svc.importSnapshot(svc.serializeSnapshot(rows().filter((r) => r.id === 'keychain-1'), { now: new Date('2026-12-30T00:00:00.000Z') }), { now: NOW });
  const snapshotPath = path.join(tmp, 'snapshot.json');
  fs.writeFileSync(snapshotPath, svc.serializeSnapshot(rows(), { now: NOW }));
  expect(svc.syncBundledCatalog({ now: NOW, snapshotPath })).toMatchObject({ imported: 2, error: null });
  expect(svc.getCatalogStatus()).toMatchObject({ catalogUpdatedAt: '2026-12-30T00:00:00.000Z', countsBySource: { KEYCHAINS: 3 } });
  expect(svc.syncBundledCatalog({ now: NOW, snapshotPath })).toMatchObject({ imported: 0, error: null });
});

test('item antigo em OUTRO vira PINGENTE; a busca de chaveiros encontra', async () => {
  const app = makeCatalogApp();
  const legacy = await createItemViaApi(app, { category: 'OUTRO', name: NAME, acquisitionType: 'GANHEI' });
  CatalogItem.upsertMany(rows(), { now: NOW });
  expect(svc.linkLegacyItems({ now: NOW })).toBe(1);
  expect((await request(app).get(`/api/items/${legacy.id}`)).body.data).toMatchObject({ category: 'PINGENTE', catalogId: 'highlight-1', name: NAME });
  expect(svc.searchCatalog({ q: 'austin chopper', category: 'PINGENTE' }).items.map((i) => i.id)).toEqual(['highlight-1']);
});
