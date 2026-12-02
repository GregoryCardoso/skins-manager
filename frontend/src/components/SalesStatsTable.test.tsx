// @vitest-environment jsdom
import '@/test/setupDom';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { formatMargin } from '@/lib/salesStatsColumns';
import { makeStatsGroup } from '@/lib/statsFixtures';
import { renderUi } from '@/test/renderUi';
import type { SalesStatsGroup } from '@/types/api';
import SalesStatsHistoryDialog from './SalesStatsHistoryDialog';
import SalesStatsTable, { type SalesStatsTableProps } from './SalesStatsTable';

afterEach(cleanup);

function props(groups: SalesStatsGroup[], extra: Partial<SalesStatsTableProps> = {}): SalesStatsTableProps {
  return { groups, approxCurrency: 'EUR', sort: 'soldCount', order: 'desc', onSortChange: vi.fn(), onOpen: vi.fn(), ...extra };
}

describe('SalesStatsTable', () => {
  test('mostra as colunas, os valores em US$ com "≈" na moeda de conversão e a margem', () => {
    renderUi(<SalesStatsTable {...props([makeStatsGroup()])} />);
    const headers = screen.getAllByRole('columnheader').map((th) => th.getAttribute('aria-label') ?? th.textContent?.trim());
    expect(headers).toEqual(expect.arrayContaining([
      'Item', 'Sold', 'Avg. time to sell', 'Avg. sale price', 'Avg. cost (sold)', 'Avg. profit', 'Total profit', 'Margin',
    ]));
    const row = screen.getByText('AK-47 | Redline').closest('tr') as HTMLElement;
    expect(within(row).getByText('FT')).toBeInTheDocument();
    expect(within(row).getByText('3')).toBeInTheDocument();
    expect(within(row).getByText('$13.00')).toBeInTheDocument();
    expect(within(row).getByText(/\+\$7\.50/)).toBeInTheDocument();
    expect(within(row).getAllByText(/^≈ €/).length).toBeGreaterThanOrEqual(4);
    expect(within(row).getByText('25.0%')).toBeInTheDocument();
    expect(within(row).getByText('6.5 days')).toBeInTheDocument();
  });

  test('margem nula (custo 0) mostra "—"; formatMargin segue o idioma', () => {
    renderUi(<SalesStatsTable {...props([makeStatsGroup({ marginPercent: null, totalPurchaseCostUsdCents: 0 })])} />);
    const row = screen.getByText('AK-47 | Redline').closest('tr') as HTMLElement;
    expect(within(row).getAllByText('—').length).toBeGreaterThan(0);
    expect(formatMargin(null, 'en', '—')).toBe('—');
    expect(formatMargin(-12.5, 'en', '—')).toBe('-12.5%');
    expect(formatMargin(12.5, 'pt-BR', '—')).toBe('12,5%');
  });

  test('tempo médio nulo: "—" com a dica; parte do holding mostra "N do holding (sem giro)"', async () => {
    const user = userEvent.setup();
    renderUi(<SalesStatsTable {...props([makeStatsGroup({ avgDaysToSell: null, soldOffSaleCount: 3, marginPercent: 10 })])} />);
    const row = screen.getByText('AK-47 | Redline').closest('tr') as HTMLElement;
    const none = within(row).getAllByText('—')[0];
    expect(none).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: /Help: Avg\. time to sell/ }));
    expect(await screen.findByText('Sold from holding (no turnover)')).toBeInTheDocument();
    cleanup();
    renderUi(<SalesStatsTable {...props([makeStatsGroup({ avgDaysToSell: 4, soldOffSaleCount: 2 })])} />);
    expect(screen.getByText('2 from holding (no turnover)')).toBeInTheDocument();
  });

  test('cotação gravada: valores com "≈" e a dica diz quantas vendas usaram', async () => {
    const user = userEvent.setup();
    renderUi(<SalesStatsTable {...props([makeStatsGroup({ soldWithFxCount: 2 })])} />);
    const row = screen.getByText('AK-47 | Redline').closest('tr') as HTMLElement;
    expect(within(row).getByText('≈ $13.00')).toBeInTheDocument();
    // Uma dica de cotação por linha: `getByRole` falha se houver mais de uma.
    const tip = within(row).getByRole('button', { name: 'Help: Recorded exchange rate' });
    await user.click(tip);
    expect(await screen.findByText('Sales with a recorded exchange rate: 2 of 3')).toBeInTheDocument();
  });

  test('o cabeçalho do lucro total explica que ele usa o líquido recebido', async () => {
    const user = userEvent.setup();
    renderUi(<SalesStatsTable {...props([makeStatsGroup()])} />);
    await user.click(screen.getByRole('button', { name: 'Help: Total profit' }));
    expect(await screen.findByText(/net received \(after the sale fee\)/)).toBeInTheDocument();
  });

  test('ordenação pelos cabeçalhos: aria-sort e primeiro sentido por coluna; teclado funciona', async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    renderUi(<SalesStatsTable {...props([makeStatsGroup()], { onSortChange })} />);
    expect(screen.getByRole('columnheader', { name: /Sold/ })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('columnheader', { name: /Margin/ })).toHaveAttribute('aria-sort', 'none');
    await user.click(screen.getByRole('button', { name: 'Sold' }));
    expect(onSortChange).toHaveBeenLastCalledWith('soldCount', 'asc');
    await user.click(screen.getByRole('button', { name: 'Margin' }));
    expect(onSortChange).toHaveBeenLastCalledWith('margin', 'desc');
    await user.click(screen.getByRole('button', { name: 'Avg. time to sell' }));
    expect(onSortChange).toHaveBeenLastCalledWith('avgDaysToSell', 'asc');
    screen.getByRole('button', { name: 'Total profit' }).focus();
    await user.keyboard('{Enter}');
    expect(onSortChange).toHaveBeenLastCalledWith('totalProfit', 'desc');
  });

  test('clicar na linha, ou Enter e Espaço no nome, abre o histórico; clicar numa dica não abre', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const group = makeStatsGroup();
    renderUi(<SalesStatsTable {...props([group], { onOpen })} />);
    const row = screen.getByText('AK-47 | Redline').closest('tr') as HTMLElement;
    await user.click(within(row).getByText('3'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenLastCalledWith(group);
    const button = screen.getByRole('button', { name: 'Open the history of AK-47 | Redline' });
    button.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onOpen).toHaveBeenCalledTimes(3);
    await user.click(screen.getByRole('button', { name: 'Help: Total profit' }));
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  test('abrir uma dica de dentro da linha (gatilho ou texto do balão, que sobe pelo portal) não abre o histórico', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    renderUi(<SalesStatsTable {...props([makeStatsGroup({ soldWithFxCount: 2, avgDaysToSell: null })], { onOpen })} />);
    const row = screen.getByText('AK-47 | Redline').closest('tr') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Help: Recorded exchange rate' }));
    const fxText = await screen.findByText('Sales with a recorded exchange rate: 2 of 3');
    await user.click(fxText);
    expect(onOpen).not.toHaveBeenCalled();
    await user.click(within(row).getByRole('button', { name: /Help: Avg\. time to sell/ }));
    const noTurnover = await screen.findByText('Sold from holding (no turnover)');
    await user.click(noTurnover);
    expect(onOpen).not.toHaveBeenCalled();
  });

  test('carregando mostra o esqueleto e vazio mostra o conteúdo recebido', () => {
    const { container } = renderUi(<SalesStatsTable {...props([], { loading: true })} />);
    expect(container.querySelectorAll('tr').length).toBeGreaterThan(3);
    cleanup();
    renderUi(<SalesStatsTable {...props([], { empty: <p>Nada aqui</p> })} />);
    expect(screen.getByText('Nada aqui')).toBeInTheDocument();
  });
});

describe('SalesStatsHistoryDialog', () => {
  test('mostra o histórico de todo o período e de todas as lojas, com a frase visível', () => {
    renderUi(<SalesStatsHistoryDialog group={makeStatsGroup()} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'History: AK-47 | Redline' })).toBeInTheDocument();
    expect(screen.getByText('All time and all stores, regardless of the filters.')).toBeInTheDocument();
    expect(screen.getByText('Units sold')).toBeInTheDocument();
  });

  test('sem histórico mostra o aviso de sem vendas e fecha pelo botão', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderUi(<SalesStatsHistoryDialog group={makeStatsGroup({ history: null })} onClose={onClose} />);
    expect(screen.getByText('All time and all stores, regardless of the filters.')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    expect(onClose).toHaveBeenCalled();
  });
});
