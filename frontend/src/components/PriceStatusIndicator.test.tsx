// @vitest-environment jsdom
import '@/test/setupDom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { renderUi } from '@/test/renderUi';
import type { MarketValueSummary } from '@/types/api';
import PriceStatusIndicator from './PriceStatusIndicator';

const state: { summary: Partial<MarketValueSummary> | null } = { summary: null };
vi.mock('./useMarketSummary', () => ({ useMarketSummary: () => ({ summary: state.summary, refreshing: false }) }));

afterEach(cleanup);

const NOT_CONFIGURED = /Set up the CSFloat key/;

// v2.0.1 (B4): no Inventário, o aviso "sem chave" repetia o botão "Importar automaticamente", que já leva à configuração.
describe('PriceStatusIndicator: hideNotConfigured', () => {
  beforeEach(() => {
    state.summary = { configured: false, inProgress: false, lastRefreshAt: null, lastRun: null, totals: { unitCount: 3 } as MarketValueSummary['totals'] };
  });

  test('sem a prop, mostra o aviso e o link para configurar', () => {
    renderUi(<PriceStatusIndicator />);
    expect(screen.getByText(NOT_CONFIGURED)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set up' })).toHaveAttribute('href', expect.stringMatching(/\/settings\/?#csfloat$/));
  });

  test('com a prop, o aviso de chave não aparece', () => {
    renderUi(<PriceStatusIndicator hideNotConfigured />);
    expect(screen.queryByText(NOT_CONFIGURED)).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('com a prop, os outros estados continuam (ex.: preços nunca buscados)', () => {
    state.summary = { ...state.summary, configured: true };
    renderUi(<PriceStatusIndicator hideNotConfigured />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
