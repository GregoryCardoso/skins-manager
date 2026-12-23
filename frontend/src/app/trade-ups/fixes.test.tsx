// @vitest-environment jsdom
// Correções da revisão da Etapa 17 (D443): alterações não salvas, respostas fora de ordem, unidade excluída, limpar e sugestões.
import '@/test/setupDom';
import { QueryClient, focusManager } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeCandidate, makeCandidates, makeSimulation } from '@/lib/tradeUpFixtures';
import { draftSignature } from '@/lib/craft';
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
  searchCatalog: vi.fn(),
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

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};
const usd = (cents: number) => ({ cents, currency: 'USD' as const, storeId: null });

test('a assinatura do craft não depende da ordem das chaves nem dos preços de resultado', () => {
  const a = { catalogId: 'a', exterior: 'FN' as const, stattrak: false, price: usd(1) };
  const b = { stattrak: false, exterior: null, catalogId: 'b', storeId: 1 };
  const inputs = [{ source: 'STOCK' as const, itemId: 1 }];
  expect(draftSignature({ saleStoreId: 1, inputs, outcomePrices: [a, b] })).toBe(draftSignature({ inputs, outcomePrices: [b, a], saleStoreId: 1 }));
  expect(draftSignature({ inputs })).not.toBe(draftSignature({ inputs, saleStoreId: 1 }));
});

test('salvar com loja de venda e preço de resultado não deixa "Unsaved changes"', async () => {
  const craft: CraftDraft = {
    saleStoreId: 1, inputs: [{ source: 'STOCK', itemId: 1 }],
    outcomePrices: [{ catalogId: 'a', exterior: 'FN', stattrak: false, price: usd(900), storeId: 1 }],
  };
  api.listCrafts.mockResolvedValue({ crafts: [summary()] });
  api.getCraft.mockResolvedValue(savedCraft({ craft }));
  api.updateCraft.mockImplementation((_id: number, name: string, sent: CraftDraft) => Promise.resolve(savedCraft({ name, craft: sent })));
  const user = await openTab();
  await openSaved(user);
  await screen.findByText('Editing saved craft: My plan');
  expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await user.click(screen.getByRole('button', { name: 'Update this craft' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
});

test('reabrir o mesmo craft mantém custo e nomes nos cartões', async () => {
  api.listCrafts.mockResolvedValue({ crafts: [summary()] });
  api.getCraft.mockResolvedValue(savedCraft({ craft: { inputs: [{ source: 'STOCK', itemId: 1 }] } }));
  const user = await openTab();
  await openSaved(user);
  await screen.findByText('effective cost');
  await openSaved(user);
  await waitFor(() => expect(api.getCraft).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('effective cost')).toBeInTheDocument();
});

const two = () => api.listCrafts.mockResolvedValue({ crafts: [summary(), summary({ id: 8, name: 'Other' })] });

test('abrir em sequência: a resposta antiga não vence a nova', async () => {
  two();
  const first = deferred<SavedCraft>();
  api.getCraft.mockReturnValueOnce(first.promise).mockResolvedValueOnce(savedCraft({ id: 8, name: 'Other', craft: { inputs: [{ source: 'STOCK', itemId: 1 }] } }));
  const user = await openTab();
  await openSaved(user);
  await user.click(screen.getByRole('button', { name: 'Open the craft Other' }));
  await screen.findByText('Editing saved craft: Other');
  await act(async () => first.resolve(savedCraft()));
  expect(screen.getByText('Editing saved craft: Other')).toBeInTheDocument();
  expect(screen.getByText('Craft skins: 1 of 10')).toBeInTheDocument();
});

test('editar durante a carga: pergunta antes de substituir', async () => {
  two();
  const first = deferred<SavedCraft>();
  api.getCraft.mockReturnValueOnce(first.promise);
  const user = await openTab();
  await openSaved(user);
  await add(user, 'Skin 2');
  await act(async () => first.resolve(savedCraft()));
  const dialog = screen.getByRole('alertdialog', { name: 'Discard the current craft?' });
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Craft skins: 1 of 10')).toBeInTheDocument();
});

test('skin que não vale mais no catálogo: motivo próprio e "Alterar float" disponível', async () => {
  api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft, {
    status: 'BLOCKED', inputs: [view(0, { source: 'CATALOG', name: 'M4A4 | Test', unavailable: 'NOT_VALID_IN_CATALOG', floatValue: 0.3, maxFloat: 0.1 })],
    errors: [{ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'NOT_VALID_IN_CATALOG' }],
  })));
  api.listCrafts.mockResolvedValue({ crafts: [summary()] });
  api.getCraft.mockResolvedValue(savedCraft({ craft: { inputs: [{ source: 'CATALOG', catalogId: 'c', floatValue: 0.3 }] } }));
  const user = await openTab();
  await openSaved(user);
  expect(await screen.findByText('No longer valid in the catalog')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Edit the float of M4A4 \| Test/ }));
  await user.clear(screen.getByRole('textbox', { name: 'Float' }));
  await user.type(screen.getByRole('textbox', { name: 'Float' }), '0.05{Enter}');
  await waitFor(() => expect(api.evaluateCraft.mock.calls.at(-1)?.[0].inputs[0].floatValue).toBe(0.05));
});

