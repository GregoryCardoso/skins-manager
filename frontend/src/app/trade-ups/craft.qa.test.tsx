// @vitest-environment jsdom
// QA da 17.2 (D442): busca de preços, respostas fora de ordem, preço digitado, "Usar no contrato", teclado e foco.
// O bloco "defeitos encontrados" falha de propósito até o defeito ser corrigido.
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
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
  registerTradeUp: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));

import TradeUpsPage from './page';

const units = [
  makeCandidate({ id: 1, name: 'Skin 1' }),
  makeCandidate({ id: 2, name: 'Skin 2' }),
  makeCandidate({ id: 3, name: 'Locked', eligible: false, reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: '2099-01-01T12:00:00.000Z' }),
];

const outcomeFor = (exterior: 'MW' | 'FT', draft: CraftDraft): CraftOutcomeView => {
  const typed = draft.outcomePrices?.find((p) => p.exterior === exterior)?.price ?? null;
  return {
    outcomeKey: `out|${exterior}|0`, catalogIds: ['out'], name: 'AWP | Dragon Lore', localizedName: null, imageUrl: null, category: 'SKIN', rarity: 'Covert',
    phases: [], probability: 1, minFloat: 0, maxFloat: 0.7, predictedFloat: exterior === 'MW' ? 0.1 : 0.2, predictedExterior: exterior,
    nearExteriorBoundary: false,
    price: typed
      ? { cents: typed.cents, currency: typed.currency, origin: 'MANUAL', pricedAt: null, isStale: false, phase: null }
      : { cents: 5000, currency: 'USD', origin: 'CSFLOAT', pricedAt: '2026-12-22T12:00:00.000Z', isStale: false, phase: null },
    suggestedUsdCents: 5000, phasesWithoutPrice: [], storeId: null, netUsdCents: 4900, approxNetCents: null, missingReason: null,
  };
};

function evaluationFor(draft: CraftDraft, overrides: Partial<CraftEvaluation> = {}, exterior: 'MW' | 'FT' = 'MW'): CraftEvaluation {
  return {
    status: 'INCOMPLETE', contractKind: 'STANDARD', requiredCount: 10, rarity: 'Classified', resultRarity: 'Covert', stattrak: false,
    averageNormalizedFloat: 0.2, groups: [], possibleFrom: null, saleStore: { id: 1, name: 'CSFloat', currency: 'USD', source: 'CSFLOAT' },
    inputs: draft.inputs.map((input, n) => ({
      inputKey: `i${n}`, source: input.source, itemId: input.source === 'STOCK' ? input.itemId : null, catalogId: 'c',
      name: input.source === 'STOCK' ? `Skin ${input.itemId}` : 'M4A4 | Test',
      localizedName: null, imageUrl: null, rarity: 'Classified', minFloat: 0, maxFloat: 1, variant: 'NORMAL', floatValue: 0.2, exterior: 'FT', tradeUnlockAt: null,
      saleState: 'FOR_SALE', unavailable: null,
      cost: { usdCents: 1000, approxCents: null, estimated: false, origin: 'EFFECTIVE', native: null, pricedAt: null, isStale: false, missingReason: null },
      sale: null,
    })),
    outcomes: [outcomeFor(exterior, draft)],
    totals: {
      costUsdCents: 1000, expectedNetUsdCents: null, expectedProfitUsdCents: null, profitChance: null, best: null, worst: null,
      sellInputsUsdCents: null, advantageUsdCents: null, coveredProbability: null, comparisonComplete: false, estimated: false,
      approxCurrency: null, approx: { cost: null, expectedNet: null, expectedProfit: null, sellInputs: null, advantage: null, bestProfit: null, worstProfit: null },
    },
    missing: [], missingPriceCount: 12, errors: [], warnings: [], hangingLost: [],
    ...overrides,
  };
}

const stores = [
  { id: 1, name: 'CSFloat', currency: 'USD', isActive: true, sellsHere: true },
  { id: 2, name: 'Yen Market', currency: 'JPY', isActive: true, sellsHere: true },
];
const block = (over: Record<string, unknown> = {}) =>
  ({ requested: 12, fetched: 10, updated: 10, notFound: 0, remaining: 2, stoppedBy: null, retryAt: null, ...over });
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getTradeUpCandidates.mockResolvedValue(makeCandidates(units));
  api.getTradeUpSimulation.mockResolvedValue(makeSimulation());
  api.listTradeUps.mockResolvedValue({ contracts: [] });
  api.listCrafts.mockResolvedValue({ crafts: [] });
  api.listStores.mockResolvedValue(stores);
  api.getMarketValueSummary.mockResolvedValue({ configured: true, inProgress: false });
  api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft)));
});
afterEach(cleanup);

