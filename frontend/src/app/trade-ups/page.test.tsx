// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeCandidate, makeCandidates, makeContract, makeOutcome, makeRegisterResult, makeSimulation } from '@/lib/tradeUpFixtures';
import { makeItem } from '@/lib/testFixtures';
import { renderUi } from '@/test/renderUi';
import { ApiRequestError } from '@/services/api';

const api = vi.hoisted(() => ({
  getTradeUpCandidates: vi.fn(),
  getTradeUpSimulation: vi.fn(),
  listTradeUps: vi.fn(),
  registerTradeUp: vi.fn(),
  undoOperation: vi.fn(),
  getItem: vi.fn(),
  searchCatalog: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
// O fluxo de separação é testado à parte: aqui só se confere que o atalho abre o modal existente com a unidade certa.
vi.mock('@/components/DetachComponentModal', () => ({
  default: ({ item, onClose }: { item: { id: number; name: string }; onClose: () => void }) => (
    <div role="dialog" aria-label="detach-stub">detach {item.name}<button type="button" onClick={onClose}>close-stub</button></div>
  ),
}));

import TradeUpsPage from './page';

const tenUnits = Array.from({ length: 10 }, (_, i) => makeCandidate({ id: i + 1, name: `Skin ${i + 1}`, floatValue: 0.2 }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...renderUi(<TradeUpsPage />, { client, withToast: true }) };
}

const addByName = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('button', { name: `Add ${name} to the contract` }));

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getTradeUpCandidates.mockResolvedValue(makeCandidates(tenUnits));
  api.getTradeUpSimulation.mockImplementation((ids: number[]) =>
    Promise.resolve(makeSimulation({ complete: ids.length === 10, totalCostUsdCents: ids.length * 1000 })));
  api.listTradeUps.mockResolvedValue({ contracts: [] });
});
afterEach(cleanup);

