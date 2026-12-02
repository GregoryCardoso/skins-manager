'use strict';

const { buildSalesStatsGroups, sortSalesStatsGroups, computeMarginPercent, SALES_STATS_SORT_KEYS } = require('../../src/services/salesStatsService');
const { computeStats, computeSalesSummary, summarizeSoldUnits, buildStatsIndex } = require('../../src/services/itemStatsService');
const { filterSoldInPeriod } = require('../../src/services/inventoryAgingService');

const ACQ = '2026-10-01T12:00:00.000Z';
const base = { name: 'AK-47 | Redline', category: 'SKIN', variant: 'NORMAL', exterior: 'FT', phase: null, acquiredAt: ACQ };
let nextId = 1;
const stock = (cost, extra = {}) => ({
  id: nextId++, ...base, status: 'EM_ESTOQUE', purchasePriceCents: cost, purchaseCurrency: 'USD', fxRateAtPurchase: null, ...extra,
});
const sold = (cost, price, net, soldAt, extra = {}) => ({
  ...stock(cost), status: 'VENDIDO', salePriceCents: price, saleCurrency: 'USD', fxRateAtSale: null, netReceivedCents: net, soldAt, ...extra,
});

describe('computeMarginPercent', () => {
  test('lucro total / custo total, uma casa; negativa no prejuízo; nula com custo 0', () => {
    expect(computeMarginPercent(22, 100)).toBe(22);
    expect(computeMarginPercent(1, 3)).toBe(33.3);
    expect(computeMarginPercent(-25, 100)).toBe(-25);
    expect(computeMarginPercent(50, 0)).toBeNull();
  });
});

describe('summarizeSoldUnits', () => {
  test('lista vazia', () => {
    expect(summarizeSoldUnits([])).toEqual({
      soldCount: 0, soldOffSaleCount: 0, soldWithFxCount: 0, avgDaysToSell: null, avgSalePriceUsdCents: null, avgProfitUsdCents: null,
    });
  });

  test('o computeStats usa o mesmo resultado', () => {
    const items = [sold(100, 125, 122, '2026-10-05T12:00:00.000Z'), sold(100, 200, 195, '2026-10-11T12:00:00.000Z'), stock(300)];
    const s = summarizeSoldUnits(items.filter((i) => i.status === 'VENDIDO'));
    const stats = computeStats(items);
    for (const k of Object.keys(s)) expect(stats[k]).toEqual(s[k]);
    expect(stats.avgPurchaseCostUsdCents).toBe(167); // inclui o estoque (2.7)
  });
});

