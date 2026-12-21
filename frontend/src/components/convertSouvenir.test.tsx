// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { itemDisplayName } from '@/lib/itemName';
import { makeItem } from '@/lib/testFixtures';
import { renderUi } from '@/test/renderUi';
import type { SouvenirOptions } from '@/types/api';

const api = vi.hoisted(() => ({
  getSouvenirOptions: vi.fn(),
  convertToSouvenir: vi.fn(),
  getCatalogStatus: vi.fn(),
  searchCatalog: vi.fn(),
  listItemOperations: vi.fn(),
  undoOperation: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));

import ConvertSouvenirModal from './ConvertSouvenirModal';
import GeneratedFromNote from './GeneratedFromNote';
import ItemOperationsList from './ItemOperationsList';
import SteamPaymentFields from './SteamPaymentFields';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = (extra: Partial<SouvenirOptions> = {}): SouvenirOptions => ({
  eligible: true, reason: null, steamStore: { id: 2, name: 'Steam', currency: 'USD' }, defaultFxRate: null,
  weapon: { effectiveCostUsdCents: 1000, costEstimated: false, tradeUnlockAt: null, saleState: 'FOR_SALE' },
  removedStickers: [{ id: 1, name: 'Sticker | Old Team', catalogId: 's-1', imageUrl: null, origin: 'CAME_WITH' }],
  keptHanging: { kind: 'CHARM', name: 'Charm | Lil Ava' }, earliestDate: '2026-11-01T12:00:00.000Z', ...extra,
});
const weapon = () => makeItem({ id: 7, name: 'AK-47 | Redline', category: 'SKIN', variant: 'NORMAL', souvenirConversion: { allowed: true } });
const open = (onDone = vi.fn(), onGone = vi.fn()) =>
  renderUi(<ConvertSouvenirModal item={weapon()} onClose={vi.fn()} onDone={onDone} onGone={onGone} />, { client: client() });

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getCatalogStatus.mockResolvedValue({ countsBySource: { PATCHES: 0 } });
  api.searchCatalog.mockResolvedValue({ items: [], meta: { catalogUpdatedAt: null, total: 0 } });
});
afterEach(cleanup);

describe('ConvertSouvenirModal (15.2)', () => {
  test('mostra o que sai e o que fica, os quatro campos de sticker e o resumo', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
    open();
    expect(await screen.findByText('Sticker | Old Team')).toBeInTheDocument();
    expect(screen.getByText('Kept on the weapon: Charm | Lil Ava.')).toBeInTheDocument();
    expect(screen.getByText('Normal → Souvenir')).toBeInTheDocument();
    for (const label of ['Autograph sticker', 'Team 1 sticker', 'Team 2 sticker', 'Map sticker']) expect(screen.getByLabelText(label)).toBeInTheDocument();
    expect(screen.getByText(/Its cost \(\$10\.00\) goes up by the price of the tokens/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Price paid \(USD\)/)).toBeRequired();
  });

  test('sem loja Steam: aviso com o atalho para Lojas e botão desabilitado', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ steamStore: null }));
    open();
    expect(await screen.findByText(/choose your Steam store on the Stores page/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Stores' })).toHaveAttribute('href', '/stores');
    expect(screen.getByRole('button', { name: 'Convert to Souvenir' })).toBeDisabled();
  });

  test('inelegível: explica pelo motivo e bloqueia o envio', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ eligible: false, reason: 'STATTRAK' }));
    open();
    expect(await screen.findByText('StatTrak weapons cannot be converted to a Souvenir.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Convert to Souvenir' })).toBeDisabled();
  });

  test('Steam fora do USD: mostra a cotação com o padrão do backend', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.2 }));
    open();
    expect(await screen.findByLabelText(/Price paid \(BRL\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/USD→BRL rate/)).toHaveValue('5.2');
  });

  test('valor vazio não envia; valor 0 envia e avisa o sucesso', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
    api.convertToSouvenir.mockResolvedValue({ operation: {}, item: weapon(), tokenItemId: 9 });
    const onDone = vi.fn();
    open(onDone);
    const submit = await screen.findByRole('button', { name: 'Convert to Souvenir' });
    await userEvent.click(submit);
    expect(api.convertToSouvenir).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/Price paid \(USD\)/), '0');
    await userEvent.click(submit);
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    expect(api.convertToSouvenir.mock.calls[0][0]).toBe(7);
    expect(api.convertToSouvenir.mock.calls[0][1]).toMatchObject({ paidPriceCents: 0 });
    expect(api.convertToSouvenir.mock.calls[0][1].stickers).toBeUndefined();
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(`${itemDisplayName(weapon())} was converted to a Souvenir.`));
  });

  test('erro de data do backend vai para o campo (traduzido)', async () => {
    const { ApiRequestError } = await import('@/services/api');
    api.getSouvenirOptions.mockResolvedValue(options());
    api.convertToSouvenir.mockRejectedValue(new ApiRequestError('OPERATION_DATE_INVALID', 'x', 422, { field: 'convertedAt', params: { reason: 'FUTURE' } }));
    open();
    await userEvent.type(await screen.findByLabelText(/Price paid \(USD\)/), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Convert to Souvenir' }));
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: 'Convert to Souvenir' })).toBeEnabled();
  });

  test('arma que sumiu (ITEM_NOT_FOUND): avisa pelo onGone', async () => {
    const { ApiRequestError } = await import('@/services/api');
    api.getSouvenirOptions.mockResolvedValue(options());
    api.convertToSouvenir.mockRejectedValue(new ApiRequestError('ITEM_NOT_FOUND', 'x', 404));
    const onGone = vi.fn();
    open(vi.fn(), onGone);
    await userEvent.type(await screen.findByLabelText(/Price paid \(USD\)/), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Convert to Souvenir' }));
    await waitFor(() => expect(onGone).toHaveBeenCalled());
  });
});