async function openCraft() {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = renderUi(<TradeUpsPage />, { client, withToast: true });
  await screen.findByText('Skin 1');
  await user.click(screen.getByRole('tab', { name: 'Test a craft' }));
  return { user, ...view };
}
const add = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('button', { name: `Add ${name} to the craft` }));
const searchButton = () => screen.findByRole('button', { name: 'Search prices (12)' });
const lastDraft = (): CraftDraft => api.evaluateCraft.mock.calls.at(-1)?.[0];

describe('buscar preços', () => {
  test('"Parar" age depois do bloco em andamento: não pede o próximo e diz onde parou', async () => {
    const first = deferred<ReturnType<typeof block>>();
    api.fetchCraftPrices.mockReturnValueOnce(first.promise).mockResolvedValue(block());
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await searchButton());
    expect(screen.getByRole('button', { name: /Searching 0 of 12/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await act(async () => first.resolve(block()));
    expect(await screen.findByText(/stopped at 10 of 12/i)).toBeInTheDocument();
    expect(api.fetchCraftPrices).toHaveBeenCalledTimes(1);
    expect(await searchButton()).toBeEnabled();
  });

  test('o progresso anda por bloco e a queda no meio devolve o botão com o erro', async () => {
    const second = deferred<ReturnType<typeof block>>();
    api.fetchCraftPrices.mockResolvedValueOnce(block()).mockReturnValueOnce(second.promise);
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await searchButton());
    expect(await screen.findByRole('button', { name: /Searching 10 of 12/ })).toBeInTheDocument();
    await act(async () => second.reject(new ApiRequestError('NETWORK_ERROR', '', 0)));
    expect(await searchButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('status').some((node) => node.textContent !== '')).toBe(true);
  });

  test('mudar o craft durante a busca: o próximo bloco leva o craft novo', async () => {
    const first = deferred<ReturnType<typeof block>>();
    api.fetchCraftPrices.mockReturnValueOnce(first.promise).mockResolvedValue(block({ fetched: 0, remaining: 0 }));
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await searchButton());
    await add(user, 'Skin 2');
    await act(async () => first.resolve(block()));
    await waitFor(() => expect(api.fetchCraftPrices).toHaveBeenCalledTimes(2));
    expect(api.fetchCraftPrices.mock.calls[1][0].inputs).toHaveLength(2);
  });

  test.each(['Clear craft', 'leave the page'])('%s durante a busca: não pede mais blocos', async (how) => {
    const first = deferred<ReturnType<typeof block>>();
    api.fetchCraftPrices.mockReturnValueOnce(first.promise).mockResolvedValue(block());
    const { user, unmount } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await searchButton());
    if (how === 'Clear craft') {
      await user.click(screen.getByRole('button', { name: 'Clear craft' }));
      await user.click(screen.getByRole('button', { name: 'Discard and clear' }));
    }
    else unmount();
    await act(async () => first.resolve(block()));
    expect(api.fetchCraftPrices).toHaveBeenCalledTimes(1);
  });

  test('trocar de aba não interrompe a busca nem duplica chamadas', async () => {
    const first = deferred<ReturnType<typeof block>>();
    api.fetchCraftPrices.mockReturnValueOnce(first.promise).mockResolvedValue(block({ fetched: 2, remaining: 0 }));
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await searchButton());
    await user.click(screen.getByRole('tab', { name: 'Contracts' }));
    await act(async () => first.resolve(block()));
    await user.click(screen.getByRole('tab', { name: 'Test a craft' }));
    expect(await screen.findByText(/Prices checked: 12/)).toBeInTheDocument();
    expect(api.fetchCraftPrices).toHaveBeenCalledTimes(2);
  });

  test('busca já em andamento em outro lugar: botão desabilitado com aviso', async () => {
    api.getMarketValueSummary.mockResolvedValue({ configured: true, inProgress: true });
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    expect(await searchButton()).toBeDisabled();
    expect(screen.getByText(/already being updated/i)).toBeInTheDocument();
  });

  test('limite sem horário e fonte sem informar o limite têm texto próprio', async () => {
    api.fetchCraftPrices.mockResolvedValueOnce(block({ stoppedBy: 'IMPORT_RATE_LIMITED' })).mockResolvedValueOnce(block({ stoppedBy: 'VALUATION_FALLBACK_LIMIT' }));
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await searchButton());
    expect(await screen.findByText(/Try again later/)).toBeInTheDocument();
    await user.click(await searchButton());
    expect(await screen.findByText(/did not report|did not inform|limit/i, { selector: 'p[role="status"]' })).toBeInTheDocument();
  });
});

