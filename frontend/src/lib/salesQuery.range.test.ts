import { describe, expect, test } from 'vitest';
import {
  DEFAULT_SALES_FILTERS, DEFAULT_SALES_RANGE, hasActiveSalesRange, parseSalesFilters, parseSalesRange, toSalesApiQuery, toSalesRangeApiQuery,
  toSalesSearchString, writeSalesRange, type SalesRangeFilters,
} from './salesQuery';

const NOW = new Date('2026-11-19T15:00:00.000Z');
const range = (qs: string) => parseSalesRange(new URLSearchParams(qs));

describe('recorte de vendas (loja e período) compartilhado com as Estatísticas', () => {
  test('parseSalesRange: padrão, válidos e inválidos', () => {
    expect(range('')).toEqual(DEFAULT_SALES_RANGE);
    expect(range('store=2&period=LAST_90')).toEqual({ storeId: 2, period: 'LAST_90', from: null, to: null });
    expect(range('store=0&period=X')).toEqual(DEFAULT_SALES_RANGE);
    expect(range('period=CUSTOM&from=2026-05-02&to=2026-05-01').period).toBe('ALL');
  });

  test('writeSalesRange só grava o que difere do padrão; as datas só no personalizado', () => {
    const params = new URLSearchParams();
    writeSalesRange(params, DEFAULT_SALES_RANGE);
    expect(params.toString()).toBe('');
    const custom: SalesRangeFilters = { storeId: 4, period: 'CUSTOM', from: '2026-01-01', to: '2026-01-31' };
    writeSalesRange(params, custom);
    expect(params.toString()).toBe('store=4&period=CUSTOM&from=2026-01-01&to=2026-01-31');
    const preset = new URLSearchParams();
    writeSalesRange(preset, { storeId: null, period: 'LAST_7', from: '2026-01-01', to: null });
    expect(preset.toString()).toBe('period=LAST_7');
  });

  test('toSalesRangeApiQuery e hasActiveSalesRange', () => {
    expect(toSalesRangeApiQuery(DEFAULT_SALES_RANGE, NOW)).toEqual({});
    expect(toSalesRangeApiQuery({ storeId: 1, period: 'LAST_7', from: null, to: null }, NOW)).toEqual({
      saleStoreId: 1, soldFrom: '2026-11-13', soldTo: '2026-11-19',
    });
    expect(hasActiveSalesRange(DEFAULT_SALES_RANGE)).toBe(false);
    expect(hasActiveSalesRange({ ...DEFAULT_SALES_RANGE, period: 'LAST_7' })).toBe(true);
  });

  test('regressão: os filtros da lista de vendas são os mesmos de antes da extração', () => {
    const filters = { ...DEFAULT_SALES_FILTERS, storeId: 2, period: 'LAST_30' as const, sort: 'turnaround' as const, order: 'asc' as const };
    expect(toSalesSearchString(filters)).toBe('store=2&period=LAST_30&sort=turnaround&order=asc');
    expect(parseSalesFilters(new URLSearchParams('store=2&period=LAST_30&sort=turnaround&order=asc'))).toEqual(filters);
    expect(toSalesApiQuery(filters, NOW)).toEqual({ sortBy: 'turnaround', order: 'asc', saleStoreId: 2, soldFrom: '2026-10-21', soldTo: '2026-11-19' });
  });
});
