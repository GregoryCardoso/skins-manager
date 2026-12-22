// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { queryKeys } from '@/lib/queryKeys';
import { makeItem, STORES } from '@/lib/testFixtures';
import { renderUi } from '@/test/renderUi';
import type { ItemGroup, ItemView, SlabSealOptions } from '@/types/api';

// QA da 15.3 (D407, D408): lacunas do frontend da selagem no Sticker Slab. Tudo com a API simulada (sem rede, sem banco).
const api = vi.hoisted(() => ({ getSlabSealOptions: vi.fn(), sealSlab: vi.fn() }));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));

import { ApiRequestError } from '@/services/api';
import InventoryGroupTable from './InventoryGroupTable';
import InventoryTable from './InventoryTable';
import ItemRowActions, { type UnitRowHandlers } from './inventory/ItemRowActions';
import SealSlabModal from './SealSlabModal';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = (extra: Partial<SlabSealOptions> = {}): SlabSealOptions => ({
  eligible: true, reason: null, steamStore: { id: 2, name: 'Steam', currency: 'USD' }, defaultFxRate: null,
  sticker: { name: 'Sticker | Titan | Katowice 2014', localizedName: null, imageUrl: null, effectiveCostUsdCents: 1000, costEstimated: false, tradeUnlockAt: null, saleState: 'FOR_SALE' },
  slab: { name: 'Sticker Slab | Titan | Katowice 2014', localizedName: null }, earliestDate: '2026-11-01T12:00:00.000Z', ...extra,
});
const sticker = (extra: Partial<ItemView> = {}) => makeItem({ id: 7, name: 'Sticker | Titan | Katowice 2014', category: 'STICKER', slabSeal: { allowed: true }, ...extra });
const PRICE = /Price paid \(/;
const SUBMIT = 'Seal in Sticker Slab';
const openModal = (qc = client(), onDone = vi.fn()) => {
  renderUi(<SealSlabModal item={sticker()} onClose={vi.fn()} onDone={onDone} onGone={vi.fn()} />, { client: qc });
  return { onDone };
};
const lastBody = () => api.sealSlab.mock.calls.at(-1)![1] as Record<string, unknown>;

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.sealSlab.mockResolvedValue({ operation: {}, slabItem: sticker(), stickerItemId: 7, emptySlabItemId: 9 });
});
afterEach(cleanup);

describe('invalidação (item.sealSlab)', () => {
  test('depois de selar, inventário, vendas, lojas, saldos, lucro real, histórico e valor de mercado são invalidados', async () => {
    api.getSlabSealOptions.mockResolvedValue(options());
    const qc = client();
    const seeded: Record<string, readonly unknown[]> = {
      inventario: queryKeys.items.list({ status: 'EM_ESTOQUE' }),
      agrupado: queryKeys.items.groups({ view: 'grouped' }),
      historicoDoItem: queryKeys.items.operations(7),
      vendas: queryKeys.sales.list({ period: '30d' }),
      estatisticas: queryKeys.sales.stats({ period: '30d' }),
      lojas: queryKeys.stores.all,
      saldos: queryKeys.storeBalances.current,
      lucroReal: queryKeys.profitSummary.all,
      mercado: queryKeys.marketValues.summary,
      importacoes: queryKeys.imports.batches,
    };
    for (const key of Object.values(seeded)) qc.setQueryData(key, { stale: true });
    qc.setQueryData(queryKeys.catalog.status, { stale: true });
    openModal(qc);
    await userEvent.type(await screen.findByLabelText(PRICE), '1');
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }));
    await waitFor(() => expect(api.sealSlab).toHaveBeenCalledTimes(1));
    for (const [name, key] of Object.entries(seeded)) {
      await waitFor(() => expect(qc.getQueryState(key)?.isInvalidated, name).toBe(true));
    }
    expect(qc.getQueryState(queryKeys.catalog.status)?.isInvalidated).toBe(false);
  });

  test('falha de validação do campo não invalida; erro de estado (ITEM_CONSUMED) invalida para recarregar', async () => {
    api.getSlabSealOptions.mockResolvedValue(options());
    const qc = client();
    qc.setQueryData(queryKeys.profitSummary.all, { stale: true });
    api.sealSlab.mockRejectedValueOnce(new ApiRequestError('FIELD_TOO_LONG', 'x', 422, { field: 'note', params: { maxLength: 500 } }));
    openModal(qc);
    await userEvent.type(await screen.findByLabelText(PRICE), '1');
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }));
    await waitFor(() => expect(api.sealSlab).toHaveBeenCalledTimes(1));
    await screen.findAllByRole('alert');
    expect(qc.getQueryState(queryKeys.profitSummary.all)?.isInvalidated).toBe(false);

    api.sealSlab.mockRejectedValueOnce(new ApiRequestError('ITEM_CONSUMED', 'x', 409, { params: { itemId: 7 } }));
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }));
    await waitFor(() => expect(api.sealSlab).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(qc.getQueryState(queryKeys.profitSummary.all)?.isInvalidated).toBe(true));
  });
});

