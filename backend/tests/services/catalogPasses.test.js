'use strict';

// D446 (v2.4.1): passes de operação e de torneio (collectibles.json) no catálogo, na importação e nos itens antigos. Só banco em memória e
// arquivos temporários; sem rede.
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { closeDb } = require('../../src/config/database');
const CatalogItem = require('../../src/models/CatalogItem');
const adapter = require('../../src/services/catalog/csgoApiAdapter');
const svc = require('../../src/services/catalogService');
const { mapTradeItem } = require('../../src/services/imports/externalItemMapper');
const { freshDb } = require('../helpers/fixtures');
const { makeCatalogApp, createItemViaApi, storeId } = require('../helpers/apiFixtures');

const NOW = new Date('2026-12-25T12:00:00.000Z');
const TOKENS = 'Paris 2023 Viewer Pass + 3 Souvenir Tokens';
const rows = () => adapter.mapCatalog({ en: { COLLECTIBLES: [
  { id: 'collectible-1', name: 'Howl Pin', type: 'Pin' },
  { id: 'collectible-2', name: 'Operation Bravo Pass', type: 'Operation Pass' },
  { id: 'collectible-3', name: 'Paris 2023 Viewer Pass', type: 'Tournament Pass' },
  { id: 'collectible-4', name: TOKENS, type: 'Tournament Pass' },
  { id: 'collectible-5', name: 'Bronze Bravo Coin', type: 'Operation Coin' },
] } }).rows;

let tmp;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-passes-')); });
beforeEach(() => { freshDb(); });
afterAll(() => { closeDb(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('adaptador: passes viram PASSE_BATALHA; moedas ficam de fora', () => {
  expect(rows().map((r) => [r.id, r.category])).toEqual([
    ['collectible-1', 'BROCHE'], ['collectible-2', 'PASSE_BATALHA'], ['collectible-3', 'PASSE_BATALHA'], ['collectible-4', 'PASSE_BATALHA'],
  ]);
});

test('importação do CSFloat: o passe casa com o catálogo, com e sem as fichas', () => {
  CatalogItem.upsertMany(rows(), { now: NOW });
  for (const [marketHashName, id] of [['Paris 2023 Viewer Pass', 'collectible-3'], [TOKENS, 'collectible-4']]) {
    expect(mapTradeItem({ marketHashName, isStattrak: false, isSouvenir: false }, { findByNameKeyAnyCategory: CatalogItem.findByNameKeyAnyCategory }))
      .toMatchObject({ ok: true, category: 'PASSE_BATALHA', name: marketHashName, catalogEntry: { id }, variant: null });
  }
});

test('catálogo instalado mais novo que o embutido, já com broches: só os passes entram, uma vez', () => {
  svc.importSnapshot(svc.serializeSnapshot(rows().filter((r) => r.category === 'BROCHE'), { now: new Date('2026-12-30T00:00:00.000Z') }), { now: NOW });
  const snapshotPath = path.join(tmp, 'snapshot.json');
  fs.writeFileSync(snapshotPath, svc.serializeSnapshot(rows(), { now: NOW }));
  expect(svc.syncBundledCatalog({ now: NOW, snapshotPath })).toMatchObject({ imported: 3, error: null });
  expect(svc.syncBundledCatalog({ now: NOW, snapshotPath })).toMatchObject({ imported: 0, error: null });
});

test('passe antigo de nome livre (em Passe de batalha ou em Outro) é vinculado pelo nome exato, sem mexer no custo; nome diferente fica', async () => {
  const app = makeCatalogApp();
  const make = (category, name) => createItemViaApi(app, {
    category, name, acquisitionType: 'COMPRA', purchaseStoreId: storeId('CSFloat'), purchasePriceCents: 700, acquiredAt: '2026-10-05T12:00:00.000Z',
  });
  const own = await make('PASSE_BATALHA', 'operation bravo pass');
  const other = await make('OUTRO', 'Paris 2023 Viewer Pass');
  const custom = await make('PASSE_BATALHA', 'Passe do amigo');
  CatalogItem.upsertMany(rows(), { now: NOW });
  expect(svc.linkLegacyItems({ now: NOW })).toBe(2);
  expect(svc.linkLegacyItems({ now: NOW })).toBe(0);
  const get = async (id) => (await request(app).get(`/api/items/${id}`)).body.data;
  expect(await get(own.id)).toMatchObject({ category: 'PASSE_BATALHA', catalogId: 'collectible-2', name: 'Operation Bravo Pass', purchasePriceCents: 700, acquiredAt: own.acquiredAt });
  expect(await get(other.id)).toMatchObject({ category: 'PASSE_BATALHA', catalogId: 'collectible-3', purchasePriceCents: 700 });
  expect(await get(custom.id)).toMatchObject({ category: 'PASSE_BATALHA', catalogId: null, name: 'Passe do amigo' });
});
