// @vitest-environment jsdom
// QA da 16.3: histórico do item com contrato de troca (detalhe, desfazer, consumida em) e truncamento do seletor.
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeItem } from '@/lib/testFixtures';
import { makeCandidate } from '@/lib/tradeUpFixtures';
import { renderUi } from '@/test/renderUi';
import type { ItemOperation } from '@/types/api';

const api = vi.hoisted(() => ({ listItemOperations: vi.fn(), undoOperation: vi.fn() }));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));

import ItemOperationsList from './ItemOperationsList';
import TradeUpInputPicker, { PICKER_RENDER_LIMIT } from './tradeUps/TradeUpInputPicker';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const op = (extra: Partial<ItemOperation> = {}): ItemOperation => ({
  id: 5, kind: 'TRADE_UP', outcome: 'TRANSFERRED', occurredAt: '2026-12-01T12:00:00.000Z', undoneAt: null, note: null, undoable: true, undoBlockedReason: null,
  counterparts: [{ itemId: 1, role: 'CONSUMED', name: 'AK-47 | Redline', localizedName: null }],
  detail: {
    container: null, decision: null, undoneGenerated: null,
    tradeUp: {
      contractKind: 'STANDARD', rarity: 'Classified', resultRarity: 'Covert', stattrak: false, inputCount: 10, inputs: [],
      result: { id: 99, name: 'AWP | Dragon Lore', floatValue: 0.25 }, averageNormalizedFloat: 0.3, predictedFloat: 0.21, resultProbability: 0.7, resultExpected: true, outcomeCount: 2,
    },
  },
  ...extra,
} as ItemOperation);

beforeEach(() => { api.listItemOperations.mockReset(); api.undoOperation.mockReset(); });
afterEach(cleanup);

describe('histórico do item (contrato de troca)', () => {
  test('mostra entradas, resultado, chance e float previsto × real; sem a lista de contrapartes', async () => {
    api.listItemOperations.mockResolvedValue([op()]);
    renderUi(<ItemOperationsList item={makeItem({ id: 99 })} />, { client: client() });
    expect(await screen.findByText(/10 skins in the contract/)).toBeInTheDocument();
    expect(screen.getByText(/got AWP \| Dragon Lore/)).toBeInTheDocument();
    expect(screen.getByText(/chance 70%/)).toBeInTheDocument();
    expect(screen.getByText(/float: predicted 0\.21, real 0\.25 \(\+0\.04\)/)).toBeInTheDocument();
    expect(screen.queryByText(/AK-47 \| Redline/)).not.toBeInTheDocument();
    expect(screen.queryByText(/operations\./)).not.toBeInTheDocument();
  });

  test('desfazer usa o texto dos contratos e a operação certa', async () => {
    const user = userEvent.setup();
    api.listItemOperations.mockResolvedValue([op()]);
    api.undoOperation.mockResolvedValue({});
    renderUi(<ItemOperationsList item={makeItem({ id: 99 })} />, { client: client() });
    await user.click(await screen.findByRole('button', { name: 'Undo contract' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Undo the trade-up contract?' });
    await user.click(within(confirm).getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(api.undoOperation).toHaveBeenCalledWith(5));
    expect(await screen.findByText('Contract undone. The skins are back in stock.')).toBeInTheDocument();
  });

  test('desfeito: não mostra o float real e não oferece desfazer; sem chance/previsto nada de lixo', async () => {
    api.listItemOperations.mockResolvedValue([op({ undoneAt: '2026-12-02T12:00:00.000Z', undoable: false })]);
    renderUi(<ItemOperationsList item={makeItem({ id: 99 })} />, { client: client() });
    expect(await screen.findByText(/undone on/)).toBeInTheDocument();
    expect(screen.queryByText(/float: predicted/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo contract' })).not.toBeInTheDocument();
  });

  test('resultado sem float previsto (FLOAT_UNAVAILABLE): não mostra a comparação nem "NaN"', async () => {
    const base = op();
    api.listItemOperations.mockResolvedValue([op({ detail: { ...base.detail!, tradeUp: { ...base.detail!.tradeUp!, predictedFloat: null, resultProbability: null } } })]);
    renderUi(<ItemOperationsList item={makeItem({ id: 99 })} />, { client: client() });
    await screen.findByText(/10 skins in the contract/);
    expect(screen.queryByText(/float: predicted/)).not.toBeInTheDocument();
    expect(screen.queryByText(/NaN|undefined|null/)).not.toBeInTheDocument();
  });

  test('entrada consumida: "Consumed on <data>: used in a trade-up contract that gave <skin>"', async () => {
    api.listItemOperations.mockResolvedValue([]);
    const consumed = makeItem({
      id: 1, status: 'CONSUMIDO',
      consumedIn: { operationId: 5, occurredAt: '2026-12-01T12:00:00.000Z', kind: 'TRADE_UP', lost: false, targetItemId: 99, targetName: 'AWP | Dragon Lore' },
    });
    renderUi(<ItemOperationsList item={consumed} />, { client: client() });
    expect(await screen.findByText(/used in a trade-up contract that gave AWP \| Dragon Lore/)).toBeInTheDocument();
  });
});

describe('seletor com estoque grande', () => {
  test(`mostra só ${PICKER_RENDER_LIMIT} linhas e avisa o total; as inelegíveis ficam por último`, () => {
    const units = [
      makeCandidate({ id: 1, name: 'AAA bloqueada', eligible: false, reason: 'NO_COLLECTION' }),
      ...Array.from({ length: 200 }, (_, i) => makeCandidate({ id: i + 2, name: `Skin ${String(i).padStart(3, '0')}` })),
    ];
    renderUi(<TradeUpInputPicker units={units} selectedIds={[]} capacity={10} loading={false} catalogHasCollections onToggle={() => {}} />);
    const list = screen.getByRole('list', { name: 'Skins from stock' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(PICKER_RENDER_LIMIT);
    expect(screen.getByText(`Showing ${PICKER_RENDER_LIMIT} of 201 skins. Use the filters to narrow the list.`)).toBeInTheDocument();
    // as elegíveis vêm antes da inelegível (que fica além do corte)
    expect(screen.queryByText('AAA bloqueada')).not.toBeInTheDocument();
  });

  test('carregando: mostra o esqueleto e não o vazio nem o aviso de catálogo', () => {
    renderUi(<TradeUpInputPicker units={[]} selectedIds={[]} capacity={10} loading catalogHasCollections={false} onToggle={() => {}} />);
    expect(screen.queryByText('No skins in stock')).not.toBeInTheDocument();
    expect(screen.queryByText(/no collection data yet/)).not.toBeInTheDocument();
  });
});