describe('SteamPaymentFields e a nota "convertida em lembrança"', () => {
  test('SteamPaymentFields: preço sempre; cotação só quando `fxVisible`', () => {
    const props = { steamStore: { name: 'Steam', currency: 'EUR' as const }, priceText: '', onPriceChange: vi.fn(), fxText: '', fxDefault: 0.9, onFxChange: vi.fn() };
    const { rerender } = renderUi(<SteamPaymentFields {...props} fxVisible />, { client: client() });
    expect(screen.getByLabelText(/Price paid \(EUR\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/USD→EUR rate/)).toBeInTheDocument();
    rerender(<SteamPaymentFields {...props} fxVisible={false} />);
    expect(screen.queryByLabelText(/USD→EUR rate/)).toBeNull();
  });

  test('GeneratedFromNote mostra a data da conversão ativa e some sem ela', () => {
    const { rerender } = renderUi(<GeneratedFromNote item={makeItem({ convertedToSouvenir: { operationId: 3, occurredAt: '2026-12-10T12:00:00.000Z' } })} />, { client: client() });
    expect(screen.getByText(/converted to Souvenir on/)).toBeInTheDocument();
    rerender(<GeneratedFromNote item={makeItem({ convertedToSouvenir: null })} />);
    expect(screen.queryByText(/converted to Souvenir on/)).toBeNull();
  });
});

describe('histórico da conversão (15.2)', () => {
  const operation = (extra: Record<string, unknown> = {}) => ({
    id: 11, kind: 'SOUVENIR_CONVERSION', outcome: 'TRANSFERRED', occurredAt: '2026-12-10T12:00:00.000Z', undoneAt: null, note: null, role: 'TARGET',
    counterparts: [{ itemId: 9, name: 'Souvenir-O-Matic Tokens', localizedName: null, role: 'CONSUMED', status: 'CONSUMIDO' }],
    undoable: true, undoBlockedReason: null,
    detail: {
      container: null, decision: null, undoneGenerated: null,
      souvenir: {
        previousVariant: 'NORMAL', payment: { priceCents: 1250, currency: 'USD', fxRate: null, storeId: 2 }, paymentUndone: false,
        removedStickers: [{ catalogId: 's-1', name: 'Old', slot: 0, origin: 'CAME_WITH' }],
        addedStickers: [{ catalogId: 'g-1', name: 'Gold 1', slot: null }, { catalogId: 'g-2', name: 'Gold 2', slot: null }], tokenItemId: 9,
      },
    },
    ...extra,
  });

  test('mostra o valor pago, os stickers, a unidade de tokens traduzida e o desfazer próprio', async () => {
    api.listItemOperations.mockResolvedValue([operation()]);
    api.undoOperation.mockResolvedValue({ operation: {}, items: [] });
    renderUi(<ItemOperationsList item={makeItem({ id: 7 })} />, { client: client() });
    expect(await screen.findByText(/Converted to Souvenir/)).toBeInTheDocument();
    expect(screen.getByText(/paid \$12\.50 in tokens/)).toBeInTheDocument();
    expect(screen.getByText(/stickers removed: 1/)).toBeInTheDocument();
    expect(screen.getByText(/golden stickers added: 2/)).toBeInTheDocument();
    expect(screen.getByText(/Souvenir-O-Matic Tokens/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo conversion' }));
    expect(await screen.findByText('Undo the conversion to Souvenir?')).toBeInTheDocument();
  });

  test('desfeita: mostra o pagamento devolvido e não oferece desfazer', async () => {
    api.listItemOperations.mockResolvedValue([operation({
      undoneAt: '2026-12-11T12:00:00.000Z', undoable: false,
      detail: { container: null, decision: null, undoneGenerated: null, souvenir: { previousVariant: 'NORMAL', payment: { priceCents: 1250, currency: 'USD', fxRate: null, storeId: 2 }, paymentUndone: true, removedStickers: [], addedStickers: [], tokenItemId: null } },
    })]);
    renderUi(<ItemOperationsList item={makeItem({ id: 7 })} />, { client: client() });
    expect(await screen.findByText(/payment of \$12\.50 returned/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo conversion' })).toBeNull();
  });
});