describe('buildSalesStatsGroups', () => {
  test('agrupa pela chave: variante, exterior e fase separam; nome com espaços e maiúsculas junta', () => {
    const items = [
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z'),
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z', { name: '  ak-47  |  REDLINE ' }),
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z', { variant: 'STATTRAK' }),
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z', { exterior: 'MW' }),
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z', { phase: 'Phase 1' }),
    ];
    const groups = buildSalesStatsGroups(items);
    expect(groups).toHaveLength(4);
    expect(groups[0].soldCount).toBe(2);
    expect(groups[0].name).toBe('AK-47 | Redline');
  });

  test('ignora unidades que não são VENDIDO', () => {
    expect(buildSalesStatsGroups([stock(100), stock(200)])).toEqual([]);
  });

  test('uma unidade CONSUMIDO da mesma chave nunca entra: nem contagem, nem totais, nem custo médio', () => {
    const vendida = sold(100, 125, 122, '2026-10-05T12:00:00.000Z');
    const consumida = { ...stock(900), status: 'CONSUMIDO', consumedAt: '2026-10-04T12:00:00.000Z' };
    const [sem] = buildSalesStatsGroups([vendida]);
    const [com, ...resto] = buildSalesStatsGroups([vendida, consumida]);
    expect(resto).toEqual([]);
    expect(com).toEqual(sem);
    expect(com.soldCount).toBe(1);
    expect(com.avgPurchaseCostUsdCents).toBe(100);
    expect(com.totalPurchaseCostUsdCents).toBe(100);
    // Só consumidas: nenhum grupo.
    expect(buildSalesStatsGroups([consumida])).toEqual([]);
  });

  test('custo médio só das vendidas, médias, totais e margem', () => {
    const items = [
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z'),
      sold(300, 400, 390, '2026-10-11T12:00:00.000Z'),
      stock(10000), // estoque da mesma chave: não entra
    ];
    const [g] = buildSalesStatsGroups(items);
    expect(g).toMatchObject({
      soldCount: 2,
      avgPurchaseCostUsdCents: 200,
      avgSalePriceUsdCents: 263,
      avgProfitUsdCents: 56,
      totalSalePriceUsdCents: 525,
      totalNetReceivedUsdCents: 512,
      totalPurchaseCostUsdCents: 400,
      totalProfitUsdCents: 112,
      marginPercent: 28,
    });
  });

  test('prejuízo: lucro e margem negativos', () => {
    const [g] = buildSalesStatsGroups([sold(200, 100, 95, '2026-10-05T12:00:00.000Z')]);
    expect(g.totalProfitUsdCents).toBe(-105);
    expect(g.marginPercent).toBe(-52.5);
  });

  test('GANHEI (custo 0): margem nula, lucro = líquido', () => {
    const [g] = buildSalesStatsGroups([sold(0, 100, 98, '2026-10-05T12:00:00.000Z', { acquisitionType: 'GANHEI' })]);
    expect(g.marginPercent).toBeNull();
    expect(g.totalProfitUsdCents).toBe(98);
    expect(g.avgPurchaseCostUsdCents).toBe(0);
  });

  test('tempo médio sem SEM_GIRO; nulo se todas forem SEM_GIRO, e a contagem continua', () => {
    const withTurn = sold(100, 125, 122, '2026-10-05T12:00:00.000Z'); // 4 dias
    const withTurn2 = sold(100, 125, 122, '2026-10-08T12:00:00.000Z'); // 7 dias
    const offSale = sold(100, 125, 122, '2026-12-01T12:00:00.000Z', { offSaleAt: '2026-10-02T12:00:00.000Z' });
    const [mixed] = buildSalesStatsGroups([withTurn, withTurn2, offSale]);
    expect(mixed).toMatchObject({ soldCount: 3, soldOffSaleCount: 1, avgDaysToSell: 5.5 });
    const [only] = buildSalesStatsGroups([offSale, { ...offSale, id: 999 }]);
    expect(only).toMatchObject({ soldCount: 2, soldOffSaleCount: 2, avgDaysToSell: null });
  });

  test('trade lock: o giro conta da liberação; volta à venda: de forSaleSince', () => {
    const locked = sold(100, 125, 122, '2026-10-20T12:00:00.000Z', { tradeUnlockAt: '2026-10-10T12:00:00.000Z' });
    expect(buildSalesStatsGroups([locked])[0].avgDaysToSell).toBe(10);
    const back = sold(100, 125, 122, '2026-10-20T12:00:00.000Z', { forSaleSince: '2026-10-18T12:00:00.000Z' });
    expect(buildSalesStatsGroups([back])[0].avgDaysToSell).toBe(2);
  });

  test('custo efetivo: usa o costIndex (componente aplicado)', () => {
    const item = sold(100, 300, 290, '2026-10-05T12:00:00.000Z');
    const costIndex = {
      inheritedUsdCents: () => 50,
      effectiveUsdCents: (i) => i.purchasePriceCents + 50,
    };
    const [g] = buildSalesStatsGroups([item], { costIndex });
    expect(g.avgPurchaseCostUsdCents).toBe(150);
    expect(g.totalPurchaseCostUsdCents).toBe(150);
    expect(g.totalProfitUsdCents).toBe(140);
  });

  test('cotação gravada: venda e compra em BRL, soldWithFxCount e conversão por venda', () => {
    const items = [
      sold(100, 540, 470, '2026-10-05T12:00:00.000Z', { saleCurrency: 'BRL', fxRateAtSale: 5.4 }), // 100 / 87
      sold(1000, 500, 490, '2026-10-05T12:00:00.000Z', { purchaseCurrency: 'BRL', fxRateAtPurchase: 5 }), // custo 200
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z'),
    ];
    const [g] = buildSalesStatsGroups(items, { fx: { displayCurrency: 'BRL', rates: { BRL: 5 } } });
    expect(g.soldWithFxCount).toBe(2);
    expect(g.totalNetReceivedUsdCents).toBe(87 + 490 + 122);
    expect(g.totalPurchaseCostUsdCents).toBe(100 + 200 + 100);
    expect(g.totalProfitUsdCents).toBe(699 - 400);
  });

  test('approx nulo sem cotação; catalog e history vêm dos índices', () => {
    const items = [sold(100, 125, 122, '2026-10-05T12:00:00.000Z', { catalogId: 'c1' })];
    const statsIndex = buildStatsIndex(items);
    const [g] = buildSalesStatsGroups(items, {
      catalogById: new Map([['c1', { id: 'c1', imageUrl: 'x' }]]), statsIndex, toCatalog: (e) => ({ id: e.id }),
    });
    expect(g.approx).toEqual({ avgSalePrice: null, avgPurchaseCost: null, avgProfit: null, totalProfit: null });
    expect(g.catalog).toEqual({ id: 'c1' });
    expect(g.history).toBe(statsIndex.get(g.key));
    expect(buildSalesStatsGroups(items)[0].catalog).toBeNull();
  });

  test('soma dos grupos bate com o computeSalesSummary do mesmo conjunto', () => {
    const items = [
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z'),
      sold(333, 541, 523, '2026-10-06T12:00:00.000Z', { exterior: 'MW' }),
      sold(0, 77, 75, '2026-10-07T12:00:00.000Z', { name: 'AWP | Asiimov' }),
      sold(1000, 500, 490, '2026-10-08T12:00:00.000Z', { name: 'AWP | Asiimov', purchaseCurrency: 'BRL', fxRateAtPurchase: 5.3 }),
    ];
    const groups = buildSalesStatsGroups(items);
    const summary = computeSalesSummary(items);
    const sum = (k) => groups.reduce((acc, g) => acc + g[k], 0);
    expect(sum('soldCount')).toBe(summary.count);
    expect(sum('totalProfitUsdCents')).toBe(summary.totalProfitUsdCents);
    expect(sum('totalSalePriceUsdCents')).toBe(summary.totalSalePriceUsdCents);
    expect(sum('totalPurchaseCostUsdCents')).toBe(summary.totalPurchaseCostUsdCents);
    expect(sum('soldWithFxCount')).toBe(summary.soldWithFxCount);
  });
});