describe('avaliação', () => {
  test('resposta antiga que chega depois não substitui a do craft atual', async () => {
    const old = deferred<CraftEvaluation>();
    api.evaluateCraft.mockImplementation((draft: CraftDraft) =>
      draft.inputs.length === 1 ? old.promise : Promise.resolve(evaluationFor(draft, { missingPriceCount: 7 })));
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await add(user, 'Skin 2');
    expect(await screen.findByRole('button', { name: 'Search prices (7)' })).toBeInTheDocument();
    await act(async () => old.resolve(evaluationFor({ inputs: [{ source: 'STOCK', itemId: 1 }] }, { missingPriceCount: 99 })));
    expect(screen.queryByRole('button', { name: 'Search prices (99)' })).not.toBeInTheDocument();
    expect(screen.getByText('Craft skins: 2 of 10')).toBeInTheDocument();
  });

  test('craft vazio já mostra chance de lucro e pior caso como indisponíveis e o aviso de preço aproximado', async () => {
    await openCraft();
    for (const label of ['Chance of profit', 'Worst case']) expect(screen.getByText(label).closest('div')).toHaveTextContent('Unavailable');
    expect(screen.getByText(/do not consider float, pattern or stickers/)).toBeInTheDocument();
  });

  test('BLOCKED: mostra o motivo com o nome e não oferece o contrato', async () => {
    api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft, {
      status: 'BLOCKED', outcomes: [], errors: [{ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'SOLD' }],
    })));
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    expect(await screen.findByText(/Skin 1 \(slot 1\)/, { selector: 'li' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use in contract' })).not.toBeInTheDocument();
  });
});

describe('preço digitado', () => {
  test('não passa para outro exterior quando o float muda, e volta quando a previsão volta', async () => {
    api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft, {}, draft.inputs.length > 1 ? 'FT' : 'MW')));
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await screen.findByRole('button', { name: 'Edit the price of AWP | Dragon Lore' }));
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '12.50{Enter}');
    expect(await screen.findByText('$12.50')).toBeInTheDocument();
    await add(user, 'Skin 2');
    expect(await screen.findByText('$50.00')).toBeInTheDocument();
    expect(screen.queryByText('$12.50')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove Skin 2 (slot 2)' }));
    expect(await screen.findByText('$12.50')).toBeInTheDocument();
  });

  test('loja em JPY: moeda inicial JPY, decimais recusados e inteiro aceito; voltar ao sugerido mantém a loja', async () => {
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    const storeSelect = await screen.findByRole('combobox', { name: 'Sale store of AWP | Dragon Lore' });
    await user.selectOptions(storeSelect, '2');
    await user.click(await screen.findByRole('button', { name: 'Edit the price of AWP | Dragon Lore' }));
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveValue('JPY');
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '12.50{Enter}');
    expect(lastDraft().outcomePrices).toEqual([{ catalogId: 'out', exterior: 'MW', stattrak: false, storeId: 2 }]);
    await user.clear(screen.getByRole('textbox', { name: 'Price' }));
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '1500{Enter}');
    await waitFor(() => expect(lastDraft().outcomePrices?.[0].price).toEqual({ cents: 150000, currency: 'JPY' }));
    await user.click(await screen.findByRole('button', { name: 'Use the suggested price for AWP | Dragon Lore' }));
    await waitFor(() => expect(lastDraft().outcomePrices).toEqual([{ catalogId: 'out', exterior: 'MW', stattrak: false, storeId: 2 }]));
  });
});

