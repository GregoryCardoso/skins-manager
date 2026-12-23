// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  makeContainer, makeContainers, makeContentItem, makeContents, makeEntry, makeGroup, makeHistory, makeSummary,
} from '@/lib/openingsFixtures';
import { makeItem } from '@/lib/testFixtures';
import { renderUi } from '@/test/renderUi';
import { ApiRequestError } from '@/services/api';

const api = vi.hoisted(() => ({
  getOpeningContainers: vi.fn(),
  getOpeningContents: vi.fn(),
  listOpenings: vi.fn(),
  listStores: vi.fn(),
  getItem: vi.fn(),
  undoOperation: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));
// O modal de abertura e o cadastro têm testes próprios: aqui só se confere o que a página entrega a eles.
vi.mock('@/components/OpenContainerModal', () => ({
  default: ({ item, contents, onClose }: { item: { name: string }; contents?: { groups: unknown[] } | null; onClose: () => void }) => (
    <div role="dialog" aria-label="open-stub">open {item.name} · {contents ? `contents:${contents.groups.length}` : 'no-contents'}<button type="button" onClick={onClose}>close-open</button></div>
  ),
}));
vi.mock('@/components/ItemFormModal', () => ({
  default: ({ preset }: { preset?: { name: string } }) => <div role="dialog" aria-label="form-stub">register {preset?.name ?? ''}</div>,
}));

import OpeningsPage from './page';

const caseWithKey = makeContainer({ itemId: 1, name: 'Kilowatt Case', catalogId: 'crate-kilowatt', compatibleKeyCount: 2 });
const caseNoKey = makeContainer({ itemId: 2, name: 'Chroma Case', catalogId: 'crate-chroma', compatibleKeyCount: 0, requiredKeyName: 'Chroma Case Key' });
const terminal = makeContainer({ itemId: 3, name: 'Sealed Genesis Terminal', catalogId: 'crate-5176', kind: 'TERMINAL', requiredKeyName: null, compatibleKeyCount: 0, effectiveCostUsdCents: 400 });
const capsule = makeContainer({ itemId: 4, name: 'Katowice Capsule', catalogId: 'caps-1', kind: 'CAPSULE', requiredKeyName: null, compatibleKeyCount: 0, hasContents: false });
const lockedPkg = makeContainer({
  itemId: 5, name: 'Dust Souvenir Package', catalogId: 'crate-pkg', kind: 'PACKAGE', requiredKeyName: null, compatibleKeyCount: 0, tradeLocked: true, tradeUnlockAt: '2026-12-30T12:00:00.000Z',
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...renderUi(<OpeningsPage />, { client, withToast: true }) };
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getOpeningContainers.mockResolvedValue(makeContainers([caseWithKey, caseNoKey, terminal, capsule, lockedPkg]));
  api.getOpeningContents.mockImplementation((catalogId: string) => {
    if (catalogId === 'crate-5176') return Promise.resolve(makeContents({ catalogId, name: 'Sealed Genesis Terminal', kind: 'TERMINAL', officialOdds: null, groups: [makeGroup({ rarity: 'Classified', items: [makeContentItem({ catalogIds: ['t1'], name: 'Terminal Skin' })] })] }));
    if (catalogId === 'caps-1') return Promise.resolve(makeContents({ catalogId, name: 'Katowice Capsule', kind: 'CAPSULE', available: false, unavailableReason: 'NO_CONTENTS', groups: [], officialOdds: null }));
    return Promise.resolve(makeContents({ catalogId }));
  });
  api.listOpenings.mockResolvedValue(makeHistory([]));
  api.listStores.mockResolvedValue([]);
});
afterEach(cleanup);

const listItems = () => within(screen.getByRole('list', { name: 'Containers in stock' })).getAllByRole('listitem');

