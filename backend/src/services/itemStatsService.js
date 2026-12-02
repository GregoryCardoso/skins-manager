'use strict';

// Histórico agregado por item igual (2.7). Métricas em USD (centavos) com a cotação gravada de cada item.
const { toUsdCents } = require('./currencyService');
const { roundCents } = require('./fees/rounding');
const { turnaroundDaysOf, soldWhileOffSale } = require('./inventoryAgingService');
const { computeSaleProfitUsdCents, buildSaleInfo } = require('./profitService');
const { approxCounterpart, displayCurrencyOf } = require('./currencyService');
const { EMPTY_COST_INDEX } = require('./operations/costService');

function normalizeName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// Chave do "mesmo item" (2.7, revisada em 2026-11-20): nome canônico + categoria + variante + exterior + fase.
// Variante, exterior ou fase ausentes formam grupo próprio.
function buildStatsKey({ name, category, variant, exterior, phase }) {
  return `${normalizeName(name)}|${category}|${variant ?? ''}|${exterior ?? ''}|${normalizeName(phase)}`;
}

const notUsd = (currency) => currency !== null && currency !== undefined && currency !== 'USD';
const usesRecordedFx = (item) => notUsd(item.saleCurrency) || notUsd(item.purchaseCurrency);

const mean = (values) => values.reduce((acc, v) => acc + v, 0) / values.length;

// Tempo médio até vender, em dias com uma casa, sem as vendas feitas fora de venda (D263); nulo sem nenhuma com giro.
function averageDaysToSell(sold) {
  const withTurnover = sold.filter((item) => !soldWhileOffSale(item));
  return withTurnover.length ? Math.round(mean(withTurnover.map((item) => turnaroundDaysOf(item))) * 10) / 10 : null;
}

// Totais das vendas (USD, com a cotação gravada de cada venda e de cada compra). `sold`: só unidades VENDIDO.
function sumSaleInfos(sold, { fx = null, costIndex = EMPTY_COST_INDEX } = {}) {
  const infos = sold.map((item) => buildSaleInfo(item, fx, { inheritedUsdCents: costIndex.inheritedUsdCents(item) }));
  const sum = (pick) => infos.reduce((acc, info) => acc + pick(info), 0);
  const totalSalePriceUsdCents = sum((i) => i.salePriceUsdCents);
  const totalNetReceivedUsdCents = sum((i) => i.netReceivedUsdCents);
  const totalPurchaseCostUsdCents = sum((i) => i.purchaseCostUsdCents);
  return {
    totalSalePriceUsdCents,
    totalNetReceivedUsdCents,
    totalPurchaseCostUsdCents,
    totalProfitUsdCents: totalNetReceivedUsdCents - totalPurchaseCostUsdCents,
    soldWithFxCount: infos.filter((i) => i.usesRecordedFx).length,
  };
}

// "≈" de um valor em USD na moeda de conversão (cotação atual); nulo sem cotação ou sem valor.
function approxUsd(cents, fx) {
  const r = approxCounterpart(cents, 'USD', fx);
  return r ? r.cents : null;
}

// Métricas das unidades vendidas (2.7 e 2.7.1): contagens, tempo médio (sem as vendas SEM_GIRO, D263), preço e lucro médios em USD.
// Compartilhado por `computeStats` e pelas estatísticas de vendas (salesStatsService). `sold`: só unidades VENDIDO.
function summarizeSoldUnits(sold, { costIndex = EMPTY_COST_INDEX } = {}) {
  const soldWithFxCount = sold.filter(usesRecordedFx).length;
  if (sold.length === 0) {
    return { soldCount: 0, soldOffSaleCount: 0, soldWithFxCount, avgDaysToSell: null, avgSalePriceUsdCents: null, avgProfitUsdCents: null };
  }
  const profitOf = (item) => computeSaleProfitUsdCents(item, { inheritedUsdCents: costIndex.inheritedUsdCents(item) });
  return {
    soldCount: sold.length,
    soldOffSaleCount: sold.filter(soldWhileOffSale).length,
    soldWithFxCount,
    avgDaysToSell: averageDaysToSell(sold),
    avgSalePriceUsdCents: roundCents(
      mean(sold.map((item) => toUsdCents(item.salePriceCents, item.saleCurrency, item.fxRateAtSale, 'ROUND'))),
      'ROUND'
    ),
    avgProfitUsdCents: roundCents(mean(sold.map(profitOf)), 'ROUND'),
  };
}

