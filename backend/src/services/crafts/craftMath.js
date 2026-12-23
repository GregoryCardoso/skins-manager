'use strict';

// Conta do craft (contrato de troca hipotético): líquido de venda em USD (D437), escolha do preço de cada resultado (D438), status e
// totais (D437). Funções puras: sem banco, sem rede e sem relógio. Preço faltando nunca conta como zero e a chance não é redistribuída.
const { CRAFT_BOUNDARY_MARGIN } = require('../../config/constants');
const { ValidationError } = require('../../errors/AppError');
const { computeSale } = require('../pricingService');
const { saleFeeParamsFromStore } = require('../fees');
const { roundCents } = require('../fees/rounding');
const { rateOf, convertViaUsd, toUsdBase, approxOf, displayCurrencyOf } = require('../currencyService');
const { hasPrice, isStaleRow } = require('../valuation/valuationService');

const isNil = (v) => v === null || v === undefined;
const round12 = (v) => Math.round(v * 1e12) / 1e12;
const EXTERIOR_BOUNDARIES = Object.freeze([0.07, 0.15, 0.38, 0.45]);

// --- Líquido de uma venda, em USD ---------------------------------------------------------------

// `netUsd(preço, moeda, loja)`: { netUsdCents, reason, converted }. `converted`: o valor passou por moeda diferente de USD.
function netUsd(priceCents, currency, store, fx) {
  const fail = (reason) => ({ netUsdCents: null, reason, converted: false });
  if (!store) return fail('NO_SALE_STORE');
  if (rateOf(fx, currency) === null || rateOf(fx, store.currency) === null) return fail('FX_NOT_CONFIGURED');
  let net;
  try {
    if (saleFeeParamsFromStore(store) === null) return fail('FEES_NOT_CONFIGURED');
    const salePriceCents = convertViaUsd(priceCents, currency, store.currency, fx);
    if (salePriceCents === null || salePriceCents <= 0) return fail('NET_NOT_COMPUTABLE');
    net = computeSale({ salePriceCents, store }).netReceivedCents;
  } catch (err) {
    if (err instanceof ValidationError) return fail(err.code === 'FEES_NOT_CONFIGURED' ? 'FEES_NOT_CONFIGURED' : 'NET_NOT_COMPUTABLE');
    throw err;
  }
  const { usdCents } = toUsdBase(net, store.currency, fx);
  if (!Number.isSafeInteger(usdCents)) return fail('NET_NOT_COMPUTABLE');
  return { netUsdCents: usdCents, reason: null, converted: currency !== 'USD' || store.currency !== 'USD' };
}

// --- Preço do resultado (D438) ------------------------------------------------------------------

const outcomeKey = (outcome, stattrak) => `${outcome.catalogIds[0]}|${outcome.predictedExterior ?? ''}|${stattrak ? 1 : 0}`;

// Entrada de `outcomePrices` do resultado: `catalogId` entre os dele, mesmo exterior e StatTrak; a primeira.
function findOutcomePrice(outcomePrices, outcome, stattrak) {
  return (outcomePrices ?? []).find(
    (p) => outcome.catalogIds.includes(p.catalogId) && (p.exterior ?? null) === (outcome.predictedExterior ?? null) && p.stattrak === stattrak
  ) ?? null;
}

// Linha do cache com preço utilizável (preço 0 conta como NOT_FOUND).
const usableRow = (row) => hasPrice(row) && row.basePriceCents > 0;

// Preço sugerido de um resultado. `candidates`: uma por fase, na ordem: { phase, notPriceable: motivo|null, row }.
// Devolve { row, phase, reason, phasesWithoutPrice }: a fase mais barata; qualquer fase não buscada deixa sem preço (NOT_FETCHED).
function suggestPrice(candidates) {
  const priceable = candidates.filter((c) => !c.notPriceable);
  const unusable = candidates.filter((c) => c.notPriceable || !usableRow(c.row));
  const phasesWithoutPrice = candidates.length > 1 ? unusable.map((c) => c.phase).filter((p) => !isNil(p)) : [];
  const none = (reason) => ({ row: null, phase: null, reason, phasesWithoutPrice });
  if (priceable.length === 0) return none(candidates.length ? candidates[0].notPriceable : 'NOT_PRICEABLE');
  if (priceable.some((c) => !c.row)) return none('NOT_FETCHED');
  let best = null;
  for (const candidate of priceable) {
    if (usableRow(candidate.row) && (best === null || candidate.row.basePriceCents < best.row.basePriceCents)) best = candidate;
  }
  return best ? { row: best.row, phase: best.phase, reason: null, phasesWithoutPrice } : none('NOT_FOUND');
}

// Preço sugerido de uma entrada (um nome só): { cents, pricedAt, isStale, reason }.
function suggestSingle({ notPriceable = null, row = null }, now) {
  const found = suggestPrice([{ phase: null, notPriceable, row }]);
  if (!found.row) return { cents: null, pricedAt: null, isStale: false, reason: found.reason };
  return { cents: found.row.basePriceCents, pricedAt: found.row.pricedAt, isStale: isStaleRow(found.row, now), reason: null };
}