describe('modal: cotação e erros de valor', () => {
  test('Steam BRL: a cotação padrão do backend vai no corpo; a digitada a substitui', async () => {
    api.getSlabSealOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.2 }));
    openModal();
    await userEvent.type(await screen.findByLabelText(PRICE), '10,50');
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }));
    await waitFor(() => expect(api.sealSlab).toHaveBeenCalledTimes(1));
    expect(lastBody()).toMatchObject({ paidPriceCents: 1050, fxRateAtPurchase: 5.2 });
    cleanup();
    openModal();
    const fx = await screen.findByLabelText(/USD→BRL rate/);
    await userEvent.clear(fx);
    await userEvent.type(fx, '4.8');
    await userEvent.type(screen.getByLabelText(PRICE), '3');
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }));
    await waitFor(() => expect(api.sealSlab).toHaveBeenCalledTimes(2));
    expect(lastBody()).toMatchObject({ paidPriceCents: 300, fxRateAtPurchase: 4.8 });
  });

  test('Steam em USD: o corpo nunca leva a cotação', async () => {
    api.getSlabSealOptions.mockResolvedValue(options());
    openModal();
    expect(screen.queryByLabelText(/rate/)).toBeNull();
    await userEvent.type(await screen.findByLabelText(PRICE), '2');
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }));
    await waitFor(() => expect(api.sealSlab).toHaveBeenCalledTimes(1));
    expect('fxRateAtPurchase' in lastBody()).toBe(false);
  });

  test('AMOUNT_PRECISION_INVALID (campo paidPriceCents, remapeado pelo backend) cai no campo do valor pago, não no topo', async () => {
    api.getSlabSealOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'JPY' }, defaultFxRate: 150 }));
    api.sealSlab.mockRejectedValue(new ApiRequestError('AMOUNT_PRECISION_INVALID', 'x', 400, { field: 'paidPriceCents', params: { currency: 'JPY', unitCents: 100 } }));
    openModal();
    await userEvent.type(await screen.findByLabelText(/Price paid \(JPY\)/), '300');
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }));
    await waitFor(() => expect(screen.getByLabelText(/Price paid \(JPY\)/)).toHaveAttribute('aria-invalid', 'true'));
  });

  test('FX_RATE_REQUIRED (campo fxRateAtPurchase) cai no campo da cotação', async () => {
    api.getSlabSealOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: null }));
    api.sealSlab.mockRejectedValue(new ApiRequestError('FX_RATE_REQUIRED', 'x', 400, { field: 'fxRateAtPurchase' }));
    openModal();
    await userEvent.type(await screen.findByLabelText(PRICE), '3');
    await userEvent.type(screen.getByLabelText(/USD→BRL rate/), '5');
    await userEvent.click(screen.getByRole('button', { name: SUBMIT }));
    await waitFor(() => expect(screen.getByLabelText(/USD→BRL rate/)).toHaveAttribute('aria-invalid', 'true'));
  });

  test('erro de carregar a prévia: aviso com tentar de novo e envio bloqueado', async () => {
    api.getSlabSealOptions.mockRejectedValue(new ApiRequestError('ITEM_NOT_FOUND', 'x', 404));
    openModal();
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: SUBMIT })).toBeDisabled();
  });

  test('o botão fica carregando e não envia duas vezes durante o envio', async () => {
    api.getSlabSealOptions.mockResolvedValue(options());
    let resolve: (v: unknown) => void = () => {};
    api.sealSlab.mockReturnValue(new Promise((r) => { resolve = r; }));
    openModal();
    await userEvent.type(await screen.findByLabelText(PRICE), '1');
    const submit = screen.getByRole('button', { name: SUBMIT });
    await userEvent.click(submit);
    await userEvent.click(submit);
    expect(api.sealSlab).toHaveBeenCalledTimes(1);
    resolve({ operation: {}, slabItem: sticker(), stickerItemId: 7, emptySlabItemId: 9 });
  });
});