// `costIndex`: custo efetivo (D362). As unidades consumidas (CONSUMIDO) não contam como unidade nem como venda: só no `consumedCount`.
function computeStats(allItems, { costIndex = EMPTY_COST_INDEX } = {}) {
  const items = allItems.filter((item) => item.status !== 'CONSUMIDO');
  const consumedCount = allItems.length - items.length;
  // Perdas (D363): unidades consumidas numa operação sem saída (terminal recusado) e o custo efetivo delas.
  const lostItems = allItems.filter((item) => item.status === 'CONSUMIDO' && costIndex.isLost(item));
  const lossCount = lostItems.length;
  const lossUsdCents = lostItems.reduce((acc, item) => acc + costIndex.effectiveUsdCents(item), 0);
  const sold = items.filter((item) => item.status === 'VENDIDO');
  const unitCount = items.length;
  const soldSummary = summarizeSoldUnits(sold, { costIndex });
  const { soldWithFxCount } = soldSummary;
  const empty = {
    unitCount,
    consumedCount,
    lossCount,
    lossUsdCents,
    soldWithFxCount,
    soldCount: 0,
    soldOffSaleCount: 0,
    avgDaysToSell: null,
    avgPurchaseCostUsdCents: null,
    avgSalePriceUsdCents: null,
    avgProfitUsdCents: null,
  };
  const avgPurchaseCostUsdCents = items.length
    ? roundCents(mean(items.map((item) => costIndex.effectiveUsdCents(item))), 'ROUND')
    : null;
  if (sold.length === 0) return { ...empty, avgPurchaseCostUsdCents };

  return {
    unitCount,
    consumedCount,
    lossCount,
    lossUsdCents,
    soldWithFxCount,
    soldCount: soldSummary.soldCount,
    soldOffSaleCount: soldSummary.soldOffSaleCount,
    avgDaysToSell: soldSummary.avgDaysToSell,
    avgPurchaseCostUsdCents,
    avgSalePriceUsdCents: soldSummary.avgSalePriceUsdCents,
    avgProfitUsdCents: soldSummary.avgProfitUsdCents,
  };
}

function buildStatsIndex(items, { costIndex = EMPTY_COST_INDEX } = {}) {
  const groups = new Map();
  for (const item of items) {
    const key = buildStatsKey(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const index = new Map();
  for (const [key, group] of groups) index.set(key, computeStats(group, { costIndex }));
  return index;
}

// Resumo das vendas já filtradas (D126). Tudo em USD com a cotação gravada de cada venda; "≈" na moeda de conversão pela cotação atual.
// `fx`: contexto de conversão ({ displayCurrency, rates }) ou, no legado, a cotação do BRL.
function computeSalesSummary(items, { fx = null, costIndex = EMPTY_COST_INDEX } = {}) {
  const sold = items.filter((item) => item.status === 'VENDIDO');
  const totals = sumSaleInfos(sold, { fx, costIndex });
  return {
    count: sold.length,
    totalSalePriceUsdCents: totals.totalSalePriceUsdCents,
    totalNetReceivedUsdCents: totals.totalNetReceivedUsdCents,
    totalPurchaseCostUsdCents: totals.totalPurchaseCostUsdCents,
    totalProfitUsdCents: totals.totalProfitUsdCents,
    avgTurnaroundDays: averageDaysToSell(sold),
    soldWithFxCount: totals.soldWithFxCount,
    approxCurrency: displayCurrencyOf(fx),
    approx: {
      totalSalePrice: approxUsd(totals.totalSalePriceUsdCents, fx),
      totalNetReceived: approxUsd(totals.totalNetReceivedUsdCents, fx),
      totalProfit: approxUsd(totals.totalProfitUsdCents, fx),
    },
  };
}

module.exports = { normalizeName, buildStatsKey, summarizeSoldUnits, sumSaleInfos, approxUsd, averageDaysToSell, computeStats, buildStatsIndex, computeSalesSummary };
