'use strict';

// D444 (v2.4.1): broches (collectibles.json, `type: 'Pin'`) no catálogo, nas cápsulas, na importação e nos itens antigos em OUTRO.
// Só banco em memória e arquivos temporários; sem rede.
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { closeDb } = require('../../src/config/database');
const CatalogItem = require('../../src/models/CatalogItem');
const adapter = require('../../src/services/catalog/csgoApiAdapter');
const svc = require('../../src/services/catalogService');
const { mapTradeItem } = require('../../src/services/imports/externalItemMapper');
const { getContents } = require('../../src/services/operations/openingService');
const { freshDb } = require('../helpers/fixtures');
const { makeCatalogApp, createItemViaApi, storeId } = require('../helpers/apiFixtures');

const NOW = new Date('2026-12-25T12:00:00.000Z');
const raw = () => ({
  COLLECTIBLES: [
    { id: 'collectible-1', name: 'Howl Pin', type: 'Pin', rarity: { name: 'Extraordinary' }, image: 'https://img.test/howl.png' },
    { id: 'collectible-2', name: 'Guardian Pin', type: 'Pin', rarity: { name: 'High Grade' } },
    { id: 'collectible-3', name: 'Genuine Howl Pin', type: 'Pin', genuine: true, market_hash_name: null, rarity: { name: 'Extraordinary' } },
    { id: 'collectible-6', name: 'Souvenir Token', type: 'Souvenir Token' },
    { id: 'collectible-4', name: '2015 Service Medal', type: 'Service Medal' },
    { id: 'collectible-5', name: 'Sem tipo Pin', type: null },
    null,
  ],
  CRATES: [{ id: 'cap-pins', name: 'Collectible Pins Capsule', type: 'Pins', contains: [{ id: 'collectible-1' }, { id: 'collectible-2' }] }],
});
const rows = () => adapter.mapCatalog({ en: raw(), translations: { 'zh-CN': { COLLECTIBLES: [{ id: 'collectible-1', name: '咆哮胸章' }] } } }).rows;

let tmp;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-pins-')); });
beforeEach(() => { freshDb(); });
afterAll(() => { closeDb(); fs.rmSync(tmp, { recursive: true, force: true }); });

const snapshotFile = (list, generatedAt) => {
  const file = path.join(tmp, 'snapshot.json');
  fs.writeFileSync(file, svc.serializeSnapshot(list, { now: new Date(generatedAt) }));
  return file;
};

test('adaptador: só os broches entram; os demais colecionáveis não contam como ignorados', () => {
  const mapped = adapter.mapCatalog({ en: raw() });
  const pins = mapped.rows.filter((r) => r.source === 'COLLECTIBLES');
  expect(pins.map((r) => [r.name, r.category])).toEqual([['Howl Pin', 'BROCHE'], ['Guardian Pin', 'BROCHE'], ['Genuine Howl Pin', 'BROCHE']]);
  expect(mapped.skipped).toBe(0);
  expect(rows().find((r) => r.id === 'collectible-1').names).toEqual({ 'zh-CN': '咆哮胸章' });
});

test('cápsula de broches lista o conteúdo por raridade', () => {
  svc.importSnapshot(svc.serializeSnapshot(rows(), { now: NOW }), { now: NOW });
  const contents = getContents('cap-pins');
  expect(contents).toMatchObject({ kind: 'CAPSULE', available: true, unavailableReason: null });
  expect(contents.groups.map((g) => [g.rarity, g.items.map((i) => i.name)])).toEqual([['Extraordinary', ['Howl Pin']], ['High Grade', ['Guardian Pin']]]);
});

test('catálogo instalado mais novo que o embutido e sem broches: só eles entram, com as cápsulas, sem mudar a data; repetir não faz nada', () => {
  const crates = rows().filter((r) => r.source === 'CRATES');
  svc.importSnapshot(svc.serializeSnapshot(crates, { now: new Date('2026-12-30T00:00:00.000Z') }), { now: NOW });
  expect(getContents('cap-pins').available).toBe(false);
  const snapshotPath = snapshotFile(rows(), '2026-12-25T00:00:00.000Z');
  expect(svc.syncBundledCatalog({ now: NOW, snapshotPath })).toMatchObject({ imported: 3, error: null });
  expect(svc.getCatalogStatus()).toMatchObject({ catalogUpdatedAt: '2026-12-30T00:00:00.000Z', countsBySource: { COLLECTIBLES: 3, CRATES: 1 } });
  expect(getContents('cap-pins').available).toBe(true);
  expect(svc.syncBundledCatalog({ now: NOW, snapshotPath })).toMatchObject({ imported: 0, collectionsImported: 0, error: null });
});

test('importação do CSFloat: broche casa com o catálogo; o Genuine não se confunde com o normal', () => {
  CatalogItem.upsertMany(rows(), { now: NOW });
  const map = (marketHashName) => mapTradeItem({ marketHashName, isStattrak: false, isSouvenir: false }, { findByNameKeyAnyCategory: CatalogItem.findByNameKeyAnyCategory });
  expect(map('Howl Pin')).toMatchObject({ ok: true, category: 'BROCHE', name: 'Howl Pin', catalogEntry: { id: 'collectible-1' }, variant: null, floatValue: null });
  expect(map('Genuine Howl Pin')).toMatchObject({ ok: true, catalogEntry: { id: 'collectible-3' } });
});

test('item antigo em OUTRO vira BROCHE por nome exato, sem mexer em custo nem datas; cadastro e filtro pela API', async () => {
  const app = makeCatalogApp();
  const body = { category: 'OUTRO', acquisitionType: 'COMPRA', purchaseStoreId: storeId('CSFloat'), purchasePriceCents: 900, acquiredAt: '2026-10-05T12:00:00.000Z' };
  const legacy = await createItemViaApi(app, { ...body, name: 'howl pin' });
  const other = await createItemViaApi(app, { ...body, name: 'Meu Pin' });
  CatalogItem.upsertMany(rows(), { now: NOW });
  expect(svc.linkLegacyItems({ now: NOW })).toBe(1);
  expect(svc.linkLegacyItems({ now: NOW })).toBe(0);
  const get = async (id) => (await request(app).get(`/api/items/${id}`)).body.data;
  expect(await get(legacy.id)).toMatchObject({ category: 'BROCHE', name: 'Howl Pin', catalogId: 'collectible-1', purchasePriceCents: 900, acquiredAt: legacy.acquiredAt });
  expect(await get(other.id)).toMatchObject({ category: 'OUTRO', name: 'Meu Pin', catalogId: null });

  const created = await createItemViaApi(app, { catalogId: 'collectible-2', acquisitionType: 'GANHEI' });
  expect(created).toMatchObject({ category: 'BROCHE', name: 'Guardian Pin', variant: null });
  const list = await request(app).get('/api/items?category=BROCHE');
  expect(list.status).toBe(200);
  expect(JSON.stringify(list.body.data)).toContain('Guardian Pin');
  const found = await request(app).get('/api/catalog/search?q=pin&category=BROCHE');
  expect(found.status).toBe(200);
});
