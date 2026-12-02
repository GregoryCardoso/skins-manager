import { describe, expect, test } from 'vitest';
import {
  DEFAULT_STATS_FILTERS, STATS_SORT_KEYS, clearStatsRange, hasActiveStatsFilters, parseStatsFilters, toStatsApiQuery, toStatsSearchString,
  type StatsFilters,
} from './statsQuery';

const parse = (qs: string) => parseStatsFilters(new URLSearchParams(qs));
const NOW = new Date('2026-11-19T15:00:00.000Z');

describe('statsQuery', () => {
  test('padrão: quantidade vendida, decrescente, todo o período, todas as lojas, e nada na URL', () => {
    expect(parse('')).toEqual(DEFAULT_STATS_FILTERS);
    expect(DEFAULT_STATS_FILTERS).toMatchObject({ sort: 'soldCount', order: 'desc', period: 'ALL', storeId: null });
    expect(toStatsSearchString(DEFAULT_STATS_FILTERS)).toBe('');
  });

  test('ida e volta, com todas as chaves de ordenação', () => {
    for (const sort of STATS_SORT_KEYS) {
      for (const order of ['asc', 'desc'] as const) {
        const filters: StatsFilters = { ...DEFAULT_STATS_FILTERS, storeId: 3, period: 'LAST_30', sort, order };
        expect(parse(toStatsSearchString(filters))).toEqual(filters);
      }
    }
    const custom: StatsFilters = { ...DEFAULT_STATS_FILTERS, period: 'CUSTOM', from: '2026-01-05', to: '2026-02-01', sort: 'margin', order: 'asc' };
    expect(toStatsSearchString(custom)).toBe('period=CUSTOM&from=2026-01-05&to=2026-02-01&sort=margin&order=asc');
    expect(parse(toStatsSearchString(custom))).toEqual(custom);
  });

  test('só o que difere do padrão vai para a URL; soldCount crescente é preservado', () => {
    expect(toStatsSearchString({ ...DEFAULT_STATS_FILTERS, order: 'asc' })).toBe('order=asc');
    expect(toStatsSearchString({ ...DEFAULT_STATS_FILTERS, sort: 'totalProfit' })).toBe('sort=totalProfit&order=desc');
  });

  test('valores inválidos voltam ao padrão', () => {
    expect(parse('store=abc&period=XYZ&sort=soldAt&order=up')).toEqual(DEFAULT_STATS_FILTERS);
    expect(parse('sort=turnaround').sort).toBe('soldCount');
    expect(parse('period=CUSTOM&from=2026-05-02&to=2026-05-01')).toMatchObject({ period: 'ALL', from: null, to: null });
    expect(parse('period=CUSTOM&from=2026-02-30')).toMatchObject({ period: 'CUSTOM', from: null });
  });

  test('toStatsApiQuery: presets, personalizado, loja e ordenação', () => {
    expect(toStatsApiQuery(DEFAULT_STATS_FILTERS, NOW)).toEqual({ sortBy: 'soldCount', order: 'desc' });
    expect(toStatsApiQuery({ ...DEFAULT_STATS_FILTERS, storeId: 2, period: 'LAST_7', sort: 'margin', order: 'asc' }, NOW)).toEqual({
      sortBy: 'margin', order: 'asc', saleStoreId: 2, soldFrom: '2026-11-13', soldTo: '2026-11-19',
    });
    expect(toStatsApiQuery({ ...DEFAULT_STATS_FILTERS, period: 'CUSTOM', from: '2026-01-05', to: null }, NOW)).toEqual({
      sortBy: 'soldCount', order: 'desc', soldFrom: '2026-01-05',
    });
  });

  test('limpar filtros zera período e loja e mantém a ordenação', () => {
    const filters: StatsFilters = { ...DEFAULT_STATS_FILTERS, storeId: 2, period: 'THIS_YEAR', sort: 'avgProfit', order: 'asc' };
    expect(hasActiveStatsFilters(filters)).toBe(true);
    const cleared = clearStatsRange(filters);
    expect(cleared).toEqual({ ...DEFAULT_STATS_FILTERS, sort: 'avgProfit', order: 'asc' });
    expect(hasActiveStatsFilters(cleared)).toBe(false);
  });
});
