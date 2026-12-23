// @vitest-environment jsdom
// QA 17.4: D440 e 2.2.4 pedem que o cartão da sugestão mostre o lucro sobre o custo ao lado da vantagem. Este teste FALHA enquanto o cartão
// não mostrar o lucro esperado (CraftSuggestionList.tsx, lista `stats`).
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeCandidate, makeCandidates, makeSimulation } from '@/lib/tradeUpFixtures';
import { renderUi } from '@/test/renderUi';
import { ApiRequestError } from '@/services/api';
import type { CraftDraft, CraftEvaluation, CraftInputView, CraftSuggestion, CraftSuggestions, CraftTotals, SavedCraft, SavedCraftSummary } from '@/types/api';

const api = vi.hoisted(() => ({
  getTradeUpCandidates: vi.fn(),
  getTradeUpSimulation: vi.fn(),
  listTradeUps: vi.fn(),
  listStores: vi.fn(),
  evaluateCraft: vi.fn(),
  fetchCraftPrices: vi.fn(),
  fetchSuggestionPrices: vi.fn(),
  getMarketValueSummary: vi.fn(),
  listCrafts: vi.fn(),
  getCraft: vi.fn(),
  createCraft: vi.fn(),
  updateCraft: vi.fn(),
  deleteCraft: vi.fn(),
  getCraftSuggestions: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));

import TradeUpsPage from './page';

const units = [makeCandidate({ id: 1, name: 'Skin 1' }), makeCandidate({ id: 2, name: 'Skin 2' })];
const totals = (over: Partial<CraftTotals> = {}): CraftTotals => ({
  costUsdCents: 1000, expectedNetUsdCents: 1500, expectedProfitUsdCents: 500, profitChance: 0.5,
  best: { outcomeKey: 'o', netUsdCents: 3000, profitUsdCents: 2000 }, worst: { outcomeKey: 'o', netUsdCents: 500, profitUsdCents: -500 },
  sellInputsUsdCents: 900, advantageUsdCents: 600, coveredProbability: 1, comparisonComplete: true, estimated: false, approxCurrency: 'BRL',
  approx: { cost: 5000, expectedNet: 7500, expectedProfit: 2500, sellInputs: 4500, advantage: 3000, bestProfit: 10000, worstProfit: -2500 },
  ...over,
});

const view = (n: number, over: Partial<CraftInputView> = {}): CraftInputView => ({
  inputKey: `i${n}`, source: 'STOCK', itemId: null, catalogId: 'c', name: 'Skin 1', localizedName: null, imageUrl: null, rarity: 'Classified',
  minFloat: 0, maxFloat: 1, variant: 'NORMAL', floatValue: 0.2, exterior: 'FT', tradeUnlockAt: null, saleState: 'FOR_SALE', unavailable: null,
  cost: { usdCents: 100, approxCents: null, estimated: false, origin: 'EFFECTIVE', native: null, pricedAt: null, isStale: false, missingReason: null },
  sale: null,
  ...over,
});

const evaluationFor = (draft: CraftDraft, over: Partial<CraftEvaluation> = {}): CraftEvaluation => ({
  status: 'PARTIAL', contractKind: 'STANDARD', requiredCount: 10, rarity: 'Classified', resultRarity: 'Covert', stattrak: false,
  averageNormalizedFloat: 0.2, groups: [], possibleFrom: null, saleStore: { id: 1, name: 'CSFloat', currency: 'USD', source: 'CSFLOAT' },
  inputs: draft.inputs.map((input, n) => (input.source === 'STOCK'
    ? view(n, { itemId: input.itemId, name: input.itemId === null ? input.name ?? null : `Skin ${input.itemId}`, unavailable: input.itemId === null ? 'DELETED' : null })
    : view(n, { source: 'CATALOG', name: 'M4A4 | Test', floatValue: input.floatValue }))),
  outcomes: [], totals: totals(), missing: [], missingPriceCount: 0, errors: [], warnings: [], hangingLost: [],
  ...over,
});

const savedCraft = (over: Partial<SavedCraft> = {}): SavedCraft => {
  const craft: CraftDraft = over.craft ?? {
    saleStoreId: null,
    inputs: [
      { source: 'STOCK', itemId: 2 },
      { source: 'STOCK', itemId: null, name: 'Gone skin', variant: 'NORMAL', floatValue: 0.1 },
      { source: 'CATALOG', catalogId: 'c', floatValue: 0.3, variant: 'NORMAL' },
      { source: 'CATALOG', catalogId: 'c', floatValue: 0.3, variant: 'NORMAL' },
    ],
    outcomePrices: [],
  };
  return {
    id: 7, name: 'My plan', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z', lostStoreNames: [],
    evaluation: evaluationFor(craft), ...over, craft,
  };
};
const summary = (over: Partial<SavedCraftSummary> = {}): SavedCraftSummary => ({
  id: 7, name: 'My plan', createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z', inputCount: 4, unavailableCount: 1,
  status: 'BLOCKED', totals: totals(), ...over,
});

const suggestion = (over: Partial<CraftSuggestion> = {}): CraftSuggestion => ({
  key: 'k1', contractKind: 'STANDARD', rarity: 'Classified', resultRarity: 'Covert', stattrak: false, itemIds: [1, 2],
  inputs: [{ itemId: 1, name: 'Skin 1', localizedName: null, imageUrl: null, floatValue: 0.2, exterior: 'FT', hanging: null }],
  groups: [{ kind: 'COLLECTION', id: 'x', name: 'Phoenix', inputCount: 10, probability: 1, outcomeCount: 2 }], outcomeCount: 2, totals: totals(), stalePriceAt: null, ...over,
});
const suggestions = (over: Partial<CraftSuggestions> = {}): CraftSuggestions => ({
  suggestions: [suggestion()], pendingPrices: [], nearMisses: [], excluded: { locked: 0, holding: 0, noFloat: 0, other: 0 }, unpriceableCount: 0,
  missingPriceCount: 0, truncated: false, blockedReason: null, saleStore: { id: 1, name: 'CSFloat', currency: 'USD', source: 'CSFLOAT' }, ...over,
});

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getTradeUpCandidates.mockResolvedValue(makeCandidates(units));
  api.getTradeUpSimulation.mockResolvedValue(makeSimulation());
  api.listTradeUps.mockResolvedValue({ contracts: [] });
  api.listStores.mockResolvedValue([{ id: 1, name: 'CSFloat', currency: 'USD', isActive: true, sellsHere: true }]);
  api.getMarketValueSummary.mockResolvedValue({ configured: true, inProgress: false });
  api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft)));
  api.listCrafts.mockResolvedValue({ crafts: [] });
  api.getCraftSuggestions.mockResolvedValue(suggestions());
});
afterEach(cleanup);

async function openTab(name = 'Test a craft') {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderUi(<TradeUpsPage />, { client, withToast: true });
  await screen.findByText('Skin 1');
  await user.click(screen.getByRole('tab', { name }));
  return user;
}
const add = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('button', { name: `Add ${name} to the craft` }));
const openSaved = async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole('button', { name: 'Open the craft My plan' }));

describe('sugestões (17.4, QA)', () => {
  test('o cartão mostra o lucro sobre o custo, além da comparação com vender', async () => {
    await openTab('Suggestions');
    const card = (await screen.findByText(/From Classified to Covert/)).closest('li') as HTMLElement;
    // Totais do cartão: custo US$ 10, valor esperado US$ 15, lucro US$ 5, vantagem US$ 6.
    expect(within(card).getByText('Expected profit')).toBeInTheDocument();
    expect(card).toHaveTextContent('$5.00');
  });
});
