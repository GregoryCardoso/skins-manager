// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeCandidate, makeCandidates, makeSimulation } from '@/lib/tradeUpFixtures';
import { renderUi } from '@/test/renderUi';
import { ApiRequestError } from '@/services/api';
import type { CraftDraft, CraftEvaluation, CraftOutcomeView } from '@/types/api';

const api = vi.hoisted(() => ({
  getTradeUpCandidates: vi.fn(),
  getTradeUpSimulation: vi.fn(),
  listTradeUps: vi.fn(),
  listStores: vi.fn(),
  evaluateCraft: vi.fn(),
  listCrafts: vi.fn(),
  fetchCraftPrices: vi.fn(),
  getMarketValueSummary: vi.fn(),
  searchCatalog: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));

import TradeUpsPage from './page';

const units = [
  makeCandidate({ id: 1, name: 'Skin 1' }),
  makeCandidate({ id: 2, name: 'Locked', eligible: false, reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: '2099-01-01T12:00:00.000Z' }),
];

const outcomeView: CraftOutcomeView = {
  outcomeKey: 'out|MW|0', catalogIds: ['out'], name: 'AWP | Dragon Lore', localizedName: null, imageUrl: null, category: 'SKIN', rarity: 'Covert',
  phases: [], probability: 1, minFloat: 0, maxFloat: 0.7, predictedFloat: 0.1501, predictedExterior: 'MW', nearExteriorBoundary: true,
  price: { cents: 5000, currency: 'USD', origin: 'CSFLOAT', pricedAt: '2026-12-22T12:00:00.000Z', isStale: true, phase: null },
  suggestedUsdCents: 5000, phasesWithoutPrice: [], storeId: null, netUsdCents: 4900, approxNetCents: 26950, missingReason: null,
};

function evaluationFor(draft: CraftDraft, overrides: Partial<CraftEvaluation> = {}): CraftEvaluation {
  return {
    status: 'PARTIAL', contractKind: 'STANDARD', requiredCount: 10, rarity: 'Classified', resultRarity: 'Covert', stattrak: false,
    averageNormalizedFloat: 0.2, groups: [], possibleFrom: null, saleStore: { id: 1, name: 'CSFloat', currency: 'USD', source: 'CSFLOAT' },
    inputs: draft.inputs.map((input, n) => ({
      inputKey: `i${n}`, source: input.source, itemId: input.source === 'STOCK' ? input.itemId : null, catalogId: 'c', name: 'Skin 1',
      localizedName: null, imageUrl: null, rarity: 'Classified', minFloat: 0, maxFloat: 1, variant: 'NORMAL', floatValue: 0.2, exterior: 'FT', tradeUnlockAt: null,
      saleState: 'FOR_SALE', unavailable: null,
      cost: { usdCents: null, approxCents: null, estimated: false, origin: null, native: null, pricedAt: null, isStale: false, missingReason: 'COST_UNAVAILABLE' },
      sale: null,
    })),
    outcomes: [outcomeView],
    totals: {
      costUsdCents: null, expectedNetUsdCents: null, expectedProfitUsdCents: null, profitChance: null, best: null, worst: null,
      sellInputsUsdCents: null, advantageUsdCents: null, coveredProbability: null, comparisonComplete: false, estimated: false,
      approxCurrency: 'BRL', approx: { cost: null, expectedNet: null, expectedProfit: null, sellInputs: null, advantage: null, bestProfit: null, worstProfit: null },
    },
    missing: [], missingPriceCount: 12, errors: [], warnings: [], hangingLost: [],
    ...overrides,
  };
}

const store = { id: 1, name: 'CSFloat', currency: 'USD', isActive: true, sellsHere: true };
const block = (over: Record<string, unknown>) => ({ requested: 12, fetched: 10, updated: 10, notFound: 0, remaining: 2, stoppedBy: null, retryAt: null, ...over });

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getTradeUpCandidates.mockResolvedValue(makeCandidates(units));
  api.getTradeUpSimulation.mockResolvedValue(makeSimulation());
  api.listTradeUps.mockResolvedValue({ contracts: [] });
  api.listCrafts.mockResolvedValue({ crafts: [] });
  api.listStores.mockResolvedValue([store]);
  api.getMarketValueSummary.mockResolvedValue({ configured: true, inProgress: false });
  api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft)));
});
afterEach(cleanup);

async function openCraft() {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  renderUi(<TradeUpsPage />, { client, withToast: true });
  await screen.findByText('Skin 1');
  await user.click(screen.getByRole('tab', { name: 'Test a craft' }));
  return user;
}
const add = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('button', { name: `Add ${name} to the craft` }));

