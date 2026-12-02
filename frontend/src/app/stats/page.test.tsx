// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { HISTORY, makeStats, makeStatsGroup } from '@/lib/statsFixtures';
import { STORES } from '@/lib/testFixtures';
import { renderUi } from '@/test/renderUi';

const api = vi.hoisted(() => ({
  listSalesStats: vi.fn(),
  listStores: vi.fn(),
  getSettings: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
const nav = vi.hoisted(() => ({ query: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/stats',
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ inventoryDensity: 'COMPACT' }) }));

import StatsPage from './page';

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return { client, ...renderUi(<StatsPage />, { client, withToast: true }) };
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  nav.replace.mockReset();
  api.listStores.mockResolvedValue(STORES);
  api.listSalesStats.mockResolvedValue(makeStats([makeStatsGroup(), makeStatsGroup({ key: 'k2', name: 'AWP | Asiimov', catalog: null, soldCount: 1, marginPercent: null })]));
  api.getSettings.mockResolvedValue({});
  nav.query = '';
});
afterEach(cleanup);

describe('página Estatísticas', () => {
  test('mostra o título, a contagem, o resumo das vendas e a tabela, sem o seletor de ordenação da lista', async () => {
    renderPage();
    expect(await screen.findByText('AK-47 | Redline')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Statistics' })).toBeInTheDocument();
    expect(screen.getByText('2 items · 4 sales')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Period summary' })).toBeInTheDocument();
    expect(screen.getByText('AWP | Asiimov')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Sort by' })).not.toBeInTheDocument();
    expect(api.listSalesStats).toHaveBeenCalledWith({ sortBy: 'soldCount', order: 'desc' }, expect.anything());
  });

  test('os filtros e a ordenação vêm da URL e viram a consulta da API', async () => {
    nav.query = 'store=2&period=CUSTOM&from=2026-01-05&to=2026-02-01&sort=margin&order=asc';
    renderPage();
    await screen.findByText('AK-47 | Redline');
    expect(api.listSalesStats).toHaveBeenCalledWith(
      { sortBy: 'margin', order: 'asc', saleStoreId: 2, soldFrom: '2026-01-05', soldTo: '2026-02-01' },
      expect.anything(),
    );
    expect(screen.getByRole('columnheader', { name: /Margin/ })).toHaveAttribute('aria-sort', 'ascending');
  });

  test('não usa os filtros nem a consulta da página de vendas', async () => {
    renderPage();
    await screen.findByText('AK-47 | Redline');
    expect(api.listSalesStats.mock.calls[0][0]).toEqual({ sortBy: 'soldCount', order: 'desc' });
  });

  test('clicar num cabeçalho grava sort e order na URL', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('AK-47 | Redline');
    await user.click(screen.getByRole('button', { name: 'Total profit' }));
    expect(nav.replace).toHaveBeenLastCalledWith('/stats?sort=totalProfit&order=desc', { scroll: false });
    await user.click(screen.getByRole('button', { name: 'Sold' }));
    expect(nav.replace).toHaveBeenLastCalledWith('/stats?order=asc', { scroll: false });
  });

  test('trocar o período grava na URL e mantém a ordenação', async () => {
    nav.query = 'sort=avgProfit&order=desc';
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('AK-47 | Redline');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Period' }), 'Last 7 days');
    expect(nav.replace).toHaveBeenLastCalledWith('/stats?period=LAST_7&sort=avgProfit&order=desc', { scroll: false });
  });

  test('clicar na linha abre o histórico de todo o período e de todas as lojas', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Open the history of AK-47 | Redline' }));
    expect(await screen.findByRole('dialog', { name: 'History: AK-47 | Redline' })).toBeInTheDocument();
    expect(screen.getByText('All time and all stores, regardless of the filters.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('o diálogo acompanha os dados atuais (invalidação) e fecha se o grupo some', async () => {
    const user = userEvent.setup();
    const { client } = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Open the history of AK-47 | Redline' }));
    const dialog = await screen.findByRole('dialog', { name: 'History: AK-47 | Redline' });
    expect(within(dialog).getByText('Units sold')).toBeInTheDocument();
    api.listSalesStats.mockResolvedValue(makeStats([makeStatsGroup({ history: { ...HISTORY, soldCount: 7, unitCount: 9 } })]));
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByText('7')).toBeInTheDocument());
    api.listSalesStats.mockResolvedValue(makeStats([makeStatsGroup({ key: 'k2', name: 'AWP | Asiimov', catalog: null })]));
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('sem vendas e sem filtros mostra o vazio simples; com filtros, o vazio com "Limpar filtros" que mantém a ordenação', async () => {
    api.listSalesStats.mockResolvedValue(makeStats([]));
    const first = renderPage();
    expect(await screen.findByText('No sales to analyze')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
    first.unmount();

    nav.query = 'store=1&sort=margin&order=asc';
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('No sales match')).toBeInTheDocument();
    const clear = screen.getAllByRole('button', { name: 'Clear filters' });
    await user.click(clear[clear.length - 1]);
    expect(nav.replace).toHaveBeenLastCalledWith('/stats?sort=margin&order=asc', { scroll: false });
  });

  test('erro mostra a mensagem e "Tentar de novo" busca outra vez', async () => {
    const user = userEvent.setup();
    api.listSalesStats.mockRejectedValueOnce(new Error('falhou'));
    renderPage();
    expect(await screen.findByText(/Could not load the statistics/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('AK-47 | Redline')).toBeInTheDocument();
  });

  test('a invalidação das vendas recarrega as estatísticas (chave sob o prefixo sales)', async () => {
    const { client } = renderPage();
    await screen.findByText('AK-47 | Redline');
    expect(client.getQueryCache().findAll({ queryKey: ['sales', 'stats'] })).toHaveLength(1);
    api.listSalesStats.mockResolvedValue(makeStats([makeStatsGroup({ name: 'M4A4 | Howl', key: 'howl' })]));
    await client.invalidateQueries({ queryKey: ['sales'] });
    expect(await screen.findByText('M4A4 | Howl')).toBeInTheDocument();
  });
});
