// Fixtures dos testes das Estatísticas (14.2). Não é arquivo de teste nem entra no app.
import type { ItemStats, SalesStats, SalesStatsGroup } from '@/types/api';

export const HISTORY: ItemStats = {
  unitCount: 4, consumedCount: 0, lossCount: 0, lossUsdCents: 0, soldWithFxCount: 0, soldCount: 3, soldOffSaleCount: 0,
  avgDaysToSell: 6.5, avgPurchaseCostUsdCents: 900, avgSalePriceUsdCents: 1300, avgProfitUsdCents: 250,
};

export function makeStatsGroup(overrides: Partial<SalesStatsGroup> = {}): SalesStatsGroup {
  return {
    key: 'ak-47 | redline|SKIN|NORMAL|FT|',
    name: 'AK-47 | Redline',
    category: 'SKIN',
    variant: 'NORMAL',
    exterior: 'FT',
    phase: null,
    catalog: {
      id: 'skin-ak-redline', name: 'AK-47 | Redline', localizedName: null, imageUrl: null,
      minFloat: 0.1, maxFloat: 0.7, hasStattrak: true, hasSouvenir: false, phase: null,
    },
    soldCount: 3, soldOffSaleCount: 0, soldWithFxCount: 0, avgDaysToSell: 6.5,
    avgSalePriceUsdCents: 1300, avgPurchaseCostUsdCents: 1000, avgProfitUsdCents: 250,
    totalSalePriceUsdCents: 3900, totalNetReceivedUsdCents: 3750, totalPurchaseCostUsdCents: 3000, totalProfitUsdCents: 750,
    marginPercent: 25,
    approx: { avgSalePrice: 7000, avgPurchaseCost: 5400, avgProfit: 1350, totalProfit: 4050 },
    history: HISTORY,
    ...overrides,
  };
}

export function makeStats(groups: SalesStatsGroup[], overrides: Partial<SalesStats> = {}): SalesStats {
  const sold = groups.reduce((acc, g) => acc + g.soldCount, 0);
  return {
    groups,
    summary: {
      count: sold, totalSalePriceUsdCents: 3900, totalNetReceivedUsdCents: 3750, totalPurchaseCostUsdCents: 3000, totalProfitUsdCents: 750,
      avgTurnaroundDays: 6.5, soldWithFxCount: 0, approxCurrency: 'EUR', approx: { totalSalePrice: 21000, totalNetReceived: 20000, totalProfit: 4050 },
    },
    meta: {
      groupCount: groups.length, soldCount: sold, sortBy: 'soldCount', order: 'desc', saleStoreId: null, soldFrom: null, soldTo: null,
      approxCurrency: 'EUR', generatedAt: '2026-12-02T00:00:00.000Z',
    },
    ...overrides,
  };
}
