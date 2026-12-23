'use strict';

// Etapa 17.4: regras puras da busca, GET /api/crafts/suggestions e `suggestions` em prices/fetch (D440). Banco em memória, sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { getDb, closeDb } = require('../../src/config/database');
const MarketPrice = require('../../src/models/MarketPrice');
const { TU, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { NOW, purchaseBody, createItemViaApi, expectError } = require('../helpers/apiFixtures');
const { importCatalogFixture } = require('../helpers/catalog');
const { KEY } = require('../helpers/csfloatFixtures');
const { routedListings } = require('../helpers/listingFixtures');
const { createApp } = require('../../src/app');
const priceRateMemory = require('../../src/services/valuation/priceRateMemory');
const suggestionRules = require('../../src/services/crafts/craftSuggestionRules');

jest.setTimeout(30000);

const SOURCE = 'CSFLOAT_LISTINGS';
let app;
let currentFetch;

beforeEach(() => {
  freshDb();
  importCatalogFixture();
  seedTradeUpCatalog();
  priceRateMemory.resetForTests();
  currentFetch = routedListings({});
  app = createApp({ now: () => new Date(NOW), fetchFn: (...args) => currentFetch(...args), sleepFn: async () => {} });
});
afterAll(() => closeDb());

const send = (method, url, body) => request(app)[method](url).set('Content-Type', 'application/json').send(body);
const suggest = async (query = '') => {
  const res = await request(app).get(`/api/crafts/suggestions${query}`);
  expect([res.status, res.body.error]).toEqual([200, undefined]);
  return res.body.data;
};
const make = (catalogId = TU.A_MS1, extra = {}) =>
  createItemViaApi(app, purchaseBody({ catalogId, floatValue: 0.3, variant: 'NORMAL', purchasePriceCents: 100, ...extra }));
const many = async (n, catalogId, extra) => {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(await make(catalogId, extra));
  return out;
};
const cache = (name, cents) => MarketPrice.upsertResult(
  { source: SOURCE, priceKey: `${name}|`, marketHashName: name, status: cents === null ? 'NOT_FOUND' : 'OK', basePriceCents: cents }, new Date(NOW));
// Entradas A_MS1 (float 0,3 de 0,5 -> média 0,6): R1 (0..0,08) FN, R2 (0..1) BS, R3 (0..0,7) WW.
const cacheAll = (results = 5000, inputs = 100) => {
  cache('AAA | Mil-Spec One (Field-Tested)', inputs);
  cache('AAA | Restricted One (Factory New)', results);
  cache('AAA | Restricted Two (Battle-Scarred)', results);
  cache('AAA | Restricted Three (Well-Worn)', results);
};

describe('API', () => {
  test('9 unidades: nada a sugerir, aparece em "quase lá"; 10: sugestão igual à do evaluate', async () => {
    cacheAll();
    const items = await many(9);
    const nine = await suggest();
    expect(nine).toMatchObject({ suggestions: [], pendingPrices: [], blockedReason: null, missingPriceCount: 0, truncated: false });
    expect(nine.nearMisses).toEqual([
      { contractKind: 'STANDARD', rarity: 'Mil-Spec Grade', stattrak: false, have: 9, missing: 1, itemIds: items.map((i) => i.id) },
    ]);
    items.push(await make());
    const ten = await suggest();
    expect(ten.nearMisses).toEqual([]);
    expect(ten.suggestions).toHaveLength(1);
    const [s] = ten.suggestions;
    expect(s).toMatchObject({ contractKind: 'STANDARD', resultRarity: 'Restricted', itemIds: items.map((i) => i.id), outcomeCount: 3 });
    expect(s.inputs[0]).toMatchObject({ itemId: items[0].id, name: 'AAA | Mil-Spec One', floatValue: 0.3, exterior: 'FT', hanging: null });
    const evaluated = (await send('post', '/api/crafts/evaluate', { craft: { inputs: s.itemIds.map((itemId) => ({ source: 'STOCK', itemId })) } })).body.data;
    expect(s.totals).toEqual(evaluated.totals);
    expect(s.totals.advantageUsdCents).toBeGreaterThan(0);
    expect(await suggest()).toEqual(ten);
  });

  test('"quase lá" vale de 1 a 3 faltando', async () => {
    await many(6);
    expect((await suggest()).nearMisses).toEqual([]);
    await many(1);
    expect((await suggest()).nearMisses).toMatchObject([{ have: 7, missing: 3 }]);
  });

  test('vantagem zero ou negativa fica de fora', async () => {
    cacheAll(100, 100);
    await many(10);
    expect(await suggest()).toMatchObject({ suggestions: [], pendingPrices: [], unpriceableCount: 0 });
  });

  test('excluídas: trade lock, holding (entra se pedido), sem float e outros', async () => {
    cacheAll();
    await many(9);
    const holding = await make();
    getDb().prepare('UPDATE items SET off_sale_at = ? WHERE id = ?').run(NOW.toISOString(), holding.id);
    await make(TU.A_MS1, { tradeUnlockAt: '2026-11-25T00:00:00.000Z' });
    const noFloat = await make();
    getDb().prepare('UPDATE items SET float_value = NULL WHERE id = ?').run(noFloat.id);
    await make(TU.CONTRABAND);
    const without = await suggest();
    expect(without.excluded).toEqual({ locked: 1, holding: 1, noFloat: 1, other: 1 });
    expect(without.suggestions).toEqual([]);
    const withHolding = await suggest('?includeHolding=true');
    expect(withHolding.excluded).toEqual({ locked: 1, holding: 0, noFloat: 1, other: 1 });
    expect(withHolding.suggestions[0].itemIds).toContain(holding.id);
  });

  test('preço faltando: pendente sem lucro, fila do botão e busca por bloco; NOT_FOUND sai', async () => {
    await many(10);
    const pending = await suggest();
    expect(pending).toMatchObject({ suggestions: [], missingPriceCount: 4, unpriceableCount: 0 });
    expect(pending.pendingPrices).toHaveLength(1);
    expect(pending.pendingPrices[0]).toMatchObject({
      missingPriceKeys: 4,
      totals: { costUsdCents: 1000, expectedNetUsdCents: null, expectedProfitUsdCents: null, profitChance: null, advantageUsdCents: null },
    });
    expectError(await send('post', '/api/crafts/prices/fetch', { suggestions: { includeHolding: false } }), 409, 'CSFLOAT_API_KEY_REQUIRED');
    await send('put', '/api/integrations/csfloat/api-key', { apiKey: KEY }).expect(200);
    currentFetch = routedListings({});
    const res = await send('post', '/api/crafts/prices/fetch', { suggestions: { includeHolding: false } });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ requested: 4 });
    expect(res.body.data.fetched).toBeGreaterThan(0);

    getDb().prepare('DELETE FROM market_prices').run();
    cacheAll();
    getDb().prepare("DELETE FROM market_prices WHERE price_key = 'AAA | Restricted One (Factory New)|'").run();
    cache('AAA | Restricted One (Factory New)', null);
    expect(await suggest()).toMatchObject({ suggestions: [], pendingPrices: [], unpriceableCount: 1, missingPriceCount: 0 });
  });

  test('Ocultas: 5 entradas, depois das demais raridades', async () => {
    await many(5, TU.A_CV);
    const data = await suggest();
    expect(data.pendingPrices).toMatchObject([{ contractKind: 'COVERT_GOLD', rarity: 'Covert' }]);
    expect(data.pendingPrices[0].itemIds).toHaveLength(5);
  });

  test('bloqueios: sem taxa, sem cotação e catálogo sem coleções', async () => {
    await many(10);
    getDb().prepare("UPDATE stores SET sale_fee_type = NULL, sale_fee_rate = NULL").run();
    expect(await suggest()).toMatchObject({ blockedReason: 'FEES_NOT_CONFIGURED', suggestions: [], pendingPrices: [], nearMisses: [] });
    getDb().prepare("UPDATE stores SET sale_fee_type = 'DEDUCTED', sale_fee_rate = 0.02, currency = 'EUR' WHERE name = 'CSFloat'").run();
    expect((await suggest()).blockedReason).toBe('FX_NOT_CONFIGURED');
    getDb().prepare("UPDATE stores SET currency = 'USD' WHERE name = 'CSFloat'").run();
    getDb().prepare('DELETE FROM catalog_item_collections').run();
    expect((await suggest()).blockedReason).toBe('CATALOG_WITHOUT_COLLECTIONS');
  });

  test('validação e invariantes', async () => {
    expectError(await request(app).get('/api/crafts/suggestions?includeHolding=1'), 400, 'INVALID_QUERY');
    expectError(await request(app).get('/api/crafts/suggestions?other=1'), 400, 'INVALID_QUERY');
    const fetch = (body) => send('post', '/api/crafts/prices/fetch', body);
    expectError(await fetch({ craft: { inputs: [] }, suggestions: { includeHolding: true } }), 400, 'INVALID_FIELD');
    expectError(await fetch({ suggestions: {} }), 400, 'REQUIRED_FIELD');
    expectError(await fetch({ suggestions: { includeHolding: 'x' } }), 400, 'INVALID_FIELD');
    expectError(await fetch({ suggestions: { includeHolding: true, x: 1 } }), 400, 'UNKNOWN_FIELD');
    cacheAll();
    await many(10);
    const snapshot = () => ['items', 'item_operations', 'store_balances', 'market_prices', 'craft_plans'].map((t) => getDb().prepare(`SELECT * FROM ${t}`).all());
    const before = snapshot();
    await suggest();
    expect(snapshot()).toEqual(before);
  });
});