describe('página Abertura de caixas: o estoque (16.4)', () => {
  test('título, recipientes agrupados com tipo, quantidade, custo e chaves; sem chave pede para cadastrar', async () => {
    renderPage();
    expect(await screen.findByText('Kilowatt Case')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Case openings' })).toBeInTheDocument();
    expect(listItems()).toHaveLength(5);
    const kilowatt = screen.getByText('Kilowatt Case').closest('li') as HTMLElement;
    expect(within(kilowatt).getByText('Keys in stock: 2')).toBeInTheDocument();
    expect(within(kilowatt).getByText(/Case · In stock: 1 · Cost \$2\.00/)).toBeInTheDocument();
    const chroma = screen.getByText('Chroma Case').closest('li') as HTMLElement;
    expect(within(chroma).getByText('No key in stock')).toBeInTheDocument();
    expect(within(chroma).getByText('Needs Chroma Case Key')).toBeInTheDocument();
    expect(within(chroma).getByRole('button', { name: 'Open Chroma Case' })).toBeDisabled();
    const pkg = screen.getByText('Dust Souvenir Package').closest('li') as HTMLElement;
    expect(within(pkg).getByText(/Trade lock until/)).toBeInTheDocument();
  });

  test('agrupa as unidades do mesmo nome: quantidade e o custo da mais antiga', async () => {
    api.getOpeningContainers.mockResolvedValue(makeContainers([
      makeContainer({ itemId: 1, effectiveCostUsdCents: 300, acquiredAt: '2026-11-12T12:00:00.000Z' }),
      makeContainer({ itemId: 2, effectiveCostUsdCents: 100, acquiredAt: '2026-11-01T12:00:00.000Z', tradeLocked: true, tradeUnlockAt: '2026-12-01T12:00:00.000Z' }),
    ]));
    renderPage();
    await screen.findByText('Kilowatt Case');
    expect(listItems()).toHaveLength(1);
    expect(screen.getByText(/In stock: 2 · Oldest unit costs \$1\.00/)).toBeInTheDocument();
    expect(screen.getByText('In trade lock: 1')).toBeInTheDocument();
  });

  test('filtro por tipo (com a contagem) e busca pelo nome; limpar filtros', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Kilowatt Case');
    const select = screen.getAllByLabelText('Type', { selector: 'select' })[0];
    expect(within(select).getByRole('option', { name: 'Cases (2)' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Terminals (1)' })).toBeInTheDocument();
    await user.selectOptions(select, 'TERMINAL');
    expect(listItems()).toHaveLength(1);
    expect(screen.getByText('Sealed Genesis Terminal')).toBeInTheDocument();
    await user.selectOptions(select, 'ALL');
    await user.type(screen.getByLabelText('Search by name'), 'chroma');
    expect(listItems()).toHaveLength(1);
    await user.clear(screen.getByLabelText('Search by name'));
    await user.type(screen.getByLabelText('Search by name'), 'zzz');
    expect(await screen.findByText('Nothing matches')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(listItems()).toHaveLength(5);
  });

  test('sem nada em estoque: estado vazio', async () => {
    api.getOpeningContainers.mockResolvedValue(makeContainers([]));
    renderPage();
    expect(await screen.findByText('Nothing to open')).toBeInTheDocument();
  });

  test('erro ao carregar: mensagem e "tentar de novo"', async () => {
    const user = userEvent.setup();
    api.getOpeningContainers.mockRejectedValueOnce(new ApiRequestError('INTERNAL_ERROR', 'boom', 500));
    renderPage();
    expect(await screen.findByText(/Could not load the openings/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Kilowatt Case')).toBeInTheDocument();
  });

  test('o atalho "Cadastrar chave" abre o cadastro com o nome da chave', async () => {
    const user = userEvent.setup();
    renderPage();
    const chroma = (await screen.findByText('Chroma Case')).closest('li') as HTMLElement;
    await user.click(within(chroma).getByRole('button', { name: 'Register key' }));
    expect(await screen.findByRole('dialog', { name: 'form-stub' })).toHaveTextContent('register Chroma Case Key');
  });
});

describe('página Abertura de caixas: o que pode sair (16.4)', () => {
  test('sem recipiente escolhido, pede para escolher', async () => {
    renderPage();
    await screen.findByText('Kilowatt Case');
    expect(screen.getByText(/Pick a case, capsule, package or terminal in the list/)).toBeInTheDocument();
    expect(api.getOpeningContents).not.toHaveBeenCalled();
  });

  test('caixa com chave: raridades com a chance da Valve, item raro especial recolhido, linhas oficiais sem item', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Show what can come out of Kilowatt Case' }));
    expect(await screen.findByText('AWP | Dragon Lore')).toBeInTheDocument();
    expect(api.getOpeningContents).toHaveBeenCalledWith('crate-kilowatt', expect.anything());
    expect(screen.getByText(/Chances announced by Valve, by rarity/)).toBeInTheDocument();
    const covert = screen.getByRole('region', { name: 'Covert' });
    expect(within(covert).getByText('Chance 0.64%')).toBeInTheDocument();
    const classified = screen.getByRole('region', { name: 'Classified' });
    expect(within(classified).getByText('Chance 3.2%')).toBeInTheDocument();
    const special = screen.getByRole('region', { name: 'Rare special item ★' });
    expect(within(special).getByText('Chance 0.26%')).toBeInTheDocument();
    // as facas e luvas ficam recolhidas até abrir
    const trigger = within(special).getByRole('button', { name: 'Show items (1)' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(await within(special).findByText('★ Karambit | Fade')).toBeVisible();
    // Mil-Spec e Restricted não têm item no catálogo: a linha oficial aparece mesmo assim
    expect(screen.getByText('Mil-Spec Grade')).toBeInTheDocument();
    expect(screen.getByText('Chance 79.92%')).toBeInTheDocument();
    expect(screen.getAllByText('The catalog has no item of this rarity for this container.')).toHaveLength(2);
  });

  test('terminal: lista o conteúdo e NÃO mostra chance; cápsula: avisa que o catálogo não lista', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Show what can come out of Sealed Genesis Terminal' }));
    expect(await screen.findByText('Terminal Skin')).toBeInTheDocument();
    expect(screen.queryByText(/Chance \d/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Chances announced by Valve/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show what can come out of Katowice Capsule' }));
    expect(await screen.findByText('The catalog does not list what comes out of this item.')).toBeInTheDocument();
    expect(screen.queryByText('Terminal Skin')).not.toBeInTheDocument();
  });

  test('cápsula com conteúdo: stickers por raridade, com o nome da raridade traduzido e sem chance', async () => {
    const user = userEvent.setup();
    const base = makeContents();
    const item = base.groups[0].items[0];
    api.getOpeningContents.mockResolvedValue(makeContents({
      catalogId: 'caps-1', name: 'Katowice Capsule', kind: 'CAPSULE', officialOdds: null,
      groups: [{ rarity: 'High Grade', rareSpecial: false, items: [{ ...item, name: 'Sticker | One', localizedName: null, category: 'STICKER', phases: [] }] }],
    }));
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Show what can come out of Katowice Capsule' }));
    expect(await screen.findByText('Sticker | One')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'High Grade' })).toBeInTheDocument();
    expect(screen.queryByText(/Chance \d/)).not.toBeInTheDocument();
  });

  test('catálogo sem coleções: dica para atualizar o catálogo', async () => {
    const user = userEvent.setup();
    api.getOpeningContents.mockResolvedValue(makeContents({ available: false, unavailableReason: 'CATALOG_WITHOUT_COLLECTIONS', groups: [] }));
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Show what can come out of Kilowatt Case' }));
    expect(await screen.findByText(/Update the catalog in Settings to see what can come out/)).toBeInTheDocument();
  });

  test('erro ao carregar o conteúdo mostra a mensagem com "tentar de novo"', async () => {
    const user = userEvent.setup();
    api.getOpeningContents.mockRejectedValueOnce(new ApiRequestError('INTERNAL_ERROR', 'boom', 500));
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Show what can come out of Kilowatt Case' }));
    expect(await screen.findByText(/Could not load the contents/)).toBeInTheDocument();
  });
});

describe('página Abertura de caixas: abrir (16.4)', () => {
  test('"Abrir" busca a unidade mais antiga e o conteúdo e abre o modal do inventário com a lista', async () => {
    const user = userEvent.setup();
    api.getOpeningContainers.mockResolvedValue(makeContainers([
      makeContainer({ itemId: 1, acquiredAt: '2026-11-12T12:00:00.000Z' }),
      makeContainer({ itemId: 2, acquiredAt: '2026-11-01T12:00:00.000Z' }),
    ]));
    api.getItem.mockResolvedValue(makeItem({ id: 2, name: 'Kilowatt Case', category: 'CAIXA' }));
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Open Kilowatt Case' }));
    const dialog = await screen.findByRole('dialog', { name: 'open-stub' });
    expect(api.getItem).toHaveBeenCalledWith(2);
    expect(dialog).toHaveTextContent('open Kilowatt Case · contents:3');
    // o recipiente aberto também fica selecionado ao lado
    expect(await screen.findByText('AWP | Dragon Lore')).toBeInTheDocument();
  });

  test('se o conteúdo não carregar, o modal abre mesmo assim, sem a lista', async () => {
    const user = userEvent.setup();
    api.getOpeningContents.mockRejectedValue(new ApiRequestError('INTERNAL_ERROR', 'boom', 500));
    api.getItem.mockResolvedValue(makeItem({ id: 1, name: 'Kilowatt Case', category: 'CAIXA' }));
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getAllByRole('button', { name: 'Open Kilowatt Case' })[0]);
    expect(await screen.findByRole('dialog', { name: 'open-stub' })).toHaveTextContent('no-contents');
  });

  test('a unidade saiu do estoque em outra aba: mostra o erro e recarrega a lista', async () => {
    const user = userEvent.setup();
    api.getItem.mockRejectedValue(new ApiRequestError('ITEM_NOT_FOUND', 'gone', 404));
    renderPage();
    await screen.findByText('Kilowatt Case');
    const calls = api.getOpeningContainers.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Open Kilowatt Case' }));
    await waitFor(() => expect(api.getOpeningContainers.mock.calls.length).toBeGreaterThan(calls));
    expect(screen.queryByRole('dialog', { name: 'open-stub' })).not.toBeInTheDocument();
  });
});

describe('página Abertura de caixas: resumo e histórico (16.4)', () => {
  test('resumo com o total gasto, os itens obtidos, as perdas e o "≈" que o backend calculou', async () => {
    api.listOpenings.mockResolvedValue(makeHistory([makeEntry()], makeSummary({ count: 3, spentUsdCents: 1500, obtainedCount: 2, lostCount: 1, lossUsdCents: 400, approx: { spent: 8250, loss: 2200, marketValue: null } })));
    renderPage();
    const spent = await screen.findByTestId('opening-spent');
    expect(spent).toHaveTextContent('$15.00');
    expect(spent).toHaveTextContent('≈ €82.50');
    expect(screen.getByTestId('opening-count')).toHaveTextContent('3');
    expect(screen.getByTestId('opening-obtained')).toHaveTextContent('2');
    const losses = screen.getByTestId('opening-losses');
    expect(losses).toHaveTextContent('$4.00');
    expect(losses).toHaveTextContent('Terminals not bought: 1');
  });

  test('valor de mercado do que veio: só aparece se há valor salvo ou itens sem preço; informativo', async () => {
    api.listOpenings.mockResolvedValue(makeHistory([makeEntry()], makeSummary({ obtainedInStockMarketValueUsdCents: 4500, marketValueMissingCount: 2, approx: { spent: 2750, loss: 0, marketValue: 24750 } })));
    renderPage();
    const market = await screen.findByTestId('opening-market');
    expect(market).toHaveTextContent('$45.00');
    expect(market).toHaveTextContent('Without a saved price: 2');
    cleanup();
    api.listOpenings.mockResolvedValue(makeHistory([], makeSummary({ count: 0, obtainedInStockMarketValueUsdCents: null, marketValueMissingCount: 0 })));
    renderPage();
    await screen.findByTestId('opening-spent');
    expect(screen.queryByTestId('opening-market')).not.toBeInTheDocument();
  });

  test('histórico: caixa com chave, terminal comprado (preço pago) e terminal recusado (perda)', async () => {
    api.listOpenings.mockResolvedValue(makeHistory([
      makeEntry({ operationId: 1 }),
      makeEntry({
        operationId: 2, containerKind: 'TERMINAL', decision: 'BUY', key: null, container: { id: 3, name: 'Sealed Genesis Terminal', catalogId: 'crate-5176', imageUrl: null },
        consumedCostUsdCents: 400, paidPrice: { cents: 1100, currency: 'BRL', usdCents: 200, estimated: true }, totalSpentUsdCents: 600, costEstimated: true,
      }),
      makeEntry({
        operationId: 3, containerKind: 'TERMINAL', decision: 'DECLINE', outcome: 'LOST', result: null, key: null, container: { id: 4, name: 'Other Terminal', catalogId: 'crate-9', imageUrl: null },
        consumedCostUsdCents: 700, lossUsdCents: 700, totalSpentUsdCents: 700,
      }),
    ]));
    renderPage();
    const list = await screen.findByRole('list', { name: 'Openings registered' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Kilowatt Case + Kilowatt Case Key');
    expect(rows[0]).toHaveTextContent('Got: AK-47 | Redline · float 0.2');
    expect(rows[0]).toHaveTextContent('Cost $5.00');
    expect(rows[1]).toHaveTextContent('Paid R$11.00 (≈ $2.00)');
    expect(rows[1]).toHaveTextContent('Cost ≈ $4.00');
    expect(rows[2]).toHaveTextContent('Item not bought: loss of ≈ $7.00'.replace('≈ ', ''));
    expect(rows[2]).not.toHaveTextContent('Got:');
  });

  test('"mostrar desfeitas" e o filtro de tipo refazem a consulta; a desfeita aparece riscada e sem "Desfazer"', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Kilowatt Case');
    expect(api.listOpenings).toHaveBeenLastCalledWith(false, 'ALL', expect.anything());
    api.listOpenings.mockResolvedValue(makeHistory([makeEntry({ operationId: 9, undoneAt: '2026-11-20T12:00:00.000Z', canUndo: false, undoBlockedReason: 'ALREADY_UNDONE', consumedCostUsdCents: null, totalSpentUsdCents: null, result: { id: null, name: 'AK-47 | Redline' } })]));
    await user.click(screen.getByRole('checkbox', { name: 'Show undone openings' }));
    await waitFor(() => expect(api.listOpenings).toHaveBeenLastCalledWith(true, 'ALL', expect.anything()));
    expect(await screen.findByText(/Undone on/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    const selects = screen.getAllByLabelText('Type', { selector: 'select' });
    await user.selectOptions(selects[selects.length - 1], 'TERMINAL');
    await waitFor(() => expect(api.listOpenings).toHaveBeenLastCalledWith(true, 'TERMINAL', expect.anything()));
  });

  test('desfazer pede confirmação, chama a operação e recarrega a página', async () => {
    const user = userEvent.setup();
    api.listOpenings.mockResolvedValue(makeHistory([makeEntry({ operationId: 7 })]));
    api.undoOperation.mockResolvedValue({});
    renderPage();
    await screen.findByText('Got:');
    const containerCalls = api.getOpeningContainers.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('Undo this opening?')).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Undo opening' }));
    await waitFor(() => expect(api.undoOperation).toHaveBeenCalledWith(7));
    await waitFor(() => expect(api.getOpeningContainers.mock.calls.length).toBeGreaterThan(containerCalls));
    expect(await screen.findByText('Opening undone.')).toBeInTheDocument();
  });

  test('desfazer recusado pelo backend: mostra o motivo no diálogo e recarrega a lista', async () => {
    const user = userEvent.setup();
    api.listOpenings.mockResolvedValue(makeHistory([makeEntry({ operationId: 7 })]));
    api.undoOperation.mockRejectedValue(new ApiRequestError('OPERATION_UNDO_BLOCKED', 'blocked', 409, { params: { reason: 'TARGET_SOLD' } }));
    renderPage();
    await screen.findByText('Got:');
    const calls = api.listOpenings.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Undo opening' }));
    await waitFor(() => expect(api.listOpenings.mock.calls.length).toBeGreaterThan(calls));
    expect(confirm).toBeInTheDocument();
  });

  test('o motivo do desfazer bloqueado aparece na linha, sem o botão', async () => {
    api.listOpenings.mockResolvedValue(makeHistory([makeEntry({ canUndo: false, undoBlockedReason: 'TARGET_SOLD', result: { id: 3, name: 'AK-47 | Redline', status: 'VENDIDO', floatValue: 0.2, exterior: 'FT', variant: 'NORMAL' } })]));
    renderPage();
    await screen.findByText('Got:');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(screen.getByText(/Undo the sale before undoing the operation/)).toBeInTheDocument();
    expect(screen.getByText('Sold')).toBeInTheDocument();
  });

  test('histórico vazio e erro ao carregar', async () => {
    renderPage();
    expect(await screen.findByText('No openings yet')).toBeInTheDocument();
    cleanup();
    api.listOpenings.mockRejectedValue(new ApiRequestError('INTERNAL_ERROR', 'boom', 500));
    renderPage();
    expect(await screen.findByText(/Could not load the openings \(/)).toBeInTheDocument();
  });
});
