'use strict';

// Sugestões de craft só com o estoque (D440; 2.2.4). Carrega os dados uma vez, avalia cada conjunto com as mesmas regras do contrato e a
// mesma conta do craft, e entrega as melhores encontradas. SÓ LEITURA: nada aqui grava itens, operações, saldos nem preços.
const Item = require('../../models/Item');
const CatalogItemCollection = require('../../models/CatalogItemCollection');
const { isOffSale } = require('../inventoryAgingService');
const rules = require('../operations/tradeUpRules');
const { buildUnits, loadPools, hangingOf } = require('../operations/tradeUpData');
const { pickStale } = require('../valuation/marketValueService');
const { MARKET_PRICE_STALE_HOURS } = require('../../config/constants');
const craftService = require('./craftService');
const math = require('./craftMath');
const suggestionRules = require('./craftSuggestionRules');

const isNil = (v) => v === null || v === undefined;
const BLOCKING_STORE_REASONS = ['NO_SALE_STORE', 'FX_NOT_CONFIGURED', 'FEES_NOT_CONFIGURED'];
const NO_FIELDS = Object.freeze({
  expectedNetUsdCents: null, expectedProfitUsdCents: null, profitChance: null, best: null, worst: null, advantageUsdCents: null,
});

// Elegíveis e a contagem das que ficaram fora (cada uma conta uma vez, nesta ordem: holding, trade lock, outros motivos, sem float).
function splitUnits(units, items, poolsByGroup, { includeHolding, now }) {
  const excluded = { locked: 0, holding: 0, noFloat: 0, other: 0 };
  const eligible = [];
  units.forEach((unit, index) => {
    const item = items[index];
    if (!includeHolding && isOffSale(item)) excluded.holding += 1;
    else if (!isNil(item.tradeUnlockAt) && Date.parse(item.tradeUnlockAt) > now.getTime()) excluded.locked += 1;
    else if (!rules.unitEligibility(unit, { contractAt: now, poolsByGroup }).eligible) excluded.other += 1;
    else if (rules.normalizeFloat(unit.floatValue, unit.minFloat, unit.maxFloat) === null) excluded.noFloat += 1;
    else eligible.push({ unit, item });
  });
  return { eligible, excluded };
}

// A coleção (ou caixa com faca ou luva) usada só para montar candidatos: a de menor id.
function collectionKeyOf(unit, poolsByGroup) {
  const gold = unit.rarity === 'Covert';
  const ids = unit.groups
    .filter((g) => (gold
      ? g.kind === 'CRATE' && rules.crateHasKnifeOrGlove(poolsByGroup.get(rules.groupKey(g.kind, g.id)))
      : g.kind === 'COLLECTION'))
    .map((g) => g.id)
    .sort();
  return ids[0];
}

// Já buscada e sem preço, com a última tentativa há mais de 24 h: a busca volta a valer (D443).
const retryable = (row, now) => Boolean(row) && !math.usableRow(row) && now.getTime() - Date.parse(row.fetchedAt) > MARKET_PRICE_STALE_HOURS * 3600000;

// A arma e o chaveiro pendurado, cada um com o alvo e a linha do cache.
const saleLooks = (item, env) => [item, ...(env.componentsByItemId.get(item.id) ?? []).filter((c) => c.kind === 'CHARM')]
  .map((subject) => env.lookup(subject));

// Preço de venda que falta numa unidade: dá para buscar? O que ainda não tem linha no cache ou já pode ser tentado de novo.
function saleGapOf(item, env) {
  const looks = saleLooks(item, env);
  const open = (l) => !l.row || retryable(l.row, env.now);
  const targets = looks.filter((l) => l.target && open(l)).map((l) => l.target);
  // Com alguma parte sem preço que a busca não resolve (sem nome de mercado, ou buscada há pouco e não achada), não adianta buscar o resto.
  const hopeless = looks.some((l) => !l.target || (l.row && !math.usableRow(l.row) && !retryable(l.row, env.now)));
  return { fetchable: !hopeless && targets.length > 0, targets };
}