test('unidade excluída com o craft aberto é salva com o nome dela', async () => {
  api.createCraft.mockImplementation((name: string, craft: CraftDraft) => Promise.resolve(savedCraft({ name, craft })));
  const user = await openTab();
  await add(user, 'Skin 1');
  api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft, { inputs: [view(0, { itemId: 1, name: null, unavailable: 'DELETED' })] })));
  await add(user, 'Skin 2');
  await screen.findByText('Deleted from the app');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await user.type(screen.getByRole('textbox', { name: 'Craft name' }), 'X{Enter}');
  await waitFor(() => expect(api.createCraft).toHaveBeenCalled());
  expect(api.createCraft.mock.calls[0][1].inputs[0]).toMatchObject({ itemId: 1, name: 'Skin 1' });
});

test('"Clear craft" com alterações não salvas pede confirmação', async () => {
  const user = await openTab();
  await add(user, 'Skin 1');
  await user.click(screen.getByRole('button', { name: 'Clear craft' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Craft skins: 1 of 10')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Clear craft' }));
  await user.click(screen.getByRole('button', { name: 'Discard and clear' }));
  expect(screen.getByText('Craft skins: 0 of 10')).toBeInTheDocument();
});

test('loja escolhida com o preço em branco não é descartada em silêncio', async () => {
  api.searchCatalog.mockResolvedValue({
    items: [{ id: 'cat-1', source: 'SKINS', category: 'SKIN', name: 'M4A4 | Test', localizedName: null, imageUrl: null, minFloat: 0, maxFloat: 1, hasStattrak: false, hasSouvenir: false, phase: null, rarity: 'Classified' }],
    meta: { catalogUpdatedAt: null, total: 1 },
  });
  const user = await openTab();
  await user.click(screen.getByRole('radio', { name: 'From catalog' }));
  await user.type(screen.getByRole('combobox', { name: 'Skin in the catalog' }), 'M4A4');
  await user.click(await screen.findByRole('option', { name: /M4A4 \| Test/ }));
  await user.type(screen.getByRole('textbox', { name: 'Float' }), '0.2');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Store where you found it' }), '1');
  await user.click(screen.getByRole('button', { name: 'Add to craft' }));
  expect(screen.getByText('Enter the price paid at this store, or leave the store blank.')).toBeInTheDocument();
  expect(api.evaluateCraft).not.toHaveBeenCalled();
});

test('sugestão: lucro sobre o custo, data do preço velho e sem refazer ao voltar à janela', async () => {
  api.getCraftSuggestions.mockResolvedValue(suggestions({ suggestions: [suggestion({ stalePriceAt: '2026-12-19T12:00:00.000Z' })], missingPriceCount: 1 }));
  await openTab('Suggestions');
  expect(await screen.findByText('Expected profit')).toBeInTheDocument();
  expect(screen.getByText(/Old price in this calculation/)).toBeInTheDocument();
  expect(screen.getByText('Price updates')).toBeInTheDocument();
  await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); });
  expect(api.getCraftSuggestions).toHaveBeenCalledTimes(1);
  focusManager.setFocused(undefined);
});

test('lojas excluídas: diz quais eram e qual está valendo', async () => {
  api.listCrafts.mockResolvedValue({ crafts: [summary()] });
  api.getCraft.mockResolvedValue(savedCraft({ lostStoreNames: ['Old shop'] }));
  const user = await openTab();
  await openSaved(user);
  expect(await screen.findByText(/Old shop.*Sales are now using CSFloat\./)).toBeInTheDocument();
});
