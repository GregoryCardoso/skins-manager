'use strict';

// Etapa 17.1: POST /api/crafts/evaluate e /prices/fetch (D436 a D439). Banco em memória, relógio fixo, fetchFn e sleepFn falsos.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { getDb, closeDb } = require('../../src/config/database');
const Item = require('../../src/models/Item');
const MarketPrice = require('../../src/models/MarketPrice');
const { TU, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { NOW, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');
const { importCatalogFixture } = require('../helpers/catalog');
const { KEY } = require('../helpers/csfloatFixtures');
const { routedListings } = require('../helpers/listingFixtures');
const { createApp } = require('../../src/app');
const priceRateMemory = require('../../src/services/valuation/priceRateMemory');
const valuationLock = require('../../src/services/valuation/valuationLock');
const importLock = require('../../src/services/imports/importLock');

jest.setTimeout(30000);

const SOURCE = 'CSFLOAT_LISTINGS';
let app;
let currentFetch;
let sleepFn;

beforeEach(() => {
  freshDb();
  importCatalogFixture();
  seedTradeUpCatalog();
  priceRateMemory.resetForTests();
  currentFetch = routedListings({});
  sleepFn = jest.fn(async () => {});
  app = createApp({ now: () => new Date(NOW), fetchFn: (...args) => currentFetch(...args), sleepFn });
});
afterAll(() => closeDb());

const post = (url, body) => request(app).post(url).set('Content-Type', 'application/json').send(body);
const evaluate = async (craft) => {
  const res = await post('/api/crafts/evaluate', { craft });
  expect(res.status).toBe(200);
  return res.body.data;
};
const fetchPrices = (craft) => post('/api/crafts/prices/fetch', { craft });
const saveKey = () => request(app).put('/api/integrations/csfloat/api-key').set('Content-Type', 'application/json').send({ apiKey: KEY }).expect(200);
const fromCatalog = (catalogId = TU.A_MS1, extra = {}) => ({ source: 'CATALOG', catalogId, floatValue: 0.3, price: { cents: 100, currency: 'USD' }, ...extra });
const tenCatalog = (extra = {}) => ({ inputs: Array.from({ length: 10 }, () => fromCatalog()), ...extra });
const make = (catalogId = TU.A_MS1, extra = {}) =>
  createItemViaApi(app, purchaseBody({ catalogId, floatValue: 0.3, variant: 'NORMAL', purchasePriceCents: 100, ...extra }));
const cache = (name, cents, at = NOW) =>
  MarketPrice.upsertResult({ source: SOURCE, priceKey: `${name}|`, marketHashName: name, status: 'OK', basePriceCents: cents }, new Date(at));
const count = (table) => getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

describe('avaliar', () => {
  test('dez iguais do catálogo: chances, preços em cache, conta completa', async () => {
    cache('AAA | Restricted One (Factory New)', 3000);
    cache('AAA | Restricted Two (Battle-Scarred)', 100);
    cache('AAA | Restricted Three (Well-Worn)', 200);
    const data = await evaluate(tenCatalog());
    expect(data).toMatchObject({ status: 'COMPLETE', contractKind: 'STANDARD', requiredCount: 10, errors: [], missing: [], possibleFrom: null });
    expect(data.inputs.map((i) => i.inputKey)).toEqual(Array.from({ length: 10 }, (_, n) => `i${n}`));
    expect(data.saleStore).toMatchObject({ source: 'CSFLOAT' });
    expect(data.outcomes).toHaveLength(3);
    const nets = data.outcomes.map((o) => o.netUsdCents);
    const expected = Math.round(nets.reduce((t, n) => t + n / 3, 0));
    expect(data.totals).toMatchObject({
      costUsdCents: 1000, expectedNetUsdCents: expected, expectedProfitUsdCents: expected - 1000, sellInputsUsdCents: 1000,
      advantageUsdCents: expected - 1000, coveredProbability: 1, comparisonComplete: true,
    });
    expect(data.missingPriceCount).toBe(0);
  });

  test('parcial, incompleto e bloqueado; preço digitado vence e vale só no exterior dele', async () => {
    const partial = await evaluate({ inputs: [fromCatalog()] });
    expect(partial).toMatchObject({ status: 'PARTIAL', totals: { costUsdCents: 100, expectedNetUsdCents: null }, missingPriceCount: 0 });
    const incomplete = await evaluate(tenCatalog({
      outcomePrices: [
        { catalogId: TU.A_R1, exterior: 'FN', stattrak: false, price: { cents: 5000, currency: 'USD' } },
        { catalogId: TU.A_R2, exterior: 'MW', stattrak: false, price: { cents: 5000, currency: 'USD' } },
      ],
    }));
    expect(incomplete.status).toBe('INCOMPLETE');
    expect(incomplete.outcomes.find((o) => o.catalogIds[0] === TU.A_R1).price).toMatchObject({ cents: 5000, origin: 'MANUAL' });
    expect(incomplete.outcomes.find((o) => o.catalogIds[0] === TU.A_R2)).toMatchObject({ price: null, netUsdCents: null, missingReason: 'NOT_FETCHED' });
    expect(incomplete.missingPriceCount).toBe(2);
    const blocked = await evaluate({ inputs: [fromCatalog(), fromCatalog('nao-existe'), { source: 'STOCK', itemId: null, name: 'Antiga' }] });
    expect(blocked).toMatchObject({ status: 'BLOCKED', outcomes: [], contractKind: null, totals: { costUsdCents: null }, missing: [] });
    expect(blocked.errors).toEqual([
      { reason: 'INPUT_UNAVAILABLE', inputKey: 'i1', unavailable: 'NOT_IN_CATALOG' },
      { reason: 'INPUT_UNAVAILABLE', inputKey: 'i2', unavailable: 'DELETED' },
    ]);
  });

  test('estoque: trade lock vira possibleFrom, repetida e vendida', async () => {
    const locked = await make(TU.A_MS1, { tradeUnlockAt: '2026-11-25T00:00:00.000Z' });
    const other = await make();
    const data = await evaluate({ inputs: [{ source: 'STOCK', itemId: locked.id }, { source: 'STOCK', itemId: other.id }, fromCatalog()] });
    expect(data).toMatchObject({ status: 'PARTIAL', possibleFrom: '2026-11-25T00:00:00.000Z', errors: [] });
    expect(data.inputs[0].cost).toMatchObject({ usdCents: 100, origin: 'EFFECTIVE' });
    const repeated = await evaluate({ inputs: [{ source: 'STOCK', itemId: other.id }, { source: 'STOCK', itemId: other.id }] });
    expect(repeated.errors).toEqual([{ reason: 'DUPLICATE_INPUT', inputKey: 'i1' }]);
    getDb().prepare("UPDATE items SET status = 'CONSUMIDO', consumed_at = ? WHERE id = ?").run(NOW.toISOString(), other.id);
    expect((await evaluate({ inputs: [{ source: 'STOCK', itemId: other.id }] })).inputs[0].unavailable).toBe('CONSUMED');
  });

  test('variante, float, loja e forma', async () => {
    const bad = (input) => post('/api/crafts/evaluate', { craft: { inputs: [input] } });
    for (const input of [fromCatalog(TU.A_R3, { variant: 'STATTRAK', floatValue: 0.1 }), fromCatalog(TU.A_MS1, { floatValue: 0.51 })]) {
      expect((await evaluate({ inputs: [input] })).errors).toContainEqual({ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'NOT_VALID_IN_CATALOG' });
    }
    expectError(await bad(fromCatalog(TU.A_MS1, { floatValue: undefined })), 422, 'FLOAT_REQUIRED', { field: 'inputs[0].floatValue' });
    expectError(await bad(fromCatalog(TU.A_MS1, { extra: 1 })), 400, 'UNKNOWN_FIELD', { field: 'inputs[0].extra' });
    expectError(await post('/api/crafts/evaluate', { craft: { inputs: Array.from({ length: 11 }, () => fromCatalog()) } }), 400, 'INVALID_FIELD');
    expectError(await post('/api/crafts/evaluate', { craft: { saleStoreId: 9999, inputs: [fromCatalog()] } }), 400, 'STORE_NOT_FOUND', { field: 'saleStoreId' });
    expectError(await post('/api/crafts/prices/fetch', {}), 400, 'INVALID_FIELD');
  });

  test('avaliar e buscar preços não alteram itens, operações nem saldos', async () => {
    await saveKey();
    const item = await make();
    const before = [Item.findByIds([item.id]).get(item.id), count('item_operations'), count('store_balances')];
    await evaluate({ inputs: [{ source: 'STOCK', itemId: item.id }] });
    await fetchPrices({ inputs: [{ source: 'STOCK', itemId: item.id }] }).expect(200);
    expect([Item.findByIds([item.id]).get(item.id), count('item_operations'), count('store_balances')]).toEqual(before);
  });
});

describe('buscar preços', () => {
  const craft = () => ({ inputs: Array.from({ length: 10 }, () => fromCatalog(TU.A_MS1, { price: undefined })) });

  test('pré-condições e fila vazia', async () => {
    expectError(await fetchPrices(craft()), 409, 'CSFLOAT_API_KEY_REQUIRED');
    await saveKey();
    const releaseImport = importLock.acquire();
    expectError(await fetchPrices(craft()), 409, 'IMPORT_IN_PROGRESS');
    releaseImport();
    const release = valuationLock.acquire();
    expectError(await fetchPrices(craft()), 409, 'VALUATION_IN_PROGRESS');
    release();
    const empty = await fetchPrices({ inputs: [fromCatalog()] });
    expect(empty.body.data).toMatchObject({ requested: 0, fetched: 0, remaining: 0, stoppedBy: null });
    expect(currentFetch).not.toHaveBeenCalled();
  });

  test('entradas antes dos resultados, NOT_FOUND não é repetido e nada da rodada de abertura é tocado', async () => {
    await saveKey();
    const res = await fetchPrices(craft());
    expect(res.body.data).toEqual({ requested: 4, fetched: 4, updated: 0, notFound: 4, remaining: 0, stoppedBy: null, retryAt: null });
    expect(currentFetch.calls[0].query.market_hash_name).toBe('AAA | Mil-Spec One (Field-Tested)'); // nível 1: a skin do catálogo
    expect((await fetchPrices(craft())).body.data.requested).toBe(0);
    expect(getDb().prepare('SELECT price_refresh_started_at AS s, price_refresh_last_at AS l FROM settings').get()).toEqual({ s: null, l: null });
    expect(valuationLock.isValuationInProgress()).toBe(false);
  });

  const many = () => ({ inputs: Array.from({ length: 10 }, (_, n) => fromCatalog(TU.A_MS1, { floatValue: 0.3, price: undefined, variant: n ? 'NORMAL' : 'STATTRAK' })) });

  test('reserva de 20 para o bloco e o limite lembrado dispensa a rede', async () => {
    await saveKey();
    currentFetch = routedListings({}, { remaining: 20 });
    const first = (await fetchPrices(many())).body.data;
    expect(first).toMatchObject({ requested: 2, fetched: 1, remaining: 1, stoppedBy: 'IMPORT_RATE_LIMITED' });
    currentFetch = routedListings({});
    const second = (await fetchPrices(many())).body.data;
    expect(second).toMatchObject({ requested: 1, fetched: 0, stoppedBy: 'IMPORT_RATE_LIMITED', retryAt: first.retryAt });
    expect(currentFetch).not.toHaveBeenCalled();
  });

  test('trocar ou apagar a chave do CSFloat esquece o limite lembrado', async () => {
    for (const change of [saveKey, async () => {
      await request(app).delete('/api/integrations/csfloat/api-key').set('Content-Type', 'application/json').expect(200);
      await saveKey();
    }]) {
      await saveKey();
      priceRateMemory.recordLimit({ remaining: 0, resetAt: new Date(Date.parse(NOW) + 3600000).toISOString() });
      await change();
      expect(priceRateMemory.get()).toMatchObject({ remaining: null, resetAt: null });
    }
  });

  test('sem headers de limite, uma chave por bloco; 1 s antes da primeira chamada do bloco seguinte', async () => {
    await saveKey();
    currentFetch = routedListings({}, { remaining: null });
    expect((await fetchPrices(many())).body.data).toMatchObject({ fetched: 1, remaining: 1, stoppedBy: 'VALUATION_FALLBACK_LIMIT' });
    expect(sleepFn).not.toHaveBeenCalled();
    expect((await fetchPrices(many())).body.data).toMatchObject({ requested: 1, fetched: 1, stoppedBy: null });
    expect(sleepFn.mock.calls[0][0]).toBeGreaterThan(0);
    expect(sleepFn.mock.calls[0][0]).toBeLessThanOrEqual(1000);
  });

  test('erro da fonte sem chave gravada sobe (502); com alguma, 200 com o código', async () => {
    await saveKey();
    currentFetch = routedListings({}, { failAfter: 0 });
    expectError(await fetchPrices(many()), 502, 'IMPORT_SOURCE_UNAVAILABLE');
    expect(valuationLock.isValuationInProgress()).toBe(false);
    currentFetch = routedListings({}, { failAfter: 1 });
    const res = await fetchPrices(many());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ fetched: 1, remaining: 1, stoppedBy: 'IMPORT_SOURCE_UNAVAILABLE' });
    expect(JSON.stringify(res.body)).not.toContain(KEY);
  });
});

describe('datas do resumo só com o estoque', () => {
  const summary = async () => (await request(app).get('/api/market-values/summary')).body.data;

  test('preço buscado só para craft não muda lastRefreshAt nem oldestPricedAt', async () => {
    cache('AAA | Restricted One (Factory New)', 10);
    expect(await summary()).toMatchObject({ lastRefreshAt: null, oldestPricedAt: null });
    await make();
    cache('AAA | Mil-Spec One (Field-Tested)', 20, '2026-11-10T00:00:00.000Z');
    expect(await summary()).toMatchObject({ lastRefreshAt: '2026-11-10T00:00:00.000Z', oldestPricedAt: '2026-11-10T00:00:00.000Z' });
    expect(storeId('CSFloat')).toBeTruthy();
  });
});
