'use strict';

// QA da Etapa 17.1 contra a decisão escrita (D436 a D439, D442; 2.2.4 e 2.13): números calculados à mão, lojas e moedas, preços,
// busca em blocos, invariantes e segurança. Banco em memória, relógio fixo, fetchFn e sleepFn falsos (nenhuma rede real).
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { getDb, closeDb } = require('../../src/config/database');
const MarketPrice = require('../../src/models/MarketPrice');
const FxRate = require('../../src/models/FxRate');
const { TU, CRATE_B, COL_B, addSkin, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { CAT, NOW, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');
const { importCatalogFixture } = require('../helpers/catalog');
const { KEY, fakeResponse } = require('../helpers/csfloatFixtures');
const { routedListings } = require('../helpers/listingFixtures');
const { createApp } = require('../../src/app');
const priceRateMemory = require('../../src/services/valuation/priceRateMemory');
const valuationLock = require('../../src/services/valuation/valuationLock');
const backupService = require('../../src/services/backupService');
const importLock = require('../../src/services/imports/importLock');
const craftPriceService = require('../../src/services/crafts/craftPriceService');

jest.setTimeout(60000);

const SOURCE = 'CSFLOAT_LISTINGS';
let app;
let clock;
let currentFetch;
let sleepFn;

beforeEach(() => {
  freshDb();
  importCatalogFixture();
  seedTradeUpCatalog();
  priceRateMemory.resetForTests();
  clock = NOW;
  currentFetch = routedListings({});
  sleepFn = jest.fn(async () => {});
  app = createApp({ now: () => new Date(clock), fetchFn: (...args) => currentFetch(...args), sleepFn });
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => closeDb());

// --- Helpers ------------------------------------------------------------------------------------

const post = (url, body) => request(app).post(url).set('Content-Type', 'application/json').send(body);
const get = (url) => request(app).get(url);
const evaluate = async (craft) => {
  const res = await post('/api/crafts/evaluate', { craft });
  expect(res.status).toBe(200);
  return res.body.data;
};
const fetchPrices = (craft) => post('/api/crafts/prices/fetch', { craft });
const block = async (craft) => {
  const res = await fetchPrices(craft);
  expect(res.status).toBe(200);
  return res.body.data;
};
const saveKey = () => request(app).put('/api/integrations/csfloat/api-key').set('Content-Type', 'application/json').send({ apiKey: KEY }).expect(200);
const usd = (cents) => ({ cents, currency: 'USD' });
const fromCatalog = (catalogId = TU.A_MS1, extra = {}) => ({ source: 'CATALOG', catalogId, floatValue: 0.3, price: usd(100), ...extra });
const repeat = (n, catalogId, extra) => Array.from({ length: n }, () => fromCatalog(catalogId, extra));
const stockInput = (item, extra = {}) => ({ source: 'STOCK', itemId: item.id, ...extra });
const make = (catalogId = TU.A_MS1, extra = {}) =>
  createItemViaApi(app, purchaseBody({ catalogId, floatValue: 0.3, variant: 'NORMAL', purchasePriceCents: 100, ...extra }));
const outcomePrice = (catalogId, exterior, cents, extra = {}) => ({ catalogId, exterior, stattrak: false, price: usd(cents), ...extra });
const cache = (name, cents, { paintIndex = null, at = NOW, status = 'OK' } = {}) => MarketPrice.upsertResult({
  source: SOURCE, priceKey: `${name}|${paintIndex ?? ''}`, marketHashName: name, paintIndex, status,
  basePriceCents: status === 'OK' ? cents : null,
}, new Date(at));
const byId = (data, catalogId) => data.outcomes.find((o) => o.catalogIds.includes(catalogId));
const setStore = (name, fields) => {
  const keys = Object.keys(fields);
  getDb().prepare(`UPDATE stores SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE name = ?`).run(...keys.map((k) => fields[k]), name);
};
const rate = (currency, value) => FxRate.upsert(currency, { rate: value, source: 'MANUAL', updatedAt: NOW.toISOString() }, { now: NOW });

// 3 da coleção A + 7 da B (float 0,30 na faixa 0 a 0,5 = 0,6 normalizado): A_R1 10 % FN, A_R2 10 % BS, A_R3 10 % WW, B_R1 70 % BS.
const twoCollections = (prices = [3000, 500, 1000, 1050], extra = {}) => ({
  inputs: [...repeat(3, TU.A_MS1), ...repeat(7, TU.B_MS)],
  outcomePrices: [
    outcomePrice(TU.A_R1, 'FN', prices[0]), outcomePrice(TU.A_R2, 'BS', prices[1]),
    outcomePrice(TU.A_R3, 'WW', prices[2]), outcomePrice(TU.B_R1, 'BS', prices[3]),
  ],
  ...extra,
});

// --- Conta à mão --------------------------------------------------------------------------------

describe('conta calculada à mão (duas coleções)', () => {
  test('DEDUCTED 2 % CEIL: valor esperado, lucro, chance, melhor, pior e vantagem', async () => {
    rate('BRL', 5); // sem cotação da moeda de conversão o "≈" fica nulo
    const data = await evaluate(twoCollections());
    expect(data.status).toBe('COMPLETE');
    // líquidos: 3000-60=2940; 500-10=490; 1000-20=980; 1050-21=1029
    expect([TU.A_R1, TU.A_R2, TU.A_R3, TU.B_R1].map((id) => byId(data, id).netUsdCents)).toEqual([2940, 490, 980, 1029]);
    // 0,1 x (2940 + 490 + 980) + 0,7 x 1029 = 441 + 720,3 = 1161,3 -> 1161
    expect(data.totals).toMatchObject({
      costUsdCents: 1000, expectedNetUsdCents: 1161, expectedProfitUsdCents: 161, sellInputsUsdCents: 1000, advantageUsdCents: 161,
      profitChance: 0.8, coveredProbability: 1, comparisonComplete: true, estimated: false, approxCurrency: 'BRL',
    });
    expect(data.totals.best).toEqual({ outcomeKey: `${TU.A_R1}|FN|0`, netUsdCents: 2940, profitUsdCents: 1940 });
    expect(data.totals.worst).toEqual({ outcomeKey: `${TU.A_R2}|BS|0`, netUsdCents: 490, profitUsdCents: -510 });
  });

  test('líquido igual ao custo não é lucro', async () => {
    // 1021 - ceil(20,42)=21 -> 1000 = custo: fica fora da chance (sobra só o A_R1, 10 %)
    const data = await evaluate(twoCollections([3000, 500, 1000, 1021]));
    expect(byId(data, TU.B_R1).netUsdCents).toBe(1000);
    expect(data.totals.profitChance).toBe(0.1);
  });

  test('ADDED 15 % em loja BRL (cotação 5): líquidos, total, "estimado" e "≈"', async () => {
    rate('BRL', 5);
    const data = await evaluate(twoCollections(undefined, { saleStoreId: storeId('Steam') }));
    // USD -> BRL x5; maior r com r + ceil(15 % de r) <= preço; volta para USD com ROUND:
    // 15000 -> 13043 -> 2609; 2500 -> 2173 -> 435; 5000 -> 4347 -> 869; 5250 -> 4565 -> 913
    expect([TU.A_R1, TU.A_R2, TU.A_R3, TU.B_R1].map((id) => byId(data, id).netUsdCents)).toEqual([2609, 435, 869, 913]);
    // 0,1 x (2609 + 435 + 869) + 0,7 x 913 = 391,3 + 639,1 = 1030,4 -> 1030
    expect(data.totals).toMatchObject({
      expectedNetUsdCents: 1030, expectedProfitUsdCents: 30, profitChance: 0.1, advantageUsdCents: 30, estimated: true,
      approx: { cost: 5000, expectedNet: 5150, expectedProfit: 150, sellInputs: 5000, advantage: 150, bestProfit: 8045, worstProfit: -2825 },
    });
    expect(data.saleStore).toMatchObject({ name: 'Steam', currency: 'BRL', source: 'CHOSEN' });
  });

  test('loja em JPY (sem casas): preço e taxa na unidade inteira', async () => {
    rate('JPY', 150);
    setStore('CSMoney', { currency: 'JPY', sale_fee_type: 'DEDUCTED', sale_fee_rate: 0.05 });
    const data = await evaluate({
      saleStoreId: storeId('CSMoney'), inputs: repeat(10, TU.A_MS1), outcomePrices: [outcomePrice(TU.A_R1, 'FN', 999)],
    });
    // 999 x 150 = 149850 -> 149900; taxa ceil(7495) na unidade 100 = 7500; 142400 / 150 = 949,33 -> 949
    expect(byId(data, TU.A_R1).netUsdCents).toBe(949);
  });

  test('loja por resultado vence a do craft; loja sem taxa, sem cotação e preço em moeda sem cotação viram motivo', async () => {
    const craft = twoCollections();
    craft.outcomePrices[0].storeId = storeId('CSMoney'); // sem taxa
    craft.outcomePrices[1].price = { cents: 500, currency: 'EUR' }; // sem cotação
    setStore('Steam', { currency: 'CNY' }); // sem cotação
    craft.outcomePrices[2].storeId = storeId('Steam');
    const data = await evaluate(craft);
    expect(byId(data, TU.A_R1)).toMatchObject({ netUsdCents: null, missingReason: 'FEES_NOT_CONFIGURED' });
    expect(byId(data, TU.A_R2)).toMatchObject({ netUsdCents: null, missingReason: 'FX_NOT_CONFIGURED' });
    expect(byId(data, TU.A_R3)).toMatchObject({ netUsdCents: null, missingReason: 'FX_NOT_CONFIGURED' });
    expect(data.status).toBe('INCOMPLETE');
    expect(data.totals).toMatchObject({
      coveredProbability: 0.7, expectedNetUsdCents: null, expectedProfitUsdCents: null, profitChance: null, best: null, worst: null,
      advantageUsdCents: null, costUsdCents: 1000, sellInputsUsdCents: 1000,
    });
    expect(data.missing.map((m) => m.reason).sort()).toEqual(['FEES_NOT_CONFIGURED', 'FX_NOT_CONFIGURED', 'FX_NOT_CONFIGURED']);
  });

  test('custo digitado sem cotação não vira zero: custo nulo e INCOMPLETE', async () => {
    const craft = twoCollections();
    craft.inputs[0].price = { cents: 500, currency: 'EUR' };
    const data = await evaluate(craft);
    expect(data.status).toBe('INCOMPLETE');
    expect(data.totals.costUsdCents).toBeNull();
    expect(data.inputs[0].cost).toMatchObject({ usdCents: null, missingReason: 'FX_NOT_CONFIGURED' });
    expect(data.missing).toEqual([{ scope: 'INPUT_COST', inputKey: 'i0', reason: 'FX_NOT_CONFIGURED' }]);
  });

  test('custo GANHEI é 0 e compra digitada a 0 vale', async () => {
    const won = await createItemViaApi(app, {
      catalogId: TU.A_MS1, floatValue: 0.3, variant: 'NORMAL', acquisitionType: 'GANHEI', acquiredAt: '2026-11-10T12:00:00.000Z',
    });
    cache('AAA | Mil-Spec One (Field-Tested)', 1000);
    const craft = twoCollections();
    craft.inputs[0] = stockInput(won);
    craft.inputs[1].price = usd(0);
    const data = await evaluate(craft);
    expect(data.inputs[0].cost.usdCents).toBe(0);
    expect(data.inputs[1].cost.usdCents).toBe(0);
    expect(data.totals).toMatchObject({ costUsdCents: 800, sellInputsUsdCents: 980 + 0 + 800, expectedNetUsdCents: 1161, advantageUsdCents: -619 });
  });
});

// --- Loja de venda padrão -----------------------------------------------------------------------

describe('loja de venda padrão (E17-Q7)', () => {
  const craft = (extra = {}) => ({ inputs: [fromCatalog()], ...extra });

  test('integração, principal, nenhuma e escolhida inativa', async () => {
    getDb().prepare("UPDATE integrations SET store_id = ? WHERE source = 'CSFLOAT'").run(storeId('Steam'));
    expect((await evaluate(craft())).saleStore).toMatchObject({ name: 'Steam', source: 'CSFLOAT' });
    setStore('Steam', { sells_here: 0 });
    expect((await evaluate(craft())).saleStore).toMatchObject({ name: 'CSFloat', source: 'PRIMARY' });
    setStore('Steam', { sells_here: 1, is_active: 0 });
    expect((await evaluate(craft())).saleStore).toMatchObject({ name: 'CSFloat', source: 'PRIMARY' });
    setStore('CSFloat', { is_primary: 0, is_active: 0 });
    const none = await evaluate(craft());
    expect(none.saleStore).toBeNull();
    expect(none.warnings).toEqual([]);
    const full = await evaluate({ inputs: repeat(10, TU.A_MS1), outcomePrices: [outcomePrice(TU.A_R1, 'FN', 100)] });
    expect(byId(full, TU.A_R1)).toMatchObject({ netUsdCents: null, missingReason: 'NO_SALE_STORE' });
    const chosen = await evaluate(craft({ saleStoreId: storeId('CSFloat') }));
    expect(chosen.saleStore).toMatchObject({ source: 'CHOSEN' });
    expect(chosen.warnings).toEqual([{ type: 'STORE_NOT_FOR_SALE', storeId: storeId('CSFloat') }]);
  });

  test('loja inexistente em qualquer campo aponta o campo', async () => {
    const bad = async (body, field) => expectError(await post('/api/crafts/evaluate', { craft: body }), 400, 'STORE_NOT_FOUND', { field });
    await bad({ inputs: [fromCatalog(TU.A_MS1, { price: { ...usd(1), storeId: 999 } })] }, 'inputs[0].price.storeId');
    await bad({ inputs: [fromCatalog()], outcomePrices: [outcomePrice(TU.A_R1, 'FN', 1, { storeId: 999 })] }, 'outcomePrices[0].storeId');
  });
});

// --- Status -------------------------------------------------------------------------------------

describe('status e composição', () => {
  test('6 Ocultas -> BLOCKED por COUNT; 11 entradas não passam da forma; zero entradas também não', async () => {
    const data = await evaluate({ inputs: repeat(6, TU.B_CV) });
    expect(data.status).toBe('BLOCKED');
    expect(data.outcomes).toEqual([]);
    expect(data.errors).toEqual([{ reason: 'COUNT', required: 5, given: 6 }]);
    expectError(await post('/api/crafts/evaluate', { craft: { inputs: repeat(11, TU.B_CV) } }), 400, 'INVALID_FIELD');
    expectError(await post('/api/crafts/evaluate', { craft: { inputs: [] } }), 400, 'INVALID_FIELD');
  });

  test('categoria que não é SKIN vira CATEGORY_NOT_ALLOWED em errors, com inputKey', async () => {
    const data = await evaluate({ inputs: [fromCatalog(TU.KNIFE_A1, { floatValue: 0.05 })] });
    expect(data.status).toBe('BLOCKED');
    expect(data.errors).toContainEqual({ reason: 'CATEGORY_NOT_ALLOWED', inputKey: 'i0' });
  });

  test('StatTrak e Souvenir inexistentes; float nos limites da faixa', async () => {
    const send = (input) => post('/api/crafts/evaluate', { craft: { inputs: [input] } });
    const invalid = async (input) => {
      const res = await send(input);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'BLOCKED', inputs: [{ unavailable: 'NOT_VALID_IN_CATALOG' }] });
    };
    await invalid(fromCatalog(TU.A_MS1, { variant: 'SOUVENIR' }));
    await invalid(fromCatalog(TU.A_R3, { variant: 'STATTRAK' }));
    expect((await send(fromCatalog(TU.A_MS1, { floatValue: 0 }))).status).toBe(200);
    expect((await send(fromCatalog(TU.A_MS1, { floatValue: 0.5 }))).status).toBe(200);
    // Fora de 0 a 1 é erro de forma; dentro de 0 a 1 e fora da faixa da skin, entrada indisponível.
    expectError(await send(fromCatalog(TU.A_MS1, { floatValue: -0.0001 })), 400, 'INVALID_FLOAT');
    await invalid(fromCatalog(TU.A_MS1, { floatValue: 0.5001 }));
  });

  test('preço digitado inválido: venda 0, compra negativa e centavos em JPY', async () => {
    const send = (craft) => post('/api/crafts/evaluate', { craft });
    expectError(await send({ inputs: [fromCatalog(TU.A_MS1, { price: usd(-1) })] }), 400, 'INVALID_AMOUNT');
    expectError(await send({ inputs: [{ source: 'STOCK', itemId: 1, price: usd(0) }] }), 400, 'INVALID_AMOUNT');
    expectError(await send({ inputs: [fromCatalog()], outcomePrices: [outcomePrice(TU.A_R1, 'FN', 0)] }), 400, 'INVALID_AMOUNT');
    expectError(await send({ inputs: [fromCatalog(TU.A_MS1, { price: { cents: 150, currency: 'JPY' } })] }), 400, 'AMOUNT_PRECISION_INVALID');
  });
});

// --- Estoque ------------------------------------------------------------------------------------

describe('unidades do estoque', () => {
  test('vendida e excluída bloqueiam; custo nulo nunca vira zero', async () => {
    const item = await make();
    await post(`/api/items/${item.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: '2026-11-18T12:00:00.000Z' }).expect(200);
    const data = await evaluate({ inputs: [stockInput(item), { source: 'STOCK', itemId: 9999 }] });
    expect(data.status).toBe('BLOCKED');
    expect(data.errors).toEqual([
      { reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'SOLD' },
      { reason: 'INPUT_UNAVAILABLE', inputKey: 'i1', unavailable: 'DELETED' },
    ]);
    expect(data.totals.costUsdCents).toBeNull();
  });

  test('duas datas de trade lock: possibleFrom é a maior; a avaliação sai completa e o registro real continua recusando', async () => {
    const items = [
      await make(TU.B_CV, { tradeUnlockAt: '2026-11-22T00:00:00.000Z' }),
      await make(TU.B_CV, { tradeUnlockAt: '2026-11-27T00:00:00.000Z' }),
      await make(TU.B_CV), await make(TU.B_CV), await make(TU.B_CV),
    ];
    const data = await evaluate({ inputs: items.map((i) => stockInput(i)) });
    expect(data.possibleFrom).toBe('2026-11-27T00:00:00.000Z');
    expect(data.errors).toEqual([]);
    expect(data.contractKind).toBe('COVERT_GOLD');
    expect(data.outcomes.length).toBeGreaterThan(0);
    const res = await post('/api/trade-ups', { inputItemIds: items.map((i) => i.id), result: { catalogId: TU.KNIFE_B, floatValue: 0.01 } });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.error.params.reason).toBe('INPUT_TRADE_LOCKED');
  });

  test('mistura de estoque e catálogo; unidade sem float é aceita e o float previsto fica indisponível', async () => {
    const noFloat = await createItemViaApi(app, purchaseBody({ catalogId: TU.A_MS1, variant: 'NORMAL' }));
    const data = await evaluate({ inputs: [stockInput(noFloat), ...repeat(9, TU.A_MS1)] });
    expect(data.errors).toEqual([]);
    expect(data.averageNormalizedFloat).toBeNull();
    expect(data.outcomes.every((o) => o.predictedFloat === null && o.predictedExterior === null)).toBe(true);
    expect(data.warnings).toContainEqual({ type: 'FLOAT_UNAVAILABLE', inputKeys: ['i0'] });
  });

  test('comparação é independente: sem valor de venda da unidade o status continua COMPLETE', async () => {
    const item = await make();
    const craft = twoCollections();
    craft.inputs[0] = stockInput(item);
    const data = await evaluate(craft);
    expect(data.status).toBe('COMPLETE');
    expect(data.totals).toMatchObject({ expectedProfitUsdCents: 161, sellInputsUsdCents: null, advantageUsdCents: null, comparisonComplete: false });
    expect(data.missing).toEqual([{ scope: 'INPUT_SALE', inputKey: 'i0', reason: 'NOT_FETCHED' }]);
    // preço de venda digitado (vence o CSFloat): 200 - 4 = 196; + 9 x 100 do catálogo
    craft.inputs[0] = stockInput(item, { price: usd(200) });
    cache('AAA | Mil-Spec One (Field-Tested)', 9999);
    const typed = await evaluate(craft);
    expect(typed.inputs[0].sale).toMatchObject({ origin: 'MANUAL', priceCents: 200, netUsdCents: 196 });
    expect(typed.totals).toMatchObject({ sellInputsUsdCents: 1096, advantageUsdCents: 65 });
  });

  test('chaveiro pendurado sem preço é falta (HANGING_PRICE_MISSING); com preço entra na venda', async () => {
    const item = await make(TU.A_MS1, { components: [{ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 1 }] });
    cache('AAA | Mil-Spec One (Field-Tested)', 200);
    const craft = { inputs: [stockInput(item)] };
    const without = await evaluate(craft);
    expect(without.inputs[0].sale).toMatchObject({ netUsdCents: null, missingReason: 'HANGING_PRICE_MISSING' });
    expect(without.missing).toEqual([{ scope: 'INPUT_SALE', inputKey: 'i0', reason: 'HANGING_PRICE_MISSING' }]);
    expect(without.hangingLost).toHaveLength(1);
    expect(without.warnings).toContainEqual({ type: 'HANGING_COMPONENT_LOST', inputKeys: ['i0'] });
    const charmName = without.hangingLost[0].name;
    expect(without.missingPriceCount).toBe(1);
    cache(charmName, 300);
    const withCharm = await evaluate(craft);
    expect(withCharm.inputs[0].sale).toMatchObject({ priceCents: 500, netUsdCents: 490, missingReason: null });
    expect(withCharm.missingPriceCount).toBe(0);
  });
});

// --- Preços -------------------------------------------------------------------------------------

describe('preços: exterior, fronteira, faca e Doppler', () => {
  const ten = (floatValue, extra = {}) => ({ inputs: repeat(10, TU.A_MS1, { floatValue }), ...extra });

  test('preço digitado em FT não passa para MW e volta a valer quando a previsão volta', async () => {
    const extra = { outcomePrices: [outcomePrice(TU.A_R2, 'FT', 700)] };
    expect(byId(await evaluate(ten(0.1, extra)), TU.A_R2)).toMatchObject({ predictedExterior: 'FT', price: { cents: 700, origin: 'MANUAL' } });
    expect(byId(await evaluate(ten(0.05, extra)), TU.A_R2)).toMatchObject({ predictedExterior: 'MW', price: null, missingReason: 'NOT_FETCHED' });
    expect(byId(await evaluate(ten(0.1, extra)), TU.A_R2).price.cents).toBe(700);
  });

  test('preço digitado normal não vale para o contrato StatTrak', async () => {
    const data = await evaluate({
      inputs: repeat(10, TU.A_MS1, { variant: 'STATTRAK', floatValue: 0.1 }), outcomePrices: [outcomePrice(TU.A_R2, 'FT', 700)],
    });
    expect(data.stattrak).toBe(true);
    expect(byId(data, TU.A_R2)).toMatchObject({ price: null, outcomeKey: `${TU.A_R2}|FT|1` });
  });

  test('fronteira de exterior: 0,0004 avisa, 0,0005 não', async () => {
    // saída na faixa 0 a 1 = 2 x float da entrada (faixa 0 a 0,5)
    expect(byId(await evaluate(ten(0.0748)), TU.A_R2).nearExteriorBoundary).toBe(true); // 0,1496
    expect(byId(await evaluate(ten(0.07475)), TU.A_R2).nearExteriorBoundary).toBe(false); // 0,1495
  });

  test('preço velho entra na conta e é sinalizado; preço 0 no cache é NOT_FOUND; preço antigo com NOT_FOUND vale', async () => {
    cache('AAA | Restricted Two (Battle-Scarred)', 1000, { at: '2026-11-01T00:00:00.000Z' });
    cache('AAA | Restricted One (Factory New)', 0);
    cache('AAA | Restricted Three (Well-Worn)', 2000, { at: '2026-11-18T00:00:00.000Z' });
    cache('AAA | Restricted Three (Well-Worn)', null, { status: 'NOT_FOUND' });
    const data = await evaluate(ten(0.3));
    expect(byId(data, TU.A_R2)).toMatchObject({ price: { cents: 1000, isStale: true }, netUsdCents: 980 });
    expect(byId(data, TU.A_R1)).toMatchObject({ price: null, netUsdCents: null, missingReason: 'NOT_FOUND' });
    expect(byId(data, TU.A_R3)).toMatchObject({ price: { cents: 2000, isStale: true } });
    expect(data.status).toBe('INCOMPLETE');
  });

  const gold = (extra = {}) => ({ inputs: repeat(5, TU.B_CV, { floatValue: 0.03 }), ...extra });
  const DOPPLER = '★ Karambit | Doppler (Factory New)';
  const phases = () => byId(cachedEvaluation, TU.DOP_P1);
  let cachedEvaluation;
  const doppler = async () => { cachedEvaluation = await evaluate(gold()); return phases(); };

  test('Doppler: nenhuma e parte das fases buscadas -> NOT_FETCHED; todas -> a mais barata', async () => {
    expect(await doppler()).toMatchObject({ price: null, missingReason: 'NOT_FETCHED' });
    cache(DOPPLER, 5000, { paintIndex: 418 });
    expect(await doppler()).toMatchObject({ price: null, missingReason: 'NOT_FETCHED' });
    cache(DOPPLER, 4000, { paintIndex: 419 });
    expect(await doppler()).toMatchObject({ price: { cents: 4000, phase: 'Phase 2' }, netUsdCents: 3920, phasesWithoutPrice: [] });
  });

  test('Doppler: uma fase sem preço fica listada; nenhuma com preço -> NOT_FOUND; digitado vale para o resultado inteiro', async () => {
    cache(DOPPLER, null, { paintIndex: 418, status: 'NOT_FOUND' });
    cache(DOPPLER, 5000, { paintIndex: 419 });
    expect(await doppler()).toMatchObject({ price: { cents: 5000, phase: 'Phase 2' }, phasesWithoutPrice: ['Phase 1'] });
    getDb().prepare('DELETE FROM market_prices').run();
    cache(DOPPLER, null, { paintIndex: 418, status: 'NOT_FOUND' });
    cache(DOPPLER, null, { paintIndex: 419, status: 'NOT_FOUND' });
    expect(await doppler()).toMatchObject({ price: null, missingReason: 'NOT_FOUND' });
    const typed = await evaluate(gold({ outcomePrices: [outcomePrice(TU.DOP_P2, 'FN', 100)] }));
    expect(byId(typed, TU.DOP_P1).price).toMatchObject({ cents: 100, origin: 'MANUAL', phase: null });
  });

  test('faca sem acabamento: sem float previsto, mas com preço pelo nome', async () => {
    addSkin('tu-vanilla', '★ Karambit', { category: 'FACA', rarity: 'Covert', crates: [CRATE_B], minFloat: null, maxFloat: null });
    cache('★ Karambit', 10000);
    const data = await evaluate(gold());
    expect(byId(data, 'tu-vanilla')).toMatchObject({
      predictedFloat: null, predictedExterior: null, price: { cents: 10000 }, netUsdCents: 9800, outcomeKey: 'tu-vanilla||0',
    });
  });
});

// --- Busca de preços ----------------------------------------------------------------------------

describe('busca: pré-condições e fila', () => {
  const craft = () => ({ inputs: repeat(10, TU.A_MS1, { price: undefined }) });
  const calls = () => currentFetch.calls.map((c) => c.query.market_hash_name);

  test('ordem: corpo, chave, importação, backup, outra busca; BACKUP_BUSY antes da rede', async () => {
    const release = valuationLock.acquire();
    const releaseImport = importLock.acquire();
    const busy = jest.spyOn(backupService, 'isExportInProgress').mockReturnValue(true);
    expectError(await fetchPrices({ inputs: [] }), 400, 'INVALID_FIELD');
    expectError(await fetchPrices(craft()), 409, 'CSFLOAT_API_KEY_REQUIRED');
    await saveKey();
    expectError(await fetchPrices(craft()), 409, 'IMPORT_IN_PROGRESS');
    releaseImport();
    expectError(await fetchPrices(craft()), 409, 'BACKUP_BUSY');
    busy.mockReturnValue(false);
    expectError(await fetchPrices(craft()), 409, 'VALUATION_IN_PROGRESS');
    release();
    expect(currentFetch).not.toHaveBeenCalled();
  });

  test('duas buscas juntas: a segunda recebe 409 enquanto a primeira está na rede, e nenhuma chave é consultada duas vezes', async () => {
    await saveKey();
    const real = currentFetch;
    let open;
    let started;
    const gate = new Promise((resolve) => { open = resolve; });
    const inFlight = new Promise((resolve) => { started = resolve; });
    currentFetch = async (...args) => { started(); await gate; return real(...args); };
    const first = fetchPrices(craft()).then((res) => res);
    await inFlight;
    expectError(await fetchPrices(craft()), 409, 'VALUATION_IN_PROGRESS');
    open();
    expect((await first).body.data).toMatchObject({ requested: 4, fetched: 4 });
    currentFetch = real;
    expect(real.calls).toHaveLength(4);
    expect(new Set(calls()).size).toBe(4);
    expect(valuationLock.isValuationInProgress()).toBe(false);
  });

  test('prioridade: skin do catálogo sem preço, depois resultados, depois a arma e o chaveiro do estoque', async () => {
    await saveKey();
    const item = await make(TU.A_MS2, { components: [{ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 1 }] });
    const inputs = [stockInput(item), fromCatalog(TU.B_MS, { price: undefined }), ...repeat(8, TU.A_MS1)];
    const data = await evaluate({ inputs });
    expect(data.missingPriceCount).toBe(7); // 1 catálogo + 4 resultados + arma + chaveiro
    expect(await block({ inputs })).toMatchObject({ requested: 7, fetched: 7, remaining: 0 });
    const order = calls();
    expect(order[0]).toBe('BBB | Mil-Spec (Field-Tested)');
    expect(order.slice(1, 5).every((n) => n.includes('Restricted'))).toBe(true);
    expect(order.slice(5).sort()).toEqual(['AAA | Mil-Spec Two (Field-Tested)', data.hangingLost[0].name].sort());
  });

  test('PARTIAL e BLOCKED não buscam resultados', async () => {
    await saveKey();
    expect(await block({ inputs: [fromCatalog(TU.A_MS1, { price: undefined })] })).toMatchObject({ requested: 1 });
    getDb().prepare('DELETE FROM market_prices').run();
    const blocked = { inputs: [...repeat(10, TU.A_MS1, { price: undefined }).slice(0, 9), { source: 'STOCK', itemId: 9999 }] };
    expect(await block(blocked)).toMatchObject({ requested: 1 });
  });

  test('NOT_FOUND não é tentado de novo em 24 h; depois de 24 h volta para a fila', async () => {
    await saveKey();
    expect((await block(craft())).requested).toBe(4);
    clock = new Date(NOW.getTime() + 23 * 3600000);
    expect((await block(craft())).requested).toBe(0);
    expect((await evaluate(craft())).missingPriceCount).toBe(0);
    clock = new Date(NOW.getTime() + 25 * 3600000);
    expect((await block(craft())).requested).toBe(4);
  });
});

describe('busca: blocos, limite e erros', () => {
  // 10 da coleção B com preço: 25 resultados (B_R1 + 24) sem preço.
  const craft25 = () => {
    for (let i = 2; i <= 25; i += 1) addSkin(`tu-b-r${i}`, `BBB | Restricted ${i}`, { rarity: 'Restricted', collections: [COL_B] });
    return { inputs: repeat(10, TU.B_MS) };
  };
  const rows = () => getDb().prepare('SELECT COUNT(*) AS n FROM market_prices').get().n;

  test('25 chaves em blocos de 10, com 1 s entre chamadas, inclusive entre blocos', async () => {
    await saveKey();
    const craft = craft25();
    expect(await block(craft)).toEqual({ requested: 25, fetched: 10, updated: 0, notFound: 10, remaining: 15, stoppedBy: null, retryAt: null });
    expect(sleepFn).toHaveBeenCalledTimes(9);
    sleepFn.mockClear();
    expect(await block(craft)).toMatchObject({ requested: 15, fetched: 10, remaining: 5 });
    expect(sleepFn).toHaveBeenCalledTimes(10);
    expect(await block(craft)).toMatchObject({ requested: 5, fetched: 5, remaining: 0, stoppedBy: null });
    expect(rows()).toBe(25);
  });

  test('remaining 21 continua e 20 para, com retryAt', async () => {
    await saveKey();
    currentFetch = routedListings({}, { remaining: 21 });
    const result = await block(craft25());
    expect(result).toMatchObject({ fetched: 2, remaining: 23, stoppedBy: 'IMPORT_RATE_LIMITED' });
    expect(result.retryAt).toEqual(expect.any(String));
    expect(currentFetch).toHaveBeenCalledTimes(2);
  });

  test('429 com reinício distante: 200 com retryAt; o clique seguinte não chama a rede', async () => {
    await saveKey();
    const reset = String(Math.floor(Date.now() / 1000) + 3600);
    currentFetch = jest.fn(async () => fakeResponse(429, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }));
    clock = new Date();
    const craft = craft25();
    const first = await block(craft);
    expect(first).toMatchObject({ fetched: 0, remaining: 25, stoppedBy: 'IMPORT_RATE_LIMITED' });
    expect(first.retryAt).toBe(new Date(Number(reset) * 1000).toISOString());
    currentFetch.mockClear();
    expect(await block(craft)).toMatchObject({ fetched: 0, stoppedBy: 'IMPORT_RATE_LIMITED', retryAt: first.retryAt });
    expect(currentFetch).not.toHaveBeenCalled();
    expect(valuationLock.isValuationInProgress()).toBe(false);
  });

  test('queda na quinta chamada preserva o que chegou; a chave nunca aparece em resposta nem log', async () => {
    await saveKey();
    const logs = ['log', 'warn', 'error', 'info'].map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    currentFetch = routedListings({}, { failAfter: 4, failStatus: 'network' });
    const res = await fetchPrices(craft25());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ fetched: 4, remaining: 21, stoppedBy: 'IMPORT_SOURCE_UNREACHABLE' });
    expect(rows()).toBe(4);
    expect(JSON.stringify(res.body) + JSON.stringify(logs.flatMap((s) => s.mock.calls))).not.toContain(KEY);
  });

  test('prazo do bloco: 200 com VALUATION_DEADLINE e o que chegou', async () => {
    await saveKey();
    let ms = 1000000;
    const result = await craftPriceService.fetchCraftPrices(craft25(), {
      now: NOW, fetchFn: currentFetch, nowFn: () => ms, sleepFn: async () => { ms += 61000; },
    });
    expect(result).toMatchObject({ fetched: 1, remaining: 24, stoppedBy: 'VALUATION_DEADLINE' });
    expect(valuationLock.isValuationInProgress()).toBe(false);
  });

  test('não grava price_refresh_* nem adia a rodada de abertura', async () => {
    await saveKey();
    await block(craft25());
    expect(getDb().prepare('SELECT price_refresh_started_at AS s, price_refresh_last_at AS l, price_refresh_last_status AS st FROM settings').get())
      .toEqual({ s: null, l: null, st: null });
    await make();
    const res = await post('/api/market-values/refresh', {});
    expect(res.status).toBe(200);
    expect(res.body.data.skipped).toBeNull();
  });
});

describe('datas do resumo só com o estoque', () => {
  const summary = async () => (await get('/api/market-values/summary')).body.data;

  test('buscar preços de um craft do catálogo com estoque vazio deixa as datas nulas', async () => {
    await saveKey();
    currentFetch = routedListings({ 'AAA | Mil-Spec One (Field-Tested)': 100 });
    expect(await block({ inputs: [fromCatalog(TU.A_MS1, { price: undefined })] })).toMatchObject({ updated: 1 });
    expect(await summary()).toMatchObject({ lastRefreshAt: null, oldestPricedAt: null });
    await make();
    expect(await summary()).toMatchObject({ lastRefreshAt: NOW.toISOString() });
  });

  test('o chaveiro de uma unidade em estoque conta; a skin vendida deixa de contar', async () => {
    const item = await make(TU.A_MS1, { components: [{ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 1 }] });
    const charm = (await evaluate({ inputs: [stockInput(item)] })).hangingLost[0].name;
    cache(charm, 10, { at: '2026-11-05T00:00:00.000Z' });
    cache('AAA | Mil-Spec One (Field-Tested)', 20, { at: '2026-11-15T00:00:00.000Z' });
    expect(await summary()).toMatchObject({ oldestPricedAt: '2026-11-05T00:00:00.000Z', lastRefreshAt: '2026-11-15T00:00:00.000Z' });
    await post(`/api/items/${item.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: '2026-11-18T12:00:00.000Z' }).expect(200);
    expect(await summary()).toMatchObject({ lastRefreshAt: null, oldestPricedAt: null });
  });
});

// --- Invariantes e segurança --------------------------------------------------------------------

describe('invariantes', () => {
  test('itens, operações, saldos, estatísticas e lucro real idênticos antes e depois', async () => {
    await saveKey();
    const sold = await make(TU.A_MS2);
    await post(`/api/items/${sold.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: '2026-11-11T12:00:00.000Z' }).expect(200);
    const item = await make(TU.A_MS1, { components: [{ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 1 }] });
    const snapshot = async () => ({
      // `marketValue` fica de fora: é a leitura do cache de preços, que a busca atualiza de propósito.
      items: JSON.parse(JSON.stringify((await get('/api/items')).body.data, (k, v) => (k === 'marketValue' ? undefined : v))),
      profit: (await get('/api/profit/summary')).body.data,
      stats: (await get('/api/items/sales-stats')).body.data,
      balances: (await get('/api/store-balances')).body,
      tables: ['items', 'item_operations', 'item_operation_links', 'item_components', 'store_balances', 'deposits', 'withdrawals', 'stores', 'settings']
        .map((t) => getDb().prepare(`SELECT * FROM ${t}`).all()),
    });
    const before = await snapshot();
    const craft = { inputs: [stockInput(item), stockInput(sold), ...repeat(8, TU.A_MS1, { price: undefined })] };
    await evaluate(craft);
    await block(craft);
    const complete = { inputs: [stockInput(item), ...repeat(9, TU.A_MS1, { price: undefined })] };
    await evaluate(complete);
    await block(complete);
    expect(await snapshot()).toEqual(before);
  });
});

describe('segurança', () => {
  const body = JSON.stringify({ craft: { inputs: [{ source: 'CATALOG', catalogId: 'x', floatValue: 0 }] } });

  test.each(['/api/crafts/evaluate', '/api/crafts/prices/fetch'])('%s exige application/json e Host local', async (url) => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded']) {
      expectError(await request(app).post(url).set('Content-Type', type).send(body), 415, 'UNSUPPORTED_MEDIA_TYPE');
    }
    expectError(await request(app).post(url), 415, 'UNSUPPORTED_MEDIA_TYPE');
    const evil = await request(app).post(url).set('Host', 'evil.example').set('Content-Type', 'application/json').send(body);
    expect(evil.status).toBeGreaterThanOrEqual(400);
    expect(evil.body.success).toBe(false);
    expect(evil.body.data).toBeUndefined();
    expect(currentFetch).not.toHaveBeenCalled();
  });

  test('o cliente não consegue mandar nomes de mercado nem campos extras', async () => {
    expectError(await post('/api/crafts/prices/fetch', { craft: { inputs: [fromCatalog()] }, marketHashNames: ['x'] }), 400, 'UNKNOWN_FIELD');
    expectError(await post('/api/crafts/evaluate', { craft: { inputs: [fromCatalog()], keys: [] } }), 400, 'UNKNOWN_FIELD', { field: 'keys' });
  });
});
