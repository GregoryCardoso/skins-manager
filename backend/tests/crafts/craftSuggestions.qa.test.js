'use strict';

// QA 17.4 (D440): sugestões contra força bruta em estoques pequenos (todas as combinações, pela mesma conta do "Testar craft"). O plano
// promete só "melhores encontradas": o teste exige que os números de cada sugestão batam com o evaluate, a ordem, a vantagem > 0 e o
// determinismo, e mede a diferença para o ótimo (meta: melhor em 95 %, nunca lista vazia). Banco em memória, sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { getDb, closeDb } = require('../../src/config/database');
const MarketPrice = require('../../src/models/MarketPrice');
const { TU, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { NOW, purchaseBody, createItemViaApi } = require('../helpers/apiFixtures');
const { importCatalogFixture } = require('../helpers/catalog');
const { createApp } = require('../../src/app');
const craftService = require('../../src/services/crafts/craftService');
const craftMath = require('../../src/services/crafts/craftMath');
const rules = require('../../src/services/operations/tradeUpRules');
const { buildUnits, loadPools } = require('../../src/services/operations/tradeUpData');
const itemService = require('../../src/services/itemService');
const Item = require('../../src/models/Item');
const CatalogItemCollection = require('../../src/models/CatalogItemCollection');
const { addSkin } = require('../helpers/tradeUpCatalog');
const { suggest } = require('../../src/services/crafts/craftSuggestionService');

jest.setTimeout(600000);

const SOURCE = 'CSFLOAT_LISTINGS';
const EXTERIORS = ['Factory New', 'Minimal Wear', 'Field-Tested', 'Well-Worn', 'Battle-Scarred'];
const SKINS = {
  'AAA | Mil-Spec One': TU.A_MS1, 'AAA | Mil-Spec Two': TU.A_MS2, 'BBB | Mil-Spec': TU.B_MS, 'MAP | Mil-Spec': TU.M_MS,
  'AAA | Covert': TU.A_CV, 'BBB | Covert': TU.B_CV,
};
const RESULTS = [
  'AAA | Restricted One', 'AAA | Restricted Two', 'AAA | Restricted Three', 'BBB | Restricted One', 'MAP | Restricted',
  '★ Karambit | Fade', '★ Bayonet | Fade', '★ Sport Gloves | Pandora', '★ Falchion Knife | Fade', '★ Karambit | Doppler',
];
let app;

afterAll(() => closeDb());

// Gerador com semente (mulberry32), para a mesma entrada sempre.
const rng = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function reset() {
  freshDb();
  importCatalogFixture();
  seedTradeUpCatalog();
  app = createApp({ now: () => new Date(NOW), fetchFn: () => { throw new Error('sem rede'); } });
}

function price(name, cents, paintIndex = null) {
  const key = `${name}|${paintIndex ?? ''}`;
  MarketPrice.upsertResult({ source: SOURCE, priceKey: key, marketHashName: name, paintIndex, status: 'OK', basePriceCents: cents }, new Date(NOW));
}

function seedPrices(random, extra = 0) {
  for (const name of Object.keys(SKINS).filter((n) => !n.startsWith('CK'))) for (const e of EXTERIORS) price(`${name} (${e})`, 20 + Math.floor(random() * 400));
  for (const name of RESULTS) {
    for (const e of EXTERIORS) price(`${name} (${e})`, 200 + Math.floor(random() * random() * 9000));
    price(name, 200 + Math.floor(random() * 9000));
  }
  for (const e of EXTERIORS) {
    for (const paint of [418, 419]) price(`★ Karambit | Doppler (${e})`, 200 + Math.floor(random() * 9000), paint);
  }
  // Coleções extras (K1..Kn): uma entrada Mil-Spec e um resultado Restricted cada.
  for (let k = 1; k <= extra; k += 1) {
    for (const e of EXTERIORS) {
      price(`CK${k} | Mil (${e})`, 20 + Math.floor(random() * 400));
      price(`CK${k} | Restricted (${e})`, 200 + Math.floor(random() * random() * 9000));
    }
  }
}

function extraCollections(count) {
  const names = [];
  for (let k = 1; k <= count; k += 1) {
    const collections = [[`collection-k${k}`, `K${k}`]];
    addSkin(`tu-k${k}-ms`, `CK${k} | Mil`, { collections, rarity: 'Mil-Spec Grade' });
    addSkin(`tu-k${k}-r`, `CK${k} | Restricted`, { collections, rarity: 'Restricted' });
    SKINS[`CK${k} | Mil`] = `tu-k${k}-ms`;
    names.push(`CK${k} | Mil`);
  }
  return names;
}

// Direto pelo service, sem HTTP: milhares de conexões esgotariam as portas efêmeras do Windows (EADDRINUSE nas outras suítes).
async function stock(random, size, names) {
  const items = [];
  for (let i = 0; i < size; i += 1) {
    const name = names[Math.floor(random() * names.length)];
    const max = name.includes('Mil-Spec One') || name.includes('Mil-Spec Two') || name === 'BBB | Mil-Spec' ? 0.5 : 1;
    items.push(itemService.createItem(purchaseBody({
      catalogId: SKINS[name], floatValue: Math.round(random() * max * 1000) / 1000, variant: 'NORMAL', purchasePriceCents: 100,
    }), { now: new Date(NOW) }));
  }
  return items;
}

function* combos(list, k, from = 0) {
  if (k === 0) { yield []; return; }
  for (let i = from; i <= list.length - k; i += 1) for (const rest of combos(list, k - 1, i + 1)) yield [list[i], ...rest];
}

const evaluate = (ids) => craftService.evaluate({ inputs: ids.map((itemId) => ({ source: 'STOCK', itemId })) }, { now: new Date(NOW) });

// A mesma conta do "Testar craft" (regras, líquido e totais), com os dados carregados uma vez só; a melhor é conferida no evaluate.
function bruteForce(size) {
  const now = new Date(NOW);
  const shared = craftService.loadShared();
  const items = Item.findInStockByCategories(['SKIN']).sort((a, b) => a.id - b.id);
  const units = buildUnits(items);
  const pools = loadPools(units);
  const memberIds = [...pools.values()].flatMap((pool) => pool.members.map((m) => m.catalogId));
  const env = craftService.makeEnv({ now, shared, stockItems: items, catalogIds: memberIds });
  env.saleStore = craftService.resolveSaleStore(null, shared.storesById).store;
  const sales = items.map((item) => craftService.stockSale({ item, input: {} }, env).view.netUsdCents);
  const memo = new Map();
  const netOf = (outcome) => {
    const key = `${outcome.catalogIds.join(',')}|${outcome.predictedExterior}`;
    if (!memo.has(key)) memo.set(key, craftService.outcomeView(outcome, false, {}, env).view.netUsdCents);
    return memo.get(key);
  };
  let best = null;
  for (const combo of combos(items.map((_, i) => i), size)) {
    const simulation = rules.simulate(combo.map((i) => units[i]), { contractAt: now, poolsByGroup: pools, complete: true });
    const inputs = combo.map((i) => ({ inputKey: i, source: 'STOCK', costUsdCents: 100, saleUsdCents: sales[i] }));
    const outcomes = simulation.outcomes.map((o) => ({ outcomeKey: o.catalogIds[0], probability: o.probability, netUsdCents: netOf(o) }));
    const { status, totals } = craftMath.computeResult({ blocked: false, requiredCount: size, inputs, outcomes });
    if (status === 'COMPLETE' && (!best || totals.advantageUsdCents > best.adv)) best = { ids: combo.map((i) => items[i].id), adv: totals.advantageUsdCents };
  }
  if (best) expect(evaluate(best.ids).totals.advantageUsdCents).toBe(best.adv);
  return best;
}

function checkConsistency(found) {
  expect(found.pendingPrices).toEqual([]);
  expect(found.suggestions.length).toBeLessThanOrEqual(10);
  found.suggestions.forEach((s, i) => {
    expect(s.totals).toEqual(evaluate(s.itemIds).totals);
    expect(s.totals.advantageUsdCents).toBeGreaterThan(0);
    if (i === 0) return;
    const prev = found.suggestions[i - 1].totals;
    expect(prev.advantageUsdCents).toBeGreaterThanOrEqual(s.totals.advantageUsdCents);
    if (prev.advantageUsdCents === s.totals.advantageUsdCents) expect(prev.profitChance).toBeGreaterThanOrEqual(s.totals.profitChance);
  });
}

async function compare(label, { seeds, size, required, names, extra = 0 }) {
  let cases = 0;
  let missedBest = 0;
  let empty = 0;
  let worst = { gap: 0 };
  for (let seed = 1; seed <= seeds; seed += 1) {
    reset();
    const extraNames = extraCollections(extra);
    const random = rng(seed * 7919 + size);
    seedPrices(random, extra);
    await stock(random, size, [...names, ...extraNames]);
    const found = suggest({ now: new Date(NOW) });
    checkConsistency(found);
    expect(suggest({ now: new Date(NOW) })).toEqual(found);
    const truth = bruteForce(required);
    if (!truth || truth.adv <= 0) {
      expect(found.suggestions).toEqual([]);
      continue;
    }
    cases += 1;
    const got = found.suggestions[0]?.totals.advantageUsdCents ?? 0;
    expect(got).toBeLessThanOrEqual(truth.adv);
    if (!found.suggestions.length) empty += 1;
    if (got < truth.adv) {
      missedBest += 1;
      const gap = truth.adv - got;
      if (gap > worst.gap) worst = { gap, best: truth.adv, got, seed, bestIds: truth.ids, gotIds: found.suggestions[0]?.itemIds };
    }
  }
  process.stdout.write(`[força bruta] ${label}: ${cases} estoques com craft vantajoso; melhor não encontrado em ${missedBest}; vazio em ${empty}; pior diferença ${JSON.stringify(worst)}\n`);
  return { cases, missedBest, empty };
}

const MIL = ['AAA | Mil-Spec One', 'AAA | Mil-Spec Two', 'BBB | Mil-Spec'];

// Placar das amostras: a melhor encontrada em pelo menos 95 % dos estoques com craft vantajoso, e nunca lista vazia.
const tally = { cases: 0, missed: 0 };
async function measure(label, options) {
  const r = await compare(label, options);
  tally.cases += r.cases;
  tally.missed += r.missedBest;
  expect(r.empty).toBe(0);
  return r;
}

test('10 de 13, duas coleções', async () => {
  await measure('10 de 13 Mil-Spec, 2 coleções', { seeds: 30, size: 13, required: 10, names: MIL });
});

test('10 de 13, três coleções', async () => {
  await measure('10 de 13 Mil-Spec, 3 coleções', { seeds: 30, size: 13, required: 10, names: [...MIL, 'MAP | Mil-Spec'] });
});

test('5 de 12 Ocultas, duas caixas', async () => {
  await measure('5 de 12 Ocultas', { seeds: 30, size: 12, required: 5, names: ['AAA | Covert', 'BBB | Covert'] });
});

test('11 a 13 unidades em 8 ou mais coleções', async () => {
  await measure('10 de 11, 11 coleções', { seeds: 30, size: 11, required: 10, names: [], extra: 11 });
  await measure('10 de 12, 9 coleções', { seeds: 15, size: 12, required: 10, names: MIL, extra: 6 });
  await measure('10 de 13, 11 coleções', { seeds: 15, size: 13, required: 10, names: MIL, extra: 8 });
});

// Acima do orçamento de todas as combinações: aqui vale a busca local.
test('estoques maiores que o orçamento (10 de 16 e 10 de 18)', async () => {
  await measure('10 de 16, 3 coleções', { seeds: 12, size: 16, required: 10, names: [...MIL, 'MAP | Mil-Spec'] });
  await measure('10 de 18, 9 coleções', { seeds: 4, size: 18, required: 10, names: MIL, extra: 6 });
});

test('placar: a melhor em pelo menos 95 % dos casos', () => {
  process.stdout.write(`[força bruta] total: ${tally.cases - tally.missed} de ${tally.cases}\n`);
  expect(tally.missed).toBeLessThanOrEqual(Math.floor(tally.cases * 0.05));
});

test('StatTrak e Souvenir: grupos separados; Souvenir junto das normais; números iguais aos do Testar', async () => {
  reset();
  const random = rng(5);
  seedPrices(random);
  for (const e of EXTERIORS) {
    price(`StatTrak™ AAA | Mil-Spec One (${e})`, 50);
    price(`Souvenir MAP | Mil-Spec (${e})`, 30);
    for (const name of RESULTS) price(`StatTrak™ ${name} (${e})`, 3000);
    for (const name of RESULTS) price(`${name} (${e})`, 3000);
    for (const paint of [418, 419]) price(`★ Karambit | Doppler (${e})`, 3000, paint);
  }
  const make = (catalogId, variant) => createItemViaApi(app, purchaseBody({ catalogId, floatValue: 0.3, variant, purchasePriceCents: 100 }));
  const st = [];
  const mixed = [];
  for (let i = 0; i < 10; i += 1) st.push(await make(TU.A_MS1, 'STATTRAK'));
  for (let i = 0; i < 6; i += 1) mixed.push(await make(TU.A_MS1, 'NORMAL'));
  for (let i = 0; i < 4; i += 1) mixed.push(await make(TU.M_MS, 'SOUVENIR'));
  const found = suggest({ now: new Date(NOW) });
  checkConsistency(found);
  const sets = found.suggestions.map((s) => [s.stattrak, s.itemIds]);
  expect(sets).toEqual(expect.arrayContaining([[true, st.map((i) => i.id)], [false, mixed.map((i) => i.id)]]));
  expect(found.suggestions).toHaveLength(2);
});

test('estoque de 1000 unidades: tempo (registrado) e teto', async () => {
  reset();
  const random = rng(99);
  seedPrices(random);
  await stock(random, 1000, [...MIL, 'MAP | Mil-Spec', 'AAA | Covert', 'BBB | Covert']);
  const start = Date.now();
  const found = suggest({ now: new Date(NOW) });
  process.stdout.write(`[tempo] sugestões com 1000 unidades: ${Date.now() - start} ms; truncated=${found.truncated}; ${found.suggestions.length} sugestões\n`);
  checkConsistency(found);
  expect(Date.now() - start).toBeLessThan(30000);
});

test('sugerir e buscar não mudam itens, saldos, estatísticas nem lucro real', async () => {
  reset();
  const random = rng(3);
  seedPrices(random);
  await stock(random, 12, MIL);
  const snapshot = async () => {
    const out = {};
    for (const url of ['/api/items', '/api/items?status=VENDIDO', '/api/items/sales-stats', '/api/profit/summary', '/api/stores', '/api/trade-ups']) {
      out[url] = (await request(app).get(url)).body;
    }
    for (const t of ['items', 'item_operations', 'store_balances', 'market_prices', 'craft_plans', 'settings']) out[t] = getDb().prepare(`SELECT * FROM ${t}`).all();
    return out;
  };
  const before = await snapshot();
  await request(app).get('/api/crafts/suggestions').expect(200);
  await request(app).get('/api/crafts/suggestions?includeHolding=true').expect(200);
  expect(await snapshot()).toEqual(before);
});