// Float previsto a menos da margem de uma fronteira de exterior (só aviso).
function isNearExteriorBoundary(floatValue) {
  if (isNil(floatValue)) return false;
  return EXTERIOR_BOUNDARIES.some((b) => round12(Math.abs(floatValue - b)) < CRAFT_BOUNDARY_MARGIN);
}

// --- Status e totais (D437) ---------------------------------------------------------------------

const sumOrNull = (list, pick) => list.reduce((acc, x) => (acc === null || isNil(pick(x)) ? null : acc + pick(x)), 0);

const EMPTY_TOTALS = Object.freeze({
  costUsdCents: null, expectedNetUsdCents: null, expectedProfitUsdCents: null, profitChance: null, best: null, worst: null,
  sellInputsUsdCents: null, advantageUsdCents: null, coveredProbability: null, comparisonComplete: false,
});

// `inputs`: [{ inputKey, source, costUsdCents, costEstimated, costReason, saleUsdCents, saleReason, saleConverted }] (`saleUsdCents` é a
// venda alternativa: a líquida da unidade do estoque, ou o próprio custo da skin do catálogo).
// `outcomes`: [{ outcomeKey, probability, netUsdCents, missingReason, converted }].
// Devolve { status, totals, missing } (`totals` sem os "≈").
function computeResult({ blocked, requiredCount, inputs, outcomes }) {
  const estimated = inputs.some((i) => i.costEstimated || i.saleConverted) || outcomes.some((o) => o.converted);
  const costUsdCents = sumOrNull(inputs, (i) => i.costUsdCents);
  const base = { ...EMPTY_TOTALS, costUsdCents, estimated };
  if (blocked) return { status: 'BLOCKED', totals: base, missing: [] };

  const missing = [
    ...inputs.filter((i) => isNil(i.costUsdCents)).map((i) => ({ scope: 'INPUT_COST', inputKey: i.inputKey, reason: i.costReason })),
    ...inputs.filter((i) => i.source === 'STOCK' && isNil(i.saleUsdCents)).map((i) => ({ scope: 'INPUT_SALE', inputKey: i.inputKey, reason: i.saleReason })),
  ];
  if (inputs.length < requiredCount) return { status: 'PARTIAL', totals: base, missing };

  missing.push(...outcomes.filter((o) => isNil(o.netUsdCents)).map((o) => ({ scope: 'OUTCOME', outcomeKey: o.outcomeKey, reason: o.missingReason })));
  const covered = outcomes.filter((o) => !isNil(o.netUsdCents));
  const sellInputsUsdCents = sumOrNull(inputs, (i) => i.saleUsdCents);
  const totals = {
    ...base,
    coveredProbability: round12(covered.reduce((acc, o) => acc + o.probability, 0)),
    sellInputsUsdCents,
    comparisonComplete: sellInputsUsdCents !== null,
  };
  if (costUsdCents === null || covered.length < outcomes.length) return { status: 'INCOMPLETE', totals, missing };

  const expectedNetUsdCents = roundCents(outcomes.reduce((acc, o) => acc + o.probability * o.netUsdCents, 0), 'ROUND');
  const extreme = (better) => {
    const found = outcomes.reduce((acc, o) => (acc === null || better(o.netUsdCents, acc.netUsdCents) ? o : acc), null);
    return found && { outcomeKey: found.outcomeKey, netUsdCents: found.netUsdCents, profitUsdCents: found.netUsdCents - costUsdCents };
  };
  Object.assign(totals, {
    expectedNetUsdCents,
    expectedProfitUsdCents: expectedNetUsdCents - costUsdCents,
    profitChance: round12(outcomes.reduce((acc, o) => (o.netUsdCents > costUsdCents ? acc + o.probability : acc), 0)),
    best: extreme((a, b) => a > b),
    worst: extreme((a, b) => a < b),
    advantageUsdCents: sellInputsUsdCents === null ? null : expectedNetUsdCents - sellInputsUsdCents,
  });
  return { status: 'COMPLETE', totals, missing };
}

// "≈" de cada valor na moeda de conversão; `approxCurrency` nulo com USD ou sem cotação.
function withApproxTotals(totals, fx) {
  const display = displayCurrencyOf(fx);
  return {
    ...totals,
    approxCurrency: display !== 'USD' && rateOf(fx, display) !== null ? display : null,
    approx: {
      cost: approxOf(totals.costUsdCents, fx),
      expectedNet: approxOf(totals.expectedNetUsdCents, fx),
      expectedProfit: approxOf(totals.expectedProfitUsdCents, fx),
      sellInputs: approxOf(totals.sellInputsUsdCents, fx),
      advantage: approxOf(totals.advantageUsdCents, fx),
      bestProfit: approxOf(totals.best?.profitUsdCents ?? null, fx),
      worstProfit: approxOf(totals.worst?.profitUsdCents ?? null, fx),
    },
  };
}

module.exports = {
  netUsd, outcomeKey, findOutcomePrice, usableRow, suggestPrice, suggestSingle, isNearExteriorBoundary, computeResult, withApproxTotals,
};
