// @vitest-environment jsdom
// Crafts salvos (17.3, D441), sugestões (17.4, D440) e o cartão das repetidas do catálogo.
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

describe('crafts salvos (17.3)', () => {
  test('salvar pede o nome, grava e passa a oferecer atualizar ou salvar como novo', async () => {
    api.createCraft.mockImplementation((name: string, craft: CraftDraft) => Promise.resolve(savedCraft({ name, craft })));
    api.updateCraft.mockImplementation((_id: number, name: string, craft: CraftDraft) => Promise.resolve(savedCraft({ name, craft })));
    const user = await openTab();
    await add(user, 'Skin 1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = screen.getByRole('dialog', { name: 'Save craft' });
    await user.click(within(dialog).getByRole('button', { name: 'Save craft' }));
    expect(within(dialog).getByText('Enter a name.')).toBeInTheDocument();
    expect(api.createCraft).not.toHaveBeenCalled();
    await user.type(within(dialog).getByRole('textbox', { name: 'Craft name' }), '  Reds  {Enter}');
    await waitFor(() => expect(api.createCraft).toHaveBeenCalledWith('Reds', { inputs: [{ source: 'STOCK', itemId: 1 }] }));
    expect(await screen.findByText('Editing saved craft: Reds')).toBeInTheDocument();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();

    await add(user, 'Skin 2');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('button', { name: 'Save as new' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Update this craft' }));
    await waitFor(() => expect(api.updateCraft).toHaveBeenCalledWith(7, 'Reds', expect.objectContaining({ inputs: expect.any(Array) })));
  });

  test('atualizar um craft excluído em outro lugar avisa e passa a salvar como novo', async () => {
    api.listCrafts.mockResolvedValue({ crafts: [summary()] });
    api.getCraft.mockResolvedValue(savedCraft());
    api.updateCraft.mockRejectedValue(new ApiRequestError('CRAFT_NOT_FOUND', '', 404));
    const user = await openTab();
    await openSaved(user);
    await screen.findByText('Editing saved craft: My plan');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Update this craft' }));
    expect(await screen.findByText('This saved craft no longer exists. Refresh the list.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update this craft' })).not.toBeInTheDocument();
  });

  test('abrir mostra o indisponível, junta as repetidas do catálogo e altera ou remove todas', async () => {
    api.listCrafts.mockResolvedValue({ crafts: [summary()] });
    api.getCraft.mockResolvedValue(savedCraft({ lostStoreNames: ['Old shop'] }));
    const user = await openTab();
    await openSaved(user);
    expect(await screen.findByText('Craft skins: 4 of 10')).toBeInTheDocument();
    expect(screen.getByText('Gone skin')).toBeInTheDocument();
    expect(screen.getByText('Remove this skin and pick another one in its place.')).toBeInTheDocument();
    expect(screen.getByText(/Old shop/)).toBeInTheDocument();
    expect(screen.getByText('×2')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('list', { name: 'Skins in the craft' }).children).toHaveLength(3));
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    // A excluída continua indo como retrato.
    expect(api.evaluateCraft.mock.calls.at(-1)?.[0].inputs[1]).toEqual({ source: 'STOCK', itemId: null, name: 'Gone skin', variant: 'NORMAL', floatValue: 0.2 });

    await user.click(screen.getByRole('button', { name: /Edit the float of M4A4 \| Test/ }));
    const field = screen.getByRole('textbox', { name: 'Float' });
    await user.clear(field);
    await user.type(field, '0.5{Enter}');
    await waitFor(() => expect(api.evaluateCraft.mock.calls.at(-1)?.[0].inputs.slice(2).map((i: { floatValue: number }) => i.floatValue)).toEqual([0.5, 0.5]));
    await user.click(screen.getByRole('button', { name: 'Remove all of M4A4 | Test' }));
    expect(await screen.findByText('Craft skins: 2 of 10')).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
  });

  test('abrir por cima de um craft não salvo pede confirmação', async () => {
    api.listCrafts.mockResolvedValue({ crafts: [summary()] });
    api.getCraft.mockResolvedValue(savedCraft());
    const user = await openTab();
    await add(user, 'Skin 1');
    await openSaved(user);
    const dialog = screen.getByRole('alertdialog', { name: 'Discard the current craft?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.getCraft).not.toHaveBeenCalled();
    await openSaved(user);
    await user.click(screen.getByRole('button', { name: 'Discard and open' }));
    expect(await screen.findByText('Editing saved craft: My plan')).toBeInTheDocument();
  });

  test('excluir pede confirmação e não joga o foco no body', async () => {
    api.listCrafts.mockResolvedValueOnce({ crafts: [summary()] }).mockResolvedValue({ crafts: [] });
    api.deleteCraft.mockResolvedValue({ id: 7 });
    const user = await openTab();
    await user.click(await screen.findByRole('button', { name: 'Delete the craft My plan' }));
    await user.click(screen.getByRole('button', { name: 'Delete this craft' }));
    expect(await screen.findByText('No saved crafts.')).toBeInTheDocument();
    expect(api.deleteCraft).toHaveBeenCalledWith(7);
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  test('melhor e pior caso trazem o "≈" também no lucro', async () => {
    const user = await openTab();
    await add(user, 'Skin 1');
    const best = (await screen.findByText('Best case')).closest('div') as HTMLElement;
    await waitFor(() => expect(best).toHaveTextContent(/\$20\.00.*R\$100\.00/));
  });
});

describe('sugestões (17.4)', () => {
  test('cartão com os números; "Testar" leva as unidades e avisa antes de cobrir um craft não salvo', async () => {
    const user = await openTab();
    await add(user, 'Skin 1');
    await user.click(screen.getByRole('tab', { name: 'Suggestions' }));
    expect(await screen.findByText(/From Classified to Covert/)).toBeInTheDocument();
    expect(api.getCraftSuggestions).toHaveBeenCalledWith(false, expect.anything());
    await user.click(screen.getByRole('button', { name: 'Test suggestion 1' }));
    await user.click(await screen.findByRole('button', { name: 'Discard and open' }));
    expect(await screen.findByText('Craft skins: 2 of 10')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Test a craft' })).toHaveAttribute('aria-selected', 'true'));
  });

  test('"Usar no contrato" marca as unidades; holding pode ser incluído', async () => {
    const user = await openTab('Suggestions');
    await user.click(await screen.findByRole('checkbox', { name: 'Include skins on hold' }));
    await waitFor(() => expect(api.getCraftSuggestions).toHaveBeenCalledWith(true, expect.anything()));
    await user.click(screen.getByRole('button', { name: 'Use suggestion 1 in a contract' }));
    await waitFor(() => expect(api.getTradeUpSimulation.mock.calls.at(-1)?.[0]).toEqual([1, 2]));
    expect(screen.getByRole('tab', { name: 'Contracts' })).toHaveFocus();
  });

  test('faltam preços, quase lá, contagens e busca de preços', async () => {
    api.getCraftSuggestions.mockResolvedValue(suggestions({
      suggestions: [], pendingPrices: [{ ...suggestion({ key: 'p' }), missingPriceKeys: 3 }], missingPriceCount: 3, unpriceableCount: 2,
      nearMisses: [{ contractKind: 'STANDARD', rarity: 'Restricted', stattrak: false, have: 8, missing: 2, itemIds: [1] }],
      excluded: { locked: 1, holding: 4, noFloat: 0, other: 0 },
    }));
    api.fetchSuggestionPrices.mockResolvedValue({ requested: 3, fetched: 3, updated: 3, notFound: 0, remaining: 0, stoppedBy: null, retryAt: null });
    const user = await openTab('Suggestions');
    expect(await screen.findByText('No worthwhile craft found')).toBeInTheDocument();
    expect(screen.getByText('Missing prices: 3')).toBeInTheDocument();
    expect(screen.getByText('Restricted: 8 in inventory, 2 missing')).toBeInTheDocument();
    expect(screen.getByText('Not considered: trade locked: 1, on hold: 4.')).toBeInTheDocument();
    expect(screen.getByText('Sets of skins with no price available, left out: 2.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Search prices (3)' }));
    await waitFor(() => expect(api.fetchSuggestionPrices).toHaveBeenCalledWith(false));
    await user.click(screen.getByRole('button', { name: 'Test the almost complete Restricted craft' }));
    expect(await screen.findByText('Craft skins: 1 of 10')).toBeInTheDocument();
  });

  test.each([
    ['NO_SALE_STORE', /sale store/i],
    ['CATALOG_WITHOUT_COLLECTIONS', /collections/i],
  ] as const)('bloqueio %s explica o motivo', async (blockedReason, text) => {
    api.getCraftSuggestions.mockResolvedValue(suggestions({ suggestions: [], blockedReason }));
    await openTab('Suggestions');
    expect(await screen.findByText('Suggestions cannot be calculated')).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
