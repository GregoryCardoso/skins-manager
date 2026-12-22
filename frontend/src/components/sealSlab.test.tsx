// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { itemDisplayName } from '@/lib/itemName';
import { makeItem } from '@/lib/testFixtures';
import { renderUi } from '@/test/renderUi';
import type { SlabSealOptions } from '@/types/api';

const api = vi.hoisted(() => ({
  getSlabSealOptions: vi.fn(),
  sealSlab: vi.fn(),
  listItemOperations: vi.fn(),
  undoOperation: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));

import GeneratedFromNote from './GeneratedFromNote';
import ItemOperationsList from './ItemOperationsList';
import SealSlabModal from './SealSlabModal';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = (extra: Partial<SlabSealOptions> = {}): SlabSealOptions => ({
  eligible: true, reason: null, steamStore: { id: 2, name: 'Steam', currency: 'USD' }, defaultFxRate: null,
  sticker: { name: 'Sticker | Titan | Katowice 2014', localizedName: null, imageUrl: null, effectiveCostUsdCents: 1000, costEstimated: false, tradeUnlockAt: null, saleState: 'FOR_SALE' },
  slab: { name: 'Sticker Slab | Titan | Katowice 2014', localizedName: null }, earliestDate: '2026-11-01T12:00:00.000Z', ...extra,
});
const sticker = () => makeItem({ id: 7, name: 'Sticker | Titan | Katowice 2014', category: 'STICKER', slabSeal: { allowed: true } });
const open = (onDone = vi.fn(), onGone = vi.fn()) =>
  renderUi(<SealSlabModal item={sticker()} onClose={vi.fn()} onDone={onDone} onGone={onGone} />, { client: client() });

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
});
afterEach(cleanup);