describe('preços velhos (D443)', () => {
  const HOURS = (n) => new Date(Date.parse(NOW) - n * 3600000);
  const cacheAt = (name, cents, when) => MarketPrice.upsertResult(
    { source: SOURCE, priceKey: `${name}|`, marketHashName: name, status: cents === null ? 'NOT_FOUND' : 'OK', basePriceCents: cents }, when);

  test('com mais de 24 h numa sugestão exibida: conta feita, data do mais antigo e buscável; com menos, não', async () => {
    cacheAll();
    cacheAt('AAA | Mil-Spec One (Field-Tested)', 100, HOURS(23));
    await many(10);
    const fresh = await suggest();
    expect(fresh).toMatchObject({ missingPriceCount: 0, suggestions: [{ stalePriceAt: null }] });
    cacheAt('AAA | Restricted One (Factory New)', 5000, HOURS(30));
    cacheAt('AAA | Restricted Two (Battle-Scarred)', 5000, HOURS(48));
    cacheAt('AAA | Mil-Spec One (Field-Tested)', 100, HOURS(25));
    const stale = await suggest();
    expect(stale.pendingPrices).toEqual([]);
    expect(stale.suggestions[0].totals).toEqual(fresh.suggestions[0].totals);
    expect(stale.suggestions[0].stalePriceAt).toBe(HOURS(48).toISOString());
    expect(stale.missingPriceCount).toBe(3);
  });

  test('NOT_FOUND tentado há mais de 24 h volta a ser pendente e buscável; o recente continua sem preço', async () => {
    cacheAll();
    cacheAt('AAA | Restricted One (Factory New)', null, HOURS(2));
    getDb().prepare("DELETE FROM market_prices WHERE price_key = 'AAA | Restricted One (Factory New)|'").run();
    cacheAt('AAA | Restricted One (Factory New)', null, HOURS(2));
    await many(10);
    expect(await suggest()).toMatchObject({ suggestions: [], pendingPrices: [], unpriceableCount: 1, missingPriceCount: 0 });
    getDb().prepare("UPDATE market_prices SET fetched_at = ? WHERE price_key = 'AAA | Restricted One (Factory New)|'").run(HOURS(25).toISOString());
    const again = await suggest();
    expect(again).toMatchObject({ suggestions: [], unpriceableCount: 0, missingPriceCount: 1, pendingPrices: [{ missingPriceKeys: 1 }] });
  });
});