describe('página Contratos de troca (16.3)', () => {
  test('mostra o título, as skins do estoque e a lista de contratos vazia', async () => {
    renderPage();
    expect(await screen.findByText('Skin 1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Trade-up contracts' })).toBeInTheDocument();
    expect(screen.getByText('0 of 10')).toBeInTheDocument();
    expect(await screen.findByText('No contracts yet')).toBeInTheDocument();
    expect(screen.getByText('Pick skins from the list to see the possible results.')).toBeInTheDocument();
  });

  test('escolher uma skin ocupa uma vaga e mostra a prévia parcial com os resultados e as chances', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Skin 1');
    await addByName(user, 'Skin 1');
    await addByName(user, 'Skin 2');
    expect(await screen.findByText('2 of 10')).toBeInTheDocument();
    expect(screen.getAllByText('Partial preview').length).toBeGreaterThan(0);
    expect(await screen.findByText(/2 of 10 chosen: partial preview/)).toBeInTheDocument();
    expect(api.getTradeUpSimulation).toHaveBeenLastCalledWith([1, 2], null, expect.anything());
    expect(await screen.findByText('AWP | Dragon Lore')).toBeInTheDocument();
    expect(screen.getByText('70%')).toBeInTheDocument();
    expect(screen.getByText('30%')).toBeInTheDocument();
    expect(screen.getByText('Predicted float 0.21 (MW)')).toBeInTheDocument();
    expect(screen.getByText('The Phoenix Collection · 3 in the contract')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register result' })).toBeDisabled();
  });

  test('remover pela vaga devolve a skin ao seletor e a simulação some com a seleção vazia', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Skin 1');
    await addByName(user, 'Skin 1');
    await screen.findByText('1 of 10');
    await user.click(screen.getByRole('button', { name: 'Remove Skin 1' }));
    expect(await screen.findByText('0 of 10')).toBeInTheDocument();
    expect(screen.getByText('Pick skins from the list to see the possible results.')).toBeInTheDocument();
  });

  test('inelegíveis aparecem com o motivo traduzido, com a data do trade lock, e sem botão de adicionar', async () => {
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      makeCandidate({ id: 1, name: 'Travada', eligible: false, reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: '2026-12-30T12:00:00.000Z' }),
      makeCandidate({ id: 2, name: 'Sem coleção', eligible: false, reason: 'NO_COLLECTION' }),
      makeCandidate({ id: 3, name: 'Livre' }),
    ]));
    renderPage();
    await screen.findByText('Livre');
    expect(screen.getByText(/This skin is in trade lock until 12\/30\/26/)).toBeInTheDocument();
        expect(screen.getByText('The catalog has no collection for this skin. Update the catalog in Settings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Travada to the contract' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Livre to the contract' })).toBeInTheDocument();
  });

  test('"só as que podem entrar" esconde as inelegíveis; a busca filtra pelo nome', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      makeCandidate({ id: 1, name: 'Travada', eligible: false, reason: 'NO_COLLECTION' }),
      makeCandidate({ id: 2, name: 'Livre' }),
      makeCandidate({ id: 3, name: 'Outra' }),
    ]));
    renderPage();
    await screen.findByText('Livre');
    await user.click(screen.getByRole('checkbox', { name: 'Show only skins that can go into a contract' }));
    expect(screen.queryByText('Travada')).not.toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Search by name' }), 'outr');
    expect(screen.queryByText('Livre')).not.toBeInTheDocument();
    expect(screen.getByText('Outra')).toBeInTheDocument();
  });

  test('avisa quando o catálogo não tem coleções', async () => {
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([makeCandidate({ id: 1, name: 'Livre', eligible: false, reason: 'NO_COLLECTION' })], false));
    renderPage();
    expect(await screen.findByText(/The catalog has no collection data yet/)).toBeInTheDocument();
  });

  test('chaveiro pendurado aparece na lista e o aviso lista a arma, com o atalho Separar que abre a separação', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      makeCandidate({ id: 1, name: 'AK-47 | Redline', hanging: { kind: 'CHARM', name: 'Hot Howl' } }),
    ]));
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      warnings: [{ type: 'HANGING_COMPONENT_LOST', itemIds: [1] }],
      hangingLost: [{ itemId: 1, itemName: 'AK-47 | Redline', kind: 'CHARM', name: 'Hot Howl' }],
    }));
    api.getItem.mockResolvedValue(makeItem({ id: 1, name: 'AK-47 | Redline' }));
    renderPage();
    await screen.findByText('Charm: Hot Howl');
    await addByName(user, 'AK-47 | Redline');
    expect(await screen.findByText('Charms and Sticker Slabs will be lost')).toBeInTheDocument();
    expect(screen.getByText(/lost forever, without any warning/)).toBeInTheDocument();
    expect(screen.getByText('AK-47 | Redline (Charm: Hot Howl)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Separate' }));
    expect(api.getItem).toHaveBeenCalledWith(1);
    expect(await screen.findByRole('dialog', { name: 'detach-stub' })).toHaveTextContent('detach AK-47 | Redline');
  });

  test('avisos de coleção ambígua e de float indisponível têm texto próprio', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      warnings: [{ type: 'AMBIGUOUS_GROUP', itemIds: [1] }, { type: 'FLOAT_UNAVAILABLE', itemIds: [1] }],
    }));
    renderPage();
    await screen.findByText('Skin 1');
    await addByName(user, 'Skin 1');
    expect(await screen.findByText(/belong to more than one collection/)).toBeInTheDocument();
    expect(screen.getByText(/have no float/)).toBeInTheDocument();
  });

  test('erros da simulação bloqueiam: mostram o motivo por entrada e desligam o registro', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      complete: false, outcomes: [], groups: [],
      errors: [{ reason: 'MIXED_RARITY' }, { reason: 'NO_COLLECTION', itemId: 1 }],
    }));
    renderPage();
    await screen.findByText('Skin 1');
    await addByName(user, 'Skin 1');
    expect(await screen.findByText('This contract cannot be made')).toBeInTheDocument();
    expect(screen.getByText('All skins in the contract must have the same rarity.')).toBeInTheDocument();
    expect(screen.getByText('Skin 1: The catalog has no collection for this skin. Update the catalog in Settings.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register result' })).toBeDisabled();
  });

  test('só Covert: o contrato passa a ter 5 vagas e o sexto não entra', async () => {
    const user = userEvent.setup();
    const covert = Array.from({ length: 6 }, (_, i) => makeCandidate({ id: i + 1, name: `Secreta ${i + 1}`, rarity: 'Covert' }));
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates(covert));
    api.getTradeUpSimulation.mockImplementation((ids: number[]) =>
      Promise.resolve(makeSimulation({ contractKind: 'COVERT_GOLD', requiredCount: 5, rarity: 'Covert', resultRarity: null, complete: ids.length === 5 })));
    renderPage();
    await screen.findByText('Secreta 1');
    for (let i = 1; i <= 5; i += 1) await addByName(user, `Secreta ${i}`);
    expect(await screen.findByText('5 of 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Secreta 6 to the contract' })).toBeDisabled();
    expect(await screen.findByText(/Contract of 5 skins \(Covert\)/)).toBeInTheDocument();
  });

  test('com as 10 vagas cheias o registro abre; mostra a nota do trade lock e o resumo com o custo somado', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 10; i += 1) await addByName(user, `Skin ${i}`);
    await screen.findByText('10 of 10');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Register result' }));
    const dialog = await screen.findByRole('dialog', { name: 'Register the contract result' });
    expect(within(dialog).getByText('The new skin has no trade lock: you can trade or sell it right away.')).toBeInTheDocument();
    expect(within(dialog).getByText(/10 skins leave the stock and the new skin enters with a cost of .*100\.00/)).toBeInTheDocument();
  });

  test('o registro fica desligado enquanto a simulação da nova seleção não chega (a anterior não vale)', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([...tenUnits, makeCandidate({ id: 11, name: 'Skin 11' })]));
    api.getTradeUpSimulation.mockImplementation((ids: number[]) =>
      ids.includes(11) && ids.length === 10 ? new Promise(() => {}) : Promise.resolve(makeSimulation({ complete: ids.length === 10 })));
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 10; i += 1) await addByName(user, `Skin ${i}`);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
    // troca a 1ª: a seleção de 9 e a nova de 10 não respondem, e a simulação anterior (completa) continua na tela
    api.getTradeUpSimulation.mockImplementation(() => new Promise(() => {}));
    await user.click(screen.getByRole('button', { name: 'Remove Skin 1' }));
    await addByName(user, 'Skin 11');
    await screen.findByText('10 of 10');
    expect(screen.getByRole('button', { name: 'Register result' })).toBeDisabled();
  });

  test.each([
    [false, ['FACA', 'LUVA']],
    [true, ['FACA']],
  ])('contrato de Secretos (StatTrak %s): "outra skin" só busca %j', async (stattrak, categories) => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates(tenUnits.slice(0, 5).map((unit) => ({ ...unit, rarity: 'Covert' }))));
    api.getTradeUpSimulation.mockImplementation((ids: number[]) =>
      Promise.resolve(makeSimulation({ contractKind: 'COVERT_GOLD', requiredCount: 5, complete: ids.length === 5, stattrak })));
    api.searchCatalog.mockResolvedValue({ items: [], meta: { catalogUpdatedAt: null, total: 0 } });
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 5; i += 1) await addByName(user, `Skin ${i}`);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Register result' }));
    const dialog = await screen.findByRole('dialog', { name: 'Register the contract result' });
    await user.click(within(dialog).getByRole('radio', { name: 'Another skin from the catalog' }));
    await user.type(within(dialog).getByRole('combobox', { name: /Search the catalog/ }), 'karambit');
    await waitFor(() => expect(api.searchCatalog).toHaveBeenCalledTimes(categories.length));
    expect(api.searchCatalog.mock.calls.map((call) => call[1].category)).toEqual(categories);
  });

  test('registrar: escolhe o resultado simulado, informa o float e envia o corpo certo; mostra a diferença para o previsto', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockResolvedValue(makeRegisterResult());
    const { client } = renderPage();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 10; i += 1) await addByName(user, `Skin ${i}`);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Register result' }));
    const dialog = await screen.findByRole('dialog', { name: 'Register the contract result' });

    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.25');
    expect(await within(dialog).findByText('Predicted 0.21; real minus predicted: +0.04')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));

    await waitFor(() => expect(api.registerTradeUp).toHaveBeenCalledTimes(1));
    const body = api.registerTradeUp.mock.calls[0][0];
    expect(body.inputItemIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(body.result).toEqual({ catalogId: 'skin-awp-dragon-lore', floatValue: 0.25 });
    expect(body.confirmUnexpectedResult).toBeUndefined();
    expect(await screen.findByText(/Contract registered\. You got /)).toBeInTheDocument();
    // invalida pelo prefixo dos itens (itens, vendas, lucro real, saldos, valor de mercado, importações)
    const prefixes = invalidate.mock.calls.map((call) => (call[0] as { queryKey: string[] }).queryKey[0]);
    expect(prefixes).toEqual(expect.arrayContaining(['items', 'sales', 'profitSummary', 'storeBalances', 'marketValues']));
    // a seleção é limpa
    await waitFor(() => expect(screen.getByText('0 of 10')).toBeInTheDocument());
  });

  test('sem escolher a skin nem informar o float, mostra os erros e não envia', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 10; i += 1) await addByName(user, `Skin ${i}`);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Register result' }));
    const dialog = await screen.findByRole('dialog', { name: 'Register the contract result' });
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText('Choose the skin you got.')).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('Enter the float of the skin you got.').length).toBeGreaterThan(0);
    expect(api.registerTradeUp).not.toHaveBeenCalled();
  });

  test('resultado fora da lista simulada (409): pede confirmação e reenvia com confirmUnexpectedResult', async () => {
    const user = userEvent.setup();
    api.registerTradeUp
      .mockRejectedValueOnce(new ApiRequestError('TRADE_UP_RESULT_UNEXPECTED', 'x', 409))
      .mockResolvedValueOnce(makeRegisterResult());
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 10; i += 1) await addByName(user, `Skin ${i}`);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Register result' }));
    const dialog = await screen.findByRole('dialog', { name: 'Register the contract result' });
    await user.click(within(dialog).getByRole('radio', { name: /M4A4 \| Howl/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.2');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Skin outside the simulation' });
    await user.click(within(confirm).getByRole('button', { name: 'Yes, register it' }));
    await waitFor(() => expect(api.registerTradeUp).toHaveBeenCalledTimes(2));
    expect(api.registerTradeUp.mock.calls[0][0].confirmUnexpectedResult).toBeUndefined();
    expect(api.registerTradeUp.mock.calls[1][0].confirmUnexpectedResult).toBe(true);
  });

  test('erro de campo do backend (float fora da faixa) aparece no campo do registro', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockRejectedValue(new ApiRequestError('FLOAT_OUT_OF_RANGE', 'x', 400, { field: 'result.floatValue' }));
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 10; i += 1) await addByName(user, `Skin ${i}`);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Register result' }));
    const dialog = await screen.findByRole('dialog', { name: 'Register the contract result' });
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.5');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText("The float is outside this item's range. Check the number.")).length).toBeGreaterThan(0);
  });

  test('a lista de contratos mostra entradas, resultado, chance, float previsto × real e custo', async () => {
    api.listTradeUps.mockResolvedValue({ contracts: [makeContract()] });
    renderPage();
    expect(await screen.findByText('AWP | Dragon Lore')).toBeInTheDocument();
    expect(screen.getByText(/float 0\.25/)).toBeInTheDocument();
    expect(screen.getByText(/predicted 0\.21/)).toBeInTheDocument();
    expect(screen.getByText(/\(\+0\.04\)/)).toBeInTheDocument();
    expect(screen.getByText(/chance 70%/)).toBeInTheDocument();
    expect(screen.getByText(/cost .*100\.00/)).toBeInTheDocument();
    expect(screen.getByText('Contract of 2 skins')).toBeInTheDocument();
  });

  test('desfazer pede confirmação e usa a operação do contrato; depois invalida', async () => {
    const user = userEvent.setup();
    api.listTradeUps.mockResolvedValue({ contracts: [makeContract({ operationId: 7 })] });
    api.undoOperation.mockResolvedValue({});
    const { client } = renderPage();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await screen.findByText('AWP | Dragon Lore');
    await user.click(screen.getByRole('button', { name: 'Undo contract' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Undo the trade-up contract?' });
    expect(api.undoOperation).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Undo contract' }));
    await waitFor(() => expect(api.undoOperation).toHaveBeenCalledWith(7));
    expect(await screen.findByText('Contract undone. The skins are back in stock.')).toBeInTheDocument();
    await waitFor(() => expect(invalidate.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0])).toEqual(expect.arrayContaining(['items', 'profitSummary'])));
  });

  test('contrato que não pode ser desfeito mostra o motivo; o desfeito aparece riscado só com a opção ligada', async () => {
    const user = userEvent.setup();
    api.listTradeUps.mockImplementation((includeUndone: boolean) => Promise.resolve({
      contracts: [
        makeContract({ operationId: 1, canUndo: false, undoBlockedReason: 'TARGET_SOLD' }),
        ...(includeUndone ? [makeContract({ operationId: 2, undoneAt: '2026-12-02T12:00:00.000Z', canUndo: false, result: { id: null, name: 'M4A4 | Howl', floatValue: 0.3, exterior: null, status: null } })] : []),
      ],
    }));
    renderPage();
    await screen.findByText('AWP | Dragon Lore');
    expect(screen.queryByRole('button', { name: 'Undo contract' })).not.toBeInTheDocument();
    expect(screen.getByText(/Undo the sale before undoing the operation/)).toBeInTheDocument();
    expect(screen.queryByText('M4A4 | Howl')).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Show undone contracts' }));
    expect(await screen.findByText('M4A4 | Howl')).toBeInTheDocument();
    expect(screen.getByText(/Undone on/)).toBeInTheDocument();
    expect(api.listTradeUps).toHaveBeenLastCalledWith(true, expect.anything());
  });

  test('erro ao carregar as candidatas mostra a mensagem com "Tentar de novo"', async () => {
    api.getTradeUpCandidates.mockRejectedValue(new ApiRequestError('INTERNAL_ERROR', 'falhou', 500));
    renderPage();
    expect(await screen.findByText(/Could not load the trade-up contracts/)).toBeInTheDocument();
  });
});

describe('simulação com a lista de resultados', () => {
  test('o resultado de várias fases mostra as fases', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      outcomes: [makeOutcome({ catalogIds: ['a', 'b'], name: 'Karambit | Doppler', phases: ['Phase 1', 'Phase 2'], probability: 1 })],
    }));
    renderPage();
    await screen.findByText('Skin 1');
    await addByName(user, 'Skin 1');
    expect(await screen.findByText('Karambit | Doppler')).toBeInTheDocument();
    expect(screen.getByText('Phase 1 · Phase 2')).toBeInTheDocument();
    expect(screen.getAllByText('100%').length).toBeGreaterThan(0);
  });
});