describe('menu "Selar no Sticker Slab"', () => {
  const baseHandlers = (extra: Partial<UnitRowHandlers> = {}): UnitRowHandlers => ({
    onEdit: vi.fn(), onSell: vi.fn(), onUnsell: vi.fn(), onDelete: vi.fn(), onHistory: vi.fn(), onOffSale: vi.fn(), onForSale: vi.fn(), ...extra,
  });
  const LIMITS = { fastTurnoverDays: 7, slowItemDays: 21 };
  const itemMenu = async (item: ItemView, handlers = baseHandlers({ onSealSlab: vi.fn() })) => {
    renderUi(<ItemRowActions item={item} handlers={handlers} />);
    await userEvent.click(screen.getByRole('button', { name: /More actions/ }));
    await screen.findAllByRole('menuitem');
    return handlers;
  };
  const entry = () => screen.queryByRole('menuitem', { name: /^Seal in Sticker Slab/ });

  test('sticker elegível: habilitada; clicar chama o manipulador com a unidade', async () => {
    const item = sticker();
    const handlers = await itemMenu(item);
    expect(entry()).not.toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(entry()!);
    expect(handlers.onSealSlab).toHaveBeenCalledWith(item);
  });

  test.each([
    ['CATALOG_REQUIRED', 'Edit the item and pick the sticker from the catalog before sealing it in a Sticker Slab.'],
    ['NAME_NOT_SUPPORTED', 'This sticker cannot be sealed: its catalog name does not match a Sticker Slab.'],
  ] as const)('legado (%s): visível, desabilitada com o motivo, e clicar não chama o manipulador', async (reason, text) => {
    const handlers = await itemMenu(sticker({ slabSeal: { allowed: false, reason } }));
    expect(entry()).toHaveAttribute('aria-disabled', 'true');
    expect(within(entry()!).getByText(text)).toBeInTheDocument();
    await userEvent.click(entry()!);
    expect(handlers.onSealSlab).not.toHaveBeenCalled();
  });

  test.each([
    ['sticker vendido', sticker({ status: 'VENDIDO' })],
    ['sticker consumido', sticker({ status: 'CONSUMIDO', slabSeal: null })],
    ['sticker consumido mesmo com o campo (API fora do contrato)', sticker({ status: 'CONSUMIDO' })],
    ['skin', makeItem({ category: 'SKIN', slabSeal: null })],
    ['pingente', makeItem({ category: 'PINGENTE', slabSeal: null })],
    ['patch', makeItem({ category: 'PATCH', slabSeal: null })],
    ['slab solto (OUTRO)', makeItem({ category: 'OUTRO', name: 'Sticker Slab | Titan | Katowice 2014', slabSeal: null })],
    ['slab vazio consumido', makeItem({ category: 'OUTRO', name: 'Sticker Slab', status: 'CONSUMIDO', slabSeal: null })],
  ])('ausente em %s', async (_name, item) => {
    await itemMenu(item);
    expect(entry()).toBeNull();
  });

  test('sem o manipulador (página de vendas) a entrada não aparece', async () => {
    await itemMenu(sticker(), baseHandlers());
    expect(entry()).toBeNull();
  });

  test('inventário individual: só o sticker elegível tem a ação', async () => {
    const onSealSlab = vi.fn();
    const item = sticker();
    renderUi(
      <InventoryTable items={[item, makeItem({ id: 8, category: 'SKIN', slabSeal: null })]} stores={STORES}
        handlers={baseHandlers({ onSealSlab })} limits={LIMITS} density="compact" order="desc" onOrderChange={() => {}} />,
      { client: client() },
    );
    const menus = screen.getAllByRole('button', { name: /More actions/ });
    await userEvent.click(menus[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: SUBMIT }));
    expect(onSealSlab).toHaveBeenCalledWith(item);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(menus[1]);
    await screen.findAllByRole('menuitem');
    expect(screen.queryByRole('menuitem', { name: SUBMIT })).toBeNull();
  });

  test('inventário agrupado: as unidades expandidas têm a ação; a linha do grupo não', async () => {
    const onSealSlab = vi.fn();
    const unit = sticker({ id: 1 });
    const group: ItemGroup = {
      key: 'k1', name: 'Sticker | Titan | Katowice 2014', category: 'STICKER', variant: null, exterior: null, phase: null, catalog: null, quantity: 1, totalCostUsdCents: 100,
      avgCostUsdCents: 100, costUsesRecordedFx: false, approxCurrency: 'USD', approx: null, componentUnits: 0, stagnantCount: 0,
      stock: { total: 1, forSale: 1, tradeLocked: 0, offSale: 0, nextUnlockAt: null }, units: [unit],
    };
    renderUi(
      <InventoryGroupTable groups={[group]} stores={STORES} handlers={baseHandlers({ onSealSlab })} limits={LIMITS} density="compact"
        order="desc" onOrderChange={() => {}} onToggle={() => {}} expandedKeys={new Set(['k1'])} />,
      { client: client() },
    );
    const unitRow = document.querySelector('tr[data-row-id="1"]') as HTMLElement;
    await userEvent.click(within(unitRow).getByRole('button', { name: /More actions/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: SUBMIT }));
    expect(onSealSlab).toHaveBeenCalledWith(unit);
    await userEvent.keyboard('{Escape}');
    const groupRow = document.querySelector('tr[data-row-id="k1"]') as HTMLElement;
    await userEvent.click(within(groupRow).getByRole('button', { name: /More actions/ }));
    await screen.findAllByRole('menuitem');
    expect(screen.queryByRole('menuitem', { name: SUBMIT })).toBeNull();
  });
});