describe('usar no contrato', () => {
  test('não aparece com trade lock', async () => {
    api.evaluateCraft.mockImplementation((draft: CraftDraft) => Promise.resolve(evaluationFor(draft, { possibleFrom: '2099-01-01T12:00:00.000Z' })));
    const { user } = await openCraft();
    await add(user, 'Locked');
    expect(await screen.findByText(/possible from/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use in contract' })).not.toBeInTheDocument();
  });

  test('só marca as unidades na aba Contratos; nada é registrado e o craft continua', async () => {
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await add(user, 'Skin 2');
    await user.click(await screen.findByRole('button', { name: 'Use in contract' }));
    await waitFor(() => expect(api.getTradeUpSimulation).toHaveBeenCalled());
    expect(api.getTradeUpSimulation.mock.calls.at(-1)?.[0]).toEqual([1, 2]);
    expect(api.registerTradeUp).not.toHaveBeenCalled();
    await user.click(screen.getByRole('tab', { name: 'Test a craft' }));
    expect(screen.getByText('Craft skins: 2 of 10')).toBeInTheDocument();
  });
});

describe('teclado', () => {
  test('setas trocam de aba; adicionar e remover pelo seletor mantém o foco no botão', async () => {
    const { user } = await openCraft();
    screen.getByRole('tab', { name: 'Test a craft' }).focus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Contracts' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Test a craft' })).toHaveFocus();
    screen.getByRole('button', { name: 'Add Skin 1 to the craft' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Remove Skin 1 from the craft' })).toHaveFocus();
    await user.keyboard(' ');
    expect(screen.getByRole('button', { name: 'Add Skin 1 to the craft' })).toHaveFocus();
  });
});

describe('defeitos encontrados', () => {
  const openEditor = async () => {
    const view = await openCraft();
    await add(view.user, 'Skin 1');
    const edit = await screen.findByRole('button', { name: 'Edit the price of AWP | Dragon Lore' });
    await view.user.click(edit);
    return view;
  };

  test('D1: trocar a moeda depois de digitar não envia os centavos lidos na moeda antiga', async () => {
    const { user } = await openEditor();
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '12.50');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'JPY');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await act(async () => {});
    // O iene não tem centavos: o campo deveria recusar, e não mandar 1250 centavos de iene ao backend (422).
    expect(lastDraft().outcomePrices).toBeUndefined();
  });

  test('D1b: valor recusado em JPY vale depois de trocar para USD', async () => {
    const { user } = await openEditor();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'JPY');
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '12.50');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'USD');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(lastDraft().outcomePrices?.[0].price).toEqual({ cents: 1250, currency: 'USD' }));
  });

  test('D2: se a avaliação recusa um preço digitado num resultado, dá para desfazer sem limpar o craft', async () => {
    api.evaluateCraft.mockImplementation((draft: CraftDraft) => (draft.outcomePrices
      ? Promise.reject(new ApiRequestError('AMOUNT_PRECISION_INVALID', '', 422))
      : Promise.resolve(evaluationFor(draft))));
    const { user } = await openEditor();
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '12.50{Enter}');
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('button', { name: /suggested price for AWP/ })).toBeInTheDocument();
  });

  test.each([
    ['Apply', async (user: ReturnType<typeof userEvent.setup>) => { await user.type(screen.getByRole('textbox', { name: 'Price' }), '12.50{Enter}'); }],
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => { await user.keyboard('{Escape}'); }],
    ['Cancel', async (user: ReturnType<typeof userEvent.setup>) => { await user.click(screen.getByRole('button', { name: 'Cancel' })); }],
  ])('D3: fechar o editor de preço com %s devolve o foco a "Alterar preço"', async (_name, close) => {
    const { user } = await openEditor();
    await close(user);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit the price of AWP | Dragon Lore' })).toHaveFocus());
  });

  test('D3b: remover uma entrada pelo teclado não joga o foco no body', async () => {
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await add(user, 'Skin 2');
    screen.getByRole('button', { name: 'Remove Skin 1 (slot 1)' }).focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).not.toBe(document.body);
  });

  test('D3c: escolher a skin no catálogo não joga o foco no body', async () => {
    api.searchCatalog.mockResolvedValue({
      items: [{ id: 'cat-1', source: 'SKINS', category: 'SKIN', name: 'M4A4 | Test', localizedName: null, imageUrl: null, minFloat: 0.1, maxFloat: 0.5, hasStattrak: false, hasSouvenir: false, phase: null, rarity: 'Classified' }],
      meta: { catalogUpdatedAt: null, total: 1 },
    });
    const { user } = await openCraft();
    await user.click(screen.getByRole('radio', { name: 'From catalog' }));
    await user.type(screen.getByRole('combobox', { name: 'Skin in the catalog' }), 'M4A4');
    await screen.findByRole('option', { name: /M4A4 \| Test/ });
    await user.keyboard('{ArrowDown}{Enter}');
    const form = await screen.findByRole('form', { name: 'Skin from the catalog' });
    expect(within(form).getByRole('textbox', { name: 'Float' })).toBeInTheDocument();
    expect(document.activeElement).not.toBe(document.body);
  });

  test('D4: unidade excluída aparece pelo nome no motivo do bloqueio, e não como "?"', async () => {
    api.evaluateCraft.mockImplementation((draft: CraftDraft) => {
      const base = evaluationFor(draft, { status: 'BLOCKED', outcomes: [], errors: [{ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'DELETED' }] });
      return Promise.resolve({ ...base, inputs: [{ ...base.inputs[0], name: null, unavailable: 'DELETED' as const }] });
    });
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    const line = await screen.findByText(/\(slot 1\): Deleted/i, { selector: 'li' });
    expect(line).toHaveTextContent('Skin 1');
  });

  test('D5: busca interrompida por falha da fonte diz o nome CSFloat', async () => {
    api.fetchCraftPrices.mockResolvedValue(block({ stoppedBy: 'IMPORT_SOURCE_UNREACHABLE' }));
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await searchButton());
    const status = await screen.findByText(/Could not reach/, { selector: 'p[role="status"]' });
    expect(status).toHaveTextContent('CSFloat');
  });
});