// Unidade pronta para a busca: custo, venda alternativa e o que falta.
function prepare({ unit, item }, env, poolsByGroup) {
  const slot = { item, input: {} };
  const cost = craftService.stockCost(slot, env);
  const sale = craftService.stockSale(slot, env);
  const saleUsdCents = sale.view.netUsdCents;
  const reason = sale.view.missingReason;
  return {
    id: unit.id,
    rarity: unit.rarity,
    stattrak: unit.variant === 'STATTRAK',
    collectionKey: collectionKeyOf(unit, poolsByGroup),
    normalizedFloat: rules.normalizeFloat(unit.floatValue, unit.minFloat, unit.maxFloat),
    value: saleUsdCents ?? cost.usdCents,
    ruleUnit: unit,
    item,
    cost,
    input: {
      inputKey: unit.id, source: 'STOCK', costUsdCents: cost.usdCents, costEstimated: cost.estimated, costReason: cost.missingReason,
      saleUsdCents, saleReason: reason, saleConverted: sale.converted,
    },
    saleGap: saleUsdCents === null && ['NOT_FETCHED', 'NOT_FOUND', 'HANGING_PRICE_MISSING'].includes(reason) ? saleGapOf(item, env) : null,
    // Venda usada na conta com preço velho: a data e o que buscar de novo.
    stalePriceAt: saleUsdCents !== null && sale.view.isStale ? sale.view.pricedAt : null,
    staleTargets: saleUsdCents !== null && sale.view.isStale ? saleLooks(item, env).filter((l) => l.target).map((l) => l.target) : [],
  };
}

// Avaliador de um conjunto. O líquido de cada resultado só depende da skin, do exterior e do StatTrak: é calculado uma vez.
function evaluator(env, poolsByGroup, now) {
  const memo = new Map();
  const outcomeOf = (outcome, stattrak) => {
    const key = `${outcome.catalogIds.join(',')}|${outcome.predictedExterior}|${stattrak}`;
    let found = memo.get(key);
    if (!found) {
      const { view, converted, candidates } = craftService.outcomeView(outcome, stattrak, {}, env);
      const unfetched = ['NOT_FETCHED', 'NOT_FOUND'].includes(view.missingReason);
      const stale = view.netUsdCents !== null && view.price.isStale;
      found = {
        netUsdCents: view.netUsdCents,
        missingReason: view.missingReason,
        converted,
        targets: unfetched ? candidates.filter((c) => c.target && (!c.row || retryable(c.row, now))).map((c) => c.target) : [],
        stalePriceAt: stale ? view.price.pricedAt : null,
        staleTargets: stale ? candidates.filter((c) => c.target).map((c) => c.target) : [],
      };
      memo.set(key, found);
    }
    return found;
  };

  return (units) => {
    const simulation = rules.simulate(units.map((u) => u.ruleUnit), { contractAt: now, poolsByGroup, complete: true });
    if (simulation.errors.length > 0) return { kind: 'INVALID' };
    const gaps = new Map(); // outcomeKey -> alvos que faltam
    const staleParts = units.filter((u) => u.stalePriceAt !== null);
    const outcomes = simulation.outcomes.map((outcome) => {
      const found = outcomeOf(outcome, simulation.stattrak);
      const key = math.outcomeKey(outcome, simulation.stattrak);
      gaps.set(key, found.targets);
      if (found.stalePriceAt !== null) staleParts.push(found);
      return { outcomeKey: key, probability: outcome.probability, netUsdCents: found.netUsdCents, missingReason: found.missingReason, converted: found.converted };
    });
    const { totals, missing } = math.computeResult({ blocked: false, requiredCount: simulation.requiredCount, inputs: units.map((u) => u.input), outcomes });

    const missingKeys = new Map();
    let fetchable = true;
    const byId = missing.length ? new Map(units.map((u) => [u.id, u])) : null;
    for (const entry of missing) {
      let targets = [];
      if (entry.scope === 'OUTCOME') targets = gaps.get(entry.outcomeKey);
      else if (entry.scope === 'INPUT_SALE') {
        const gap = byId.get(entry.inputKey).saleGap;
        targets = gap && gap.fetchable ? gap.targets : [];
      }
      if (targets.length === 0) fetchable = false;
      for (const target of targets) missingKeys.set(target.priceKey, target);
    }
    const kind = missing.length === 0 ? 'PRICED' : fetchable ? 'PENDING' : 'UNPRICEABLE';
    return {
      kind,
      totals: kind === 'PRICED' ? totals : { ...totals, ...NO_FIELDS },
      missingKeys: [...missingKeys.values()],
      contractKind: simulation.contractKind,
      rarity: simulation.rarity,
      resultRarity: simulation.resultRarity,
      stattrak: simulation.stattrak,
      groups: simulation.groups,
      outcomeCount: simulation.outcomes.length,
      // Data do preço velho mais antigo usado na conta (D443), e o que buscar de novo se o conjunto for exibido.
      stalePriceAt: staleParts.map((p) => p.stalePriceAt).sort()[0] ?? null,
      staleTargets: staleParts.flatMap((p) => p.staleTargets),
    };
  };
}

