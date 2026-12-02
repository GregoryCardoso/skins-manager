'use strict';

// Estatísticas de vendas por item (2.7.1, Revisão 37): a 2.7 aplicada só às vendas de um recorte já filtrado. Puro, sem banco.
// Todas as contas em centavos inteiros de USD, com a cotação gravada de cada venda e de cada compra (2.9).
const { roundCents } = require('./fees/rounding');
const { approxCounterpart } = require('./currencyService');
const { EMPTY_COST_INDEX } = require('./operations/costService');
const { buildStatsKey, normalizeName, summarizeSoldUnits } = require('./itemStatsService');
const { buildSaleInfo } = require('./profitService');

const SALES_STATS_SORT_KEYS = ['soldCount', 'avgDaysToSell', 'avgSalePrice', 'avgPurchaseCost', 'avgProfit', 'totalProfit', 'margin'];

// Chave de ordenação -> campo do grupo.
const SORT_FIELDS = {
  soldCount: 'soldCount',
  avgDaysToSell: 'avgDaysToSell',
  avgSalePrice: 'avgSalePriceUsdCents',
  avgPurchaseCost: 'avgPurchaseCostUsdCents',
  avgProfit: 'avgProfitUsdCents',
  totalProfit: 'totalProfitUsdCents',
  margin: 'marginPercent',
};

const isNil = (v) => v === null || v === undefined;

// Margem (E14-Q1, D386): lucro total ÷ custo total, em %, uma casa; nula com custo total 0.
function computeMarginPercent(totalProfitUsdCents, totalPurchaseCostUsdCents) {
  if (!totalPurchaseCostUsdCents) return null;
  return Math.round((totalProfitUsdCents / totalPurchaseCostUsdCents) * 1000) / 10;
}

// `soldItems`: unidades VENDIDO do recorte. Devolve os grupos sem ordenação (na ordem da primeira aparição).
// `toCatalog`: transforma a entrada do catálogo no resumo que vai para a resposta.
function buildSalesStatsGroups(soldItems, {
  costIndex = EMPTY_COST_INDEX, fx = null, catalogById = new Map(), statsIndex = new Map(), toCatalog = (entry) => entry,
} = {}) {
  const buckets = new Map();
  for (const item of soldItems) {
    if (item.status !== 'VENDIDO') continue;
    const key = buildStatsKey(item);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }
  const approx = (cents) => {
    const r = approxCounterpart(cents, 'USD', fx);
    return r ? r.cents : null;
  };
  const groups = [];
  for (const [key, units] of buckets) {
    const first = units[0];
    const summary = summarizeSoldUnits(units, { costIndex });
    const infos = units.map((item) => buildSaleInfo(item, fx, { inheritedUsdCents: costIndex.inheritedUsdCents(item) }));
    const sum = (pick) => infos.reduce((acc, info) => acc + pick(info), 0);
    const totalSalePriceUsdCents = sum((i) => i.salePriceUsdCents);
    const totalNetReceivedUsdCents = sum((i) => i.netReceivedUsdCents);
    const totalPurchaseCostUsdCents = sum((i) => i.purchaseCostUsdCents);
    const totalProfitUsdCents = totalNetReceivedUsdCents - totalPurchaseCostUsdCents;
    const avgPurchaseCostUsdCents = roundCents(
      units.reduce((acc, item) => acc + costIndex.effectiveUsdCents(item), 0) / units.length,
      'ROUND'
    );
    const withCatalog = units.find((u) => !isNil(u.catalogId) && catalogById.has(u.catalogId));
    groups.push({
      key,
      name: first.name,
      category: first.category,
      variant: first.variant,
      exterior: first.exterior,
      phase: first.phase,
      catalog: withCatalog ? toCatalog(catalogById.get(withCatalog.catalogId)) : null,
      soldCount: summary.soldCount,
      soldOffSaleCount: summary.soldOffSaleCount,
      soldWithFxCount: summary.soldWithFxCount,
      avgDaysToSell: summary.avgDaysToSell,
      avgSalePriceUsdCents: summary.avgSalePriceUsdCents,
      avgPurchaseCostUsdCents,
      avgProfitUsdCents: summary.avgProfitUsdCents,
      totalSalePriceUsdCents,
      totalNetReceivedUsdCents,
      totalPurchaseCostUsdCents,
      totalProfitUsdCents,
      marginPercent: computeMarginPercent(totalProfitUsdCents, totalPurchaseCostUsdCents),
      approx: {
        avgSalePrice: approx(summary.avgSalePriceUsdCents),
        avgPurchaseCost: approx(avgPurchaseCostUsdCents),
        avgProfit: approx(summary.avgProfitUsdCents),
        totalProfit: approx(totalProfitUsdCents),
      },
      history: statsIndex.get(key) ?? null,
    });
  }
  return groups;
}

// Ordena sem mutar: nulos sempre no fim (nos dois sentidos); empate por soldCount desc, nome normalizado asc e key asc.
function sortSalesStatsGroups(groups, sortBy = 'soldCount', order = 'desc') {
  const field = SORT_FIELDS[sortBy] ?? SORT_FIELDS.soldCount;
  const dir = order === 'asc' ? 1 : -1;
  const tieBreak = (a, b) => {
    if (a.soldCount !== b.soldCount) return b.soldCount - a.soldCount;
    const na = normalizeName(a.name);
    const nb = normalizeName(b.name);
    if (na !== nb) return na < nb ? -1 : 1;
    if (a.key === b.key) return 0;
    return a.key < b.key ? -1 : 1;
  };
  return [...groups].sort((a, b) => {
    const va = a[field];
    const vb = b[field];
    if (isNil(va) && !isNil(vb)) return 1;
    if (!isNil(va) && isNil(vb)) return -1;
    if (!isNil(va) && va !== vb) return (va - vb) * dir;
    return tieBreak(a, b);
  });
}

module.exports = { SALES_STATS_SORT_KEYS, computeMarginPercent, buildSalesStatsGroups, sortSalesStatsGroups };
