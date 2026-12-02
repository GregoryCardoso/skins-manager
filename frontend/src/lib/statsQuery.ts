// Filtros da página Estatísticas (14.2, D383, D388): o recorte de vendas (loja e período, o mesmo da página Vendas) mais a ordenação
// pelos cabeçalhos. Ficam só na URL de `/stats/` e não são lembrados.
import type { SalesQuery, SalesStatsQuery, SalesStatsSortBy } from '@/types/api';
import {
  DEFAULT_SALES_RANGE, hasActiveSalesRange, parseSalesRange, toSalesRangeApiQuery, writeSalesRange,
  type SalesOrder, type SalesRangeFilters,
} from './salesQuery';

export const STATS_SORT_KEYS: readonly SalesStatsSortBy[] = [
  'soldCount', 'avgDaysToSell', 'avgSalePrice', 'avgPurchaseCost', 'avgProfit', 'totalProfit', 'margin',
];

export interface StatsFilters extends SalesRangeFilters {
  sort: SalesStatsSortBy;
  order: SalesOrder;
}

// Padrão (2.11): quantidade vendida, decrescente.
export const DEFAULT_STATS_FILTERS: StatsFilters = { ...DEFAULT_SALES_RANGE, sort: 'soldCount', order: 'desc' };

interface ParamsReader {
  get(name: string): string | null;
}

// URL -> filtros. Valores inválidos voltam ao padrão.
export function parseStatsFilters(params: ParamsReader): StatsFilters {
  const sort = params.get('sort');
  const order = params.get('order');
  return {
    ...DEFAULT_STATS_FILTERS,
    ...parseSalesRange(params),
    sort: STATS_SORT_KEYS.includes(sort as SalesStatsSortBy) ? (sort as SalesStatsSortBy) : DEFAULT_STATS_FILTERS.sort,
    order: order === 'asc' || order === 'desc' ? order : DEFAULT_STATS_FILTERS.order,
  };
}

// Filtros -> query string (só o que difere do padrão; sem "?").
export function toStatsSearchString(filters: StatsFilters): string {
  const params = new URLSearchParams();
  writeSalesRange(params, filters);
  if (filters.sort !== DEFAULT_STATS_FILTERS.sort) params.set('sort', filters.sort);
  if (filters.sort !== DEFAULT_STATS_FILTERS.sort || filters.order !== DEFAULT_STATS_FILTERS.order) params.set('order', filters.order);
  return params.toString();
}

// Filtros -> consulta da API. `now` fixa o "hoje" dos presets.
export function toStatsApiQuery(filters: StatsFilters, now: Date): SalesStatsQuery {
  const range: Pick<SalesQuery, 'saleStoreId' | 'soldFrom' | 'soldTo'> = toSalesRangeApiQuery(filters, now);
  return { sortBy: filters.sort, order: filters.order, ...range };
}

export const hasActiveStatsFilters = (filters: StatsFilters): boolean => hasActiveSalesRange(filters);

// "Limpar filtros": zera período e loja e mantém a ordenação.
export function clearStatsRange(filters: StatsFilters): StatsFilters {
  return { ...DEFAULT_STATS_FILTERS, sort: filters.sort, order: filters.order };
}