function view(candidate, env) {
  return {
    key: `${candidate.rarity}|${candidate.stattrak ? 1 : 0}|${candidate.ids.join('-')}`,
    contractKind: candidate.contractKind,
    rarity: candidate.rarity,
    resultRarity: candidate.resultRarity,
    stattrak: candidate.stattrak,
    itemIds: candidate.ids,
    inputs: candidate.units.map(({ item }) => {
      const entry = env.catalogById.get(item.catalogId);
      return {
        itemId: item.id,
        name: item.name,
        localizedName: entry?.localizedName ?? null,
        imageUrl: entry?.imageUrl ?? null,
        floatValue: item.floatValue,
        exterior: item.exterior ?? null,
        hanging: hangingOf(env.componentsByItemId.get(item.id) ?? []),
      };
    }),
    groups: candidate.groups,
    outcomeCount: candidate.outcomeCount,
    totals: math.withApproxTotals(candidate.totals, env.fx),
    stalePriceAt: candidate.stalePriceAt,
  };
}

// O que o botão de preços busca: o que falta e os preços velhos das sugestões exibidas, sem repetir e sem o que foi tentado há menos de
// 24 h. A ordem é a da lista (o índice vira o nível do `pickStale`).
function fetchQueueOf(found, env) {
  const byKey = new Map();
  for (const target of [...found.queue, ...found.suggestions.flatMap((c) => c.staleTargets)]) {
    if (!byKey.has(target.priceKey)) byKey.set(target.priceKey, { ...target, level: byKey.size });
  }
  return pickStale([...byKey.values()], env.rows, env.now);
}

// Devolve { result, queue } (`queue`: as chaves que o botão de preços buscaria agora).
function analyze({ includeHolding = false, now = new Date() } = {}) {
  const shared = craftService.loadShared();
  const sale = craftService.resolveSaleStore(null, shared.storesById);
  const saleStore = sale.store ? { id: sale.store.id, name: sale.store.name, currency: sale.store.currency, source: sale.source } : null;
  const empty = {
    suggestions: [], pendingPrices: [], nearMisses: [], excluded: { locked: 0, holding: 0, noFloat: 0, other: 0 }, unpriceableCount: 0,
    missingPriceCount: 0, truncated: false, blockedReason: null, saleStore,
  };
  const blocked = (blockedReason) => ({ result: { ...empty, blockedReason }, queue: [] });
  const probe = math.netUsd(100000, 'USD', sale.store, shared.fx);
  if (BLOCKING_STORE_REASONS.includes(probe.reason)) return blocked(probe.reason);
  if (CatalogItemCollection.countByKind().COLLECTION === 0) return blocked('CATALOG_WITHOUT_COLLECTIONS');

  const items = Item.findInStockByCategories(['SKIN']).sort((a, b) => a.id - b.id);
  const units = buildUnits(items);
  const poolsByGroup = loadPools(units);
  const { eligible, excluded } = splitUnits(units, items, poolsByGroup, { includeHolding, now });
  const memberIds = [...poolsByGroup.values()].flatMap((pool) => pool.members.map((m) => m.catalogId));
  const env = craftService.makeEnv({ now, shared, stockItems: eligible.map((e) => e.item), catalogIds: memberIds });
  env.saleStore = sale.store;

  const groups = suggestionRules.groupUnits(eligible.map((entry) => prepare(entry, env, poolsByGroup)));
  const found = suggestionRules.search(groups, evaluator(env, poolsByGroup, now));
  const queue = fetchQueueOf(found, env);
  return {
    result: {
      ...empty,
      suggestions: found.suggestions.map((c) => view(c, env)),
      pendingPrices: found.pending.map((c) => ({ ...view(c, env), missingPriceKeys: c.missingKeys.length })),
      nearMisses: suggestionRules.nearMisses(groups),
      excluded,
      unpriceableCount: found.unpriceableCount,
      missingPriceCount: queue.length,
      truncated: found.truncated,
    },
    queue,
  };
}

const suggest = (options) => analyze(options).result;

module.exports = { analyze, suggest };