describe('aba Testar craft (17.2)', () => {
  test('só há as abas Contratos e Testar craft, e o craft só é avaliado quando há entrada', async () => {
    await openCraft();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Contracts', 'Test a craft', 'Suggestions']);
    expect(screen.getByText(/do not consider float, pattern or stickers/)).toBeInTheDocument();
    expect(api.evaluateCraft).not.toHaveBeenCalled();
  });

  test('unidade em trade lock pode ser escolhida; PARTIAL sem custo mostra indisponível, nunca zero', async () => {
    const user = await openCraft();
    await add(user, 'Locked');
    expect(await screen.findByText('AWP | Dragon Lore')).toBeInTheDocument();
    expect(api.evaluateCraft).toHaveBeenLastCalledWith({ inputs: [{ source: 'STOCK', itemId: 2 }] }, expect.anything());
    expect(screen.getByText('Craft cost').closest('div')).toHaveTextContent('Unavailable');
    expect(screen.getByText('Chance of profit').closest('div')).toHaveTextContent('Unavailable');
    expect(screen.getByText('Worst case').closest('div')).toHaveTextContent('Unavailable');
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();
    expect(screen.getByText('Close to a wear boundary')).toBeInTheDocument();
    expect(screen.getByText(/more than 24 h old/)).toBeInTheDocument();
    expect(screen.getByText(/\$49\.00 \(≈ R\$269\.50\)/)).toBeInTheDocument();
  });

  test('trocar de aba não perde o craft', async () => {
    const user = await openCraft();
    await add(user, 'Skin 1');
    await screen.findByText('Craft skins: 1 of 10');
    await user.click(screen.getByRole('tab', { name: 'Contracts' }));
    expect(screen.getByText('0 of 10')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Test a craft' }));
    expect(screen.getByText('Craft skins: 1 of 10')).toBeInTheDocument();
  });

  test('preço digitado no resultado vai no corpo e dá para voltar ao sugerido', async () => {
    const user = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await screen.findByRole('button', { name: 'Edit the price of AWP | Dragon Lore' }));
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '12.50{Enter}');
    await waitFor(() => expect(api.evaluateCraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ outcomePrices: [{ catalogId: 'out', exterior: 'MW', stattrak: false, price: { cents: 1250, currency: 'USD' } }] }),
      expect.anything(),
    ));
    await user.click(await screen.findByRole('button', { name: 'Use the suggested price for AWP | Dragon Lore' }));
    await waitFor(() => expect(api.evaluateCraft.mock.calls.at(-1)?.[0]).not.toHaveProperty('outcomePrices'));
  });

  test('buscar preços repete os blocos até o fim e informa', async () => {
    api.fetchCraftPrices.mockResolvedValueOnce(block({})).mockResolvedValueOnce(block({ requested: 2, fetched: 2, notFound: 1, remaining: 0 }));
    const user = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await screen.findByRole('button', { name: 'Search prices (12)' }));
    expect(await screen.findByText('Search finished. Prices checked: 12; without a listing: 1.')).toBeInTheDocument();
    expect(api.fetchCraftPrices).toHaveBeenCalledTimes(2);
  });

  test('limite atingido: para e diz a hora para tentar de novo', async () => {
    api.fetchCraftPrices.mockResolvedValue(block({ stoppedBy: 'IMPORT_RATE_LIMITED', retryAt: '2026-12-23T15:30:00.000Z' }));
    const user = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await screen.findByRole('button', { name: 'Search prices (12)' }));
    expect(await screen.findByText(/CSFloat limited the requests\. Try again at /)).toBeInTheDocument();
    expect(api.fetchCraftPrices).toHaveBeenCalledTimes(1);
  });

  test('erro da fonte vira mensagem', async () => {
    api.fetchCraftPrices.mockRejectedValue(new ApiRequestError('CSFLOAT_API_KEY_REQUIRED', '', 409));
    const user = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await screen.findByRole('button', { name: 'Search prices (12)' }));
    expect(await screen.findByText(/CSFloat.*key/i, { selector: 'p[role="status"]' })).toBeInTheDocument();
  });

  test('sem chave: botão desabilitado com o convite, e o preço continua editável', async () => {
    api.getMarketValueSummary.mockResolvedValue({ configured: false, inProgress: false });
    const user = await openCraft();
    await add(user, 'Skin 1');
    expect(await screen.findByText(/Without a CSFloat key you can type the prices/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search prices (12)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit the price of AWP | Dragon Lore' })).toBeEnabled();
  });

  test('"Usar no contrato" leva as unidades para a aba Contratos', async () => {
    api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft, { status: 'INCOMPLETE' })));
    const user = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await screen.findByRole('button', { name: 'Use in contract' }));
    expect(screen.getByRole('tab', { name: 'Contracts' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('1 of 10')).toBeInTheDocument();
  });

  test('skin do catálogo exige float válido e repete ×N', async () => {
    api.searchCatalog.mockResolvedValue({
      items: [{ id: 'cat-1', source: 'SKINS', category: 'SKIN', name: 'M4A4 | Test', localizedName: null, imageUrl: null, minFloat: 0.1, maxFloat: 0.5, hasStattrak: false, hasSouvenir: false, phase: null, rarity: 'Classified' }],
      meta: { catalogUpdatedAt: null, total: 1 },
    });
    const user = await openCraft();
    await user.click(screen.getByRole('radio', { name: 'From catalog' }));
    await user.type(screen.getByRole('combobox', { name: 'Skin in the catalog' }), 'M4A4');
    await user.click(await screen.findByRole('option', { name: /M4A4 \| Test/ }));
    await user.click(screen.getByRole('button', { name: 'Add to craft' }));
    expect(screen.getByText('Enter the float of this skin.')).toBeInTheDocument();
    expect(api.evaluateCraft).not.toHaveBeenCalled();
    await user.type(screen.getByRole('textbox', { name: 'Float' }), '0.2');
    await user.clear(screen.getByRole('textbox', { name: 'Repeat (×N)' }));
    await user.type(screen.getByRole('textbox', { name: 'Repeat (×N)' }), '3');
    await user.click(screen.getByRole('button', { name: 'Add to craft' }));
    expect(await screen.findByText('Craft skins: 3 of 10')).toBeInTheDocument();
    await waitFor(() => expect(api.evaluateCraft).toHaveBeenCalled());
    expect(api.evaluateCraft.mock.calls.at(-1)?.[0].inputs).toEqual(Array(3).fill({ source: 'CATALOG', catalogId: 'cat-1', floatValue: 0.2, variant: 'NORMAL' }));
  });
});
