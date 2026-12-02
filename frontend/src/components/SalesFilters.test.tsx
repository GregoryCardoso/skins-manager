// @vitest-environment jsdom
import '@/test/setupDom';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_SALES_FILTERS } from '@/lib/salesQuery';
import { DEFAULT_STATS_FILTERS } from '@/lib/statsQuery';
import { STORES } from '@/lib/testFixtures';
import { renderUi } from '@/test/renderUi';
import SalesFilters from './SalesFilters';

afterEach(cleanup);

const handlers = () => ({ onChange: vi.fn(), onClear: vi.fn(), onRefresh: vi.fn() });

describe('SalesFilters', () => {
  test('sem showSort mostra o seletor de ordenação da lista (como antes)', () => {
    renderUi(<SalesFilters filters={DEFAULT_SALES_FILTERS} stores={STORES} loading={false} {...handlers()} />);
    expect(screen.getByRole('combobox', { name: 'Sort by' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeInTheDocument();
  });

  test('com showSort={false} não mostra o seletor de ordenação', () => {
    renderUi(<SalesFilters filters={DEFAULT_STATS_FILTERS} stores={STORES} loading={false} showSort={false} {...handlers()} />);
    expect(screen.queryByRole('combobox', { name: 'Sort by' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Sale store' })).toBeInTheDocument();
  });

  test('o personalizado mostra as datas e as mudanças preservam os campos extras (ordenação das estatísticas)', () => {
    const h = handlers();
    const filters = { ...DEFAULT_STATS_FILTERS, period: 'CUSTOM' as const, sort: 'margin' as const, order: 'asc' as const };
    renderUi(<SalesFilters filters={filters} stores={STORES} loading={false} showSort={false} {...h} />);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-03-01' } });
    expect(h.onChange).toHaveBeenCalledWith({ ...filters, from: '2026-03-01', to: null });
  });

  test('"Limpar filtros" só aparece com recorte ativo', () => {
    const h = handlers();
    renderUi(<SalesFilters filters={DEFAULT_STATS_FILTERS} stores={STORES} loading={false} showSort={false} {...h} />);
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
    cleanup();
    renderUi(<SalesFilters filters={{ ...DEFAULT_STATS_FILTERS, storeId: 1 }} stores={STORES} loading={false} showSort={false} {...h} />);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });
});