describe('foco e "Parando…" (correções da D3)', () => {
  test('"Usar no contrato" leva o foco à aba Contratos', async () => {
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    screen.getByRole('button', { name: 'Add Skin 2 to the craft' }).focus();
    await user.keyboard('{Enter}');
    (await screen.findByRole('button', { name: 'Use in contract' })).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Contracts' })).toHaveFocus());
  });

  test('"Buscar preços" leva o foco a "Parar"; "Parar" mostra "Stopping…" desabilitado e no fim o foco vai à mensagem', async () => {
    const first = deferred<ReturnType<typeof block>>();
    api.fetchCraftPrices.mockReturnValueOnce(first.promise).mockResolvedValue(block());
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    (await searchButton()).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Stop' })).toHaveFocus();
    await user.keyboard('{Enter}');
    const stopping = screen.getByRole('button', { name: 'Stopping…' });
    expect(stopping).toHaveAttribute('aria-disabled', 'true');
    expect(stopping).toHaveFocus();
    await act(async () => first.resolve(block()));
    await waitFor(() => expect(screen.getByText(/stopped at 10 of 12/i)).toHaveFocus());
    expect(api.fetchCraftPrices).toHaveBeenCalledTimes(1);
  });

  test('o fim da busca não tira o foco de quem já foi para outro lugar', async () => {
    const first = deferred<ReturnType<typeof block>>();
    api.fetchCraftPrices.mockReturnValueOnce(first.promise);
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await searchButton());
    screen.getByRole('button', { name: 'Clear craft' }).focus();
    await act(async () => first.resolve(block({ remaining: 0 })));
    expect(await screen.findByText(/Prices checked/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear craft' })).toHaveFocus();
  });

  test('"Voltar ao sugerido", remover a última linha e "Limpar craft" não jogam o foco no body', async () => {
    const { user } = await openCraft();
    await add(user, 'Skin 1');
    await user.click(await screen.findByRole('button', { name: 'Edit the price of AWP | Dragon Lore' }));
    await user.type(screen.getByRole('textbox', { name: 'Price' }), '12.50{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Use the suggested price for AWP | Dragon Lore' }));
    expect(screen.getByRole('button', { name: 'Edit the price of AWP | Dragon Lore' })).toHaveFocus();
    screen.getByRole('button', { name: 'Remove Skin 1 (slot 1)' }).focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).not.toBe(document.body);
    await add(user, 'Skin 1');
    screen.getByRole('button', { name: 'Clear craft' }).focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).not.toBe(document.body);
  });
});