describe('sortSalesStatsGroups', () => {
  const g = (name, extra) => ({
    key: `${name.toLowerCase()}|SKIN`, name, soldCount: 1, avgDaysToSell: 1, avgSalePriceUsdCents: 1, avgPurchaseCostUsdCents: 1,
    avgProfitUsdCents: 1, totalProfitUsdCents: 1, marginPercent: 1, ...extra,
  });
  const names = (list) => list.map((x) => x.name);

  test('cada chave, nos dois sentidos, com nulos sempre no fim', () => {
    const fields = {
      soldCount: 'soldCount', avgDaysToSell: 'avgDaysToSell', avgSalePrice: 'avgSalePriceUsdCents', avgPurchaseCost: 'avgPurchaseCostUsdCents',
      avgProfit: 'avgProfitUsdCents', totalProfit: 'totalProfitUsdCents', margin: 'marginPercent',
    };
    expect(Object.keys(fields)).toEqual(SALES_STATS_SORT_KEYS);
    for (const [sortBy, field] of Object.entries(fields)) {
      const list = [g('B', { [field]: 5 }), g('A', { [field]: 9 }), g('C', { [field]: null }), g('D', { [field]: 2 })];
      if (field === 'soldCount') list[2].soldCount = 1; // soldCount nunca é nulo
      const desc = names(sortSalesStatsGroups(list, sortBy, 'desc'));
      const asc = names(sortSalesStatsGroups(list, sortBy, 'asc'));
      if (field === 'soldCount') {
        expect(desc).toEqual(['A', 'B', 'D', 'C'].filter((n) => desc.includes(n)));
        continue;
      }
      expect(desc).toEqual(['A', 'B', 'D', 'C']);
      expect(asc).toEqual(['D', 'B', 'A', 'C']);
    }
  });

  test('padrão soldCount desc; empate por soldCount, nome normalizado e key; não muta', () => {
    const list = [g('b', { soldCount: 2 }), g('a', { soldCount: 2 }), g('Z', { soldCount: 5 }), g('A', { soldCount: 2, key: 'zzz' })];
    const copy = [...list];
    const sorted = sortSalesStatsGroups(list);
    expect(sorted.map((x) => `${x.name}:${x.key}`)).toEqual(['Z:z|SKIN', 'a:a|SKIN', 'A:zzz', 'b:b|SKIN']);
    expect(list).toEqual(copy);
    expect(sorted).not.toBe(list);
  });

  test('empate em outra chave cai no soldCount desc', () => {
    const list = [g('A', { avgProfitUsdCents: 10, soldCount: 1 }), g('B', { avgProfitUsdCents: 10, soldCount: 3 })];
    expect(names(sortSalesStatsGroups(list, 'avgProfit', 'asc'))).toEqual(['B', 'A']);
  });

  test('integração com o filtro de período: soma dos grupos = resumo do recorte', () => {
    const items = [
      sold(100, 125, 122, '2026-10-05T12:00:00.000Z'),
      sold(100, 125, 122, '2026-10-20T12:00:00.000Z'),
    ];
    const cut = filterSoldInPeriod(items, { soldFrom: '2026-10-10', soldTo: '2026-10-31' });
    const groups = buildSalesStatsGroups(cut);
    expect(groups.reduce((a, x) => a + x.soldCount, 0)).toBe(computeSalesSummary(cut).count);
  });
});