describe('SealSlabModal (15.3)', () => {
  test('mostra o sticker, o nome do slab, o resumo com o custo e o campo obrigatório do valor', async () => {
    api.getSlabSealOptions.mockResolvedValue(options());
    open();
    expect(await screen.findByText('→ Sticker Slab | Titan | Katowice 2014')).toBeInTheDocument();
    expect(screen.getByText(/Its cost \(\$10\.00\) goes up by the price of the empty slab/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Price paid \(USD\)/)).toBeRequired();
    expect(screen.getByLabelText(/Trade lock end/)).toHaveValue(''); // sem padrão
  });

  test('sem loja Steam: aviso com o atalho para Lojas e botão desabilitado', async () => {
    api.getSlabSealOptions.mockResolvedValue(options({ steamStore: null }));
    open();
    expect(await screen.findByText(/choose your Steam store on the Stores page/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Stores' })).toHaveAttribute('href', '/stores');
    expect(screen.getByRole('button', { name: 'Seal in Sticker Slab' })).toBeDisabled();
  });

  test.each([
    ['CATEGORY', 'Only stickers can be sealed in a Sticker Slab.'],
    ['CATALOG_REQUIRED', 'Edit the item and pick the sticker from the catalog before sealing it in a Sticker Slab.'],
    ['NAME_NOT_SUPPORTED', 'This sticker cannot be sealed: its catalog name does not match a Sticker Slab.'],
    ['NOT_IN_STOCK', 'Only items in stock can be sealed in a Sticker Slab.'],
    ['CONSUMED', 'This unit was consumed. Undo the operation first.'],
  ] as const)('inelegível (%s): explica pelo motivo e bloqueia o envio', async (reason, text) => {
    api.getSlabSealOptions.mockResolvedValue(options({ eligible: false, reason }));
    open();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Seal in Sticker Slab' })).toBeDisabled();
  });

  test('Steam fora do USD: mostra a cotação com o padrão do backend', async () => {
    api.getSlabSealOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.2 }));
    open();
    expect(await screen.findByLabelText(/Price paid \(BRL\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/USD→BRL rate/)).toHaveValue('5.2');
  });

  test('Steam em moeda sem casas (JPY): valor inteiro vira centavos x100 no corpo', async () => {
    api.getSlabSealOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'JPY' }, defaultFxRate: 150 }));
    api.sealSlab.mockResolvedValue({ operation: {}, slabItem: sticker(), stickerItemId: 7, emptySlabItemId: 9 });
    open();
    await userEvent.type(await screen.findByLabelText(/Price paid \(JPY\)/), '300');
    await userEvent.click(screen.getByRole('button', { name: 'Seal in Sticker Slab' }));
    await waitFor(() => expect(api.sealSlab).toHaveBeenCalledTimes(1));
    expect(api.sealSlab.mock.calls[0][1]).toMatchObject({ paidPriceCents: 30000, fxRateAtPurchase: 150 });
  });

  test('valor vazio não envia; valor 0 envia, e o sucesso lembra de usar "Apply from stock" na arma', async () => {
    api.getSlabSealOptions.mockResolvedValue(options());
    api.sealSlab.mockResolvedValue({ operation: {}, slabItem: sticker(), stickerItemId: 7, emptySlabItemId: 9 });
    const onDone = vi.fn();
    open(onDone);
    const submit = await screen.findByRole('button', { name: 'Seal in Sticker Slab' });
    await userEvent.click(submit);
    expect(api.sealSlab).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/Price paid \(USD\)/), '0');
    await userEvent.click(submit);
    await waitFor(() => expect(api.sealSlab).toHaveBeenCalledTimes(1));
    expect(api.sealSlab.mock.calls[0][0]).toBe(7);
    expect(api.sealSlab.mock.calls[0][1]).toMatchObject({ paidPriceCents: 0 });
    expect('tradeUnlockAt' in api.sealSlab.mock.calls[0][1]).toBe(false);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      `${itemDisplayName(sticker())} was sealed in a Sticker Slab. To hang it on a weapon, use "Apply from stock" on the weapon.`
    ));
  });

  test('erro de preço do backend (campo paidPriceCents, remapeado pelo backend) cai no campo do valor pago', async () => {
    const { ApiRequestError } = await import('@/services/api');
    api.getSlabSealOptions.mockResolvedValue(options());
    api.sealSlab.mockRejectedValue(new ApiRequestError('INVALID_AMOUNT', 'x', 400, { field: 'paidPriceCents', params: { maxCents: 10000000000, currency: 'USD' } }));
    open();
    await userEvent.type(await screen.findByLabelText(/Price paid \(USD\)/), '99999999');
    await userEvent.click(screen.getByRole('button', { name: 'Seal in Sticker Slab' }));
    const field = await screen.findByLabelText(/Price paid \(USD\)/);
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByRole('button', { name: 'Seal in Sticker Slab' })).toBeEnabled();
  });

  test('erro de data do backend vai para o campo da data (traduzido)', async () => {
    const { ApiRequestError } = await import('@/services/api');
    api.getSlabSealOptions.mockResolvedValue(options());
    api.sealSlab.mockRejectedValue(new ApiRequestError('OPERATION_DATE_INVALID', 'x', 422, { field: 'sealedAt', params: { reason: 'FUTURE' } }));
    open();
    await userEvent.type(await screen.findByLabelText(/Price paid \(USD\)/), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Seal in Sticker Slab' }));
    await waitFor(() => expect(screen.getByLabelText(/Sealing date/)).toHaveAttribute('aria-invalid', 'true'));
  });

  test('erro de trade lock antes da selagem é traduzido pelo motivo', async () => {
    const { ApiRequestError } = await import('@/services/api');
    api.getSlabSealOptions.mockResolvedValue(options());
    api.sealSlab.mockRejectedValue(new ApiRequestError('OPERATION_DATE_INVALID', 'x', 422, { field: 'tradeUnlockAt', params: { reason: 'TRADE_UNLOCK_BEFORE_SEALED', tradeUnlockAt: '2026-11-14T12:00:00.000Z' } }));
    open();
    await userEvent.type(await screen.findByLabelText(/Price paid \(USD\)/), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Seal in Sticker Slab' }));
    expect((await screen.findAllByText('The trade lock end cannot be before the sealing.')).length).toBeGreaterThan(0);
  });

  test('regra do backend (SLAB_SEAL_NOT_ALLOWED + reason) traduzida por motivo', async () => {
    const { ApiRequestError } = await import('@/services/api');
    api.getSlabSealOptions.mockResolvedValue(options());
    api.sealSlab.mockRejectedValue(new ApiRequestError('SLAB_SEAL_NOT_ALLOWED', 'x', 422, { params: { reason: 'CATALOG_REQUIRED' } }));
    open();
    await userEvent.type(await screen.findByLabelText(/Price paid \(USD\)/), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Seal in Sticker Slab' }));
    expect((await screen.findAllByText(/pick the sticker from the catalog before sealing/)).length).toBeGreaterThan(0);
  });

  test('sticker que sumiu (ITEM_NOT_FOUND): avisa pelo onGone', async () => {
    const { ApiRequestError } = await import('@/services/api');
    api.getSlabSealOptions.mockResolvedValue(options());
    api.sealSlab.mockRejectedValue(new ApiRequestError('ITEM_NOT_FOUND', 'x', 404));
    const onGone = vi.fn();
    open(vi.fn(), onGone);
    await userEvent.type(await screen.findByLabelText(/Price paid \(USD\)/), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Seal in Sticker Slab' }));
    await waitFor(() => expect(onGone).toHaveBeenCalled());
  });

  test('loja Steam removida no meio (STEAM_STORE_REQUIRED): mostra o aviso traduzido', async () => {
    const { ApiRequestError } = await import('@/services/api');
    api.getSlabSealOptions.mockResolvedValue(options());
    api.sealSlab.mockRejectedValue(new ApiRequestError('STEAM_STORE_REQUIRED', 'x', 409));
    open();
    await userEvent.type(await screen.findByLabelText(/Price paid \(USD\)/), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Seal in Sticker Slab' }));
    expect((await screen.findAllByText(/choose your Steam store on the Stores page/)).length).toBeGreaterThan(0);
  });
});

describe('nota "selado de <sticker>" (15.3)', () => {
  test('GeneratedFromNote mostra "sealed from" para o slab selado', () => {
    const item = makeItem({
      category: 'OUTRO', name: 'Sticker Slab | Titan | Katowice 2014',
      generatedFrom: { operationId: 3, occurredAt: '2026-12-10T12:00:00.000Z', kind: 'SEAL_SLAB', container: null, decision: null, containerName: 'Sticker | Titan | Katowice 2014', keyName: null },
    });
    renderUi(<GeneratedFromNote item={item} />, { client: client() });
    expect(screen.getByText('sealed from Sticker | Titan | Katowice 2014')).toBeInTheDocument();
  });
});

describe('histórico da selagem (15.3)', () => {
  const operation = (extra: Record<string, unknown> = {}) => ({
    id: 11, kind: 'SEAL_SLAB', outcome: 'TRANSFERRED', occurredAt: '2026-12-10T12:00:00.000Z', undoneAt: null, note: null, role: 'CREATED',
    counterparts: [
      { itemId: 5, name: 'Sticker | Titan | Katowice 2014', localizedName: null, role: 'CONSUMED', status: 'CONSUMIDO' },
      { itemId: 9, name: 'Sticker Slab', localizedName: null, role: 'CONSUMED', status: 'CONSUMIDO' },
    ],
    undoable: true, undoBlockedReason: null,
    detail: {
      container: null, decision: null, undoneGenerated: null,
      seal: { stickerItemId: 5, slabItemId: 7, stickerName: 'Sticker | Titan | Katowice 2014', payment: { priceCents: 1250, currency: 'USD', fxRate: null, storeId: 2 }, paymentUndone: false },
    },
    ...extra,
  });

  test('mostra o valor pago, o slab vazio traduzido e o desfazer próprio', async () => {
    api.listItemOperations.mockResolvedValue([operation()]);
    api.undoOperation.mockResolvedValue({ operation: {}, items: [] });
    renderUi(<ItemOperationsList item={makeItem({ id: 7 })} />, { client: client() });
    expect(await screen.findByText(/Sealed in Sticker Slab/)).toBeInTheDocument();
    expect(screen.getByText(/paid \$12\.50 for the empty slab/)).toBeInTheDocument();
    expect(screen.getByText(/Sticker Slab \(empty\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo sealing' }));
    expect(await screen.findByText('Undo the sealing in the Sticker Slab?')).toBeInTheDocument();
  });

  test('desfeita: mostra o pagamento devolvido e não oferece desfazer', async () => {
    api.listItemOperations.mockResolvedValue([operation({
      undoneAt: '2026-12-11T12:00:00.000Z', undoable: false,
      detail: { container: null, decision: null, undoneGenerated: null, seal: { stickerItemId: 5, slabItemId: 7, stickerName: 'x', payment: { priceCents: 1250, currency: 'USD', fxRate: null, storeId: 2 }, paymentUndone: true } },
    })]);
    renderUi(<ItemOperationsList item={makeItem({ id: 7 })} />, { client: client() });
    expect(await screen.findByText(/payment of \$12\.50 returned/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo sealing' })).toBeNull();
  });

  test('sticker consumido: "Consumed on <data>: sealed into <slab>"', async () => {
    api.listItemOperations.mockResolvedValue([]);
    const consumed = makeItem({
      id: 5, status: 'CONSUMIDO',
      consumedIn: { operationId: 11, occurredAt: '2026-12-10T12:00:00.000Z', kind: 'SEAL_SLAB', lost: false, targetItemId: 7, targetName: 'Sticker Slab | Titan | Katowice 2014' },
    });
    renderUi(<ItemOperationsList item={consumed} />, { client: client() });
    expect(await screen.findByText(/sealed into Sticker Slab \| Titan \| Katowice 2014/)).toBeInTheDocument();
  });
});