describe('regras puras', () => {
  const unit = (id, collectionKey, value, extra = {}) => ({ id, rarity: 'Restricted', stattrak: false, collectionKey, value, normalizedFloat: id / 100, ...extra });
  const priced = (advantage) => (units) => ({ kind: 'PRICED', totals: { advantageUsdCents: advantage(units), profitChance: 0.5, costUsdCents: 1 }, missingKeys: [] });

  test('ordem dos grupos: raridade mais alta primeiro, Ocultas por último', () => {
    const groups = suggestionRules.groupUnits([
      unit(1, 'a', 1, { rarity: 'Covert' }), unit(2, 'a', 1, { rarity: 'Consumer Grade' }), unit(3, 'a', 1, { rarity: 'Classified', stattrak: true }),
      unit(4, 'a', 1, { rarity: 'Classified' }),
    ]);
    expect(groups.map((g) => [g.rarity, g.stattrak])).toEqual([['Classified', false], ['Classified', true], ['Consumer Grade', false], ['Covert', false]]);
  });

  test('pares de coleções e refino acham a mistura; mesma entrada, mesma saída', () => {
    const units = [...Array.from({ length: 12 }, (_, i) => unit(i + 1, 'a', 100 + i)), ...Array.from({ length: 4 }, (_, i) => unit(i + 13, 'b', 50 + i))];
    // Só a coleção b rende: o melhor tem as 4 dela e as 6 mais baratas de a.
    const run = () => suggestionRules.search(suggestionRules.groupUnits(units),
      priced((list) => list.filter((u) => u.collectionKey === 'b').length * 10000 - list.reduce((t, u) => t + u.value, 0)));
    const found = run();
    expect(found.suggestions[0].ids).toEqual([1, 2, 3, 4, 5, 6, 13, 14, 15, 16]);
    expect(new Set(found.suggestions.map((c) => c.mix)).size).toBe(found.suggestions.length);
    expect(run().suggestions.map((c) => c.ids)).toEqual(found.suggestions.map((c) => c.ids));
    // 8008 combinações para 3 000 simulações: nem tudo foi testado. Com 12 unidades (66), tudo.
    expect(found.truncated).toBe(true);
    const all = suggestionRules.search(suggestionRules.groupUnits(units.slice(4)), priced(() => 1));
    expect([all.truncated, all.simulations]).toEqual([false, 66]);
  });

  test('grupo grande demais para testar tudo marca truncated e respeita o teto', () => {
    const units = Array.from({ length: 300 }, (_, i) => unit(i + 1, `c${i % 15}`, i));
    const found = suggestionRules.search(suggestionRules.groupUnits(units), priced((list) => list.reduce((t, u) => t + u.id, 0)));
    expect(found.truncated).toBe(true);
    expect(found.simulations).toBeLessThanOrEqual(3000);
    expect(found.suggestions.length).toBeLessThanOrEqual(10);
  });

  test('uma sugestão por grupo e conjunto de coleções: 3+7 e 4+6 viram uma só', () => {
    const units = Array.from({ length: 14 }, (_, i) => unit(i + 1, i < 7 ? 'a' : 'b', i));
    const found = suggestionRules.search(suggestionRules.groupUnits(units), priced((list) => 1000 - list.reduce((t, u) => t + u.id, 0)));
    // Só a, só b não fecham 10: sobra o conjunto {a, b}.
    expect(found.suggestions).toHaveLength(1);
    expect(found.suggestions[0].ids).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('fila de preços: a chave que serve a mais candidatos vem primeiro', () => {
    const units = Array.from({ length: 11 }, (_, i) => unit(i + 1, i < 10 ? 'a' : 'b', i));
    const key = (priceKey) => ({ priceKey, marketHashName: priceKey, paintIndex: null });
    const found = suggestionRules.search(suggestionRules.groupUnits(units), (list) => ({
      kind: 'PENDING', totals: { costUsdCents: list.length },
      missingKeys: list.some((u) => u.collectionKey === 'b') ? [key('a'), key('z')] : [key('z')],
    }));
    expect(found.queue.map((t) => t.priceKey)).toEqual(['z', 'a']);
    expect(found.pending[0].missingKeys).toHaveLength(1);
  });
});
