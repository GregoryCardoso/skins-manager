// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { queryKeys } from '@/lib/queryKeys';
import { makeItem, makeStore, STORES } from '@/lib/testFixtures';
import { loadMessages, renderUi } from '@/test/renderUi';
import type { ItemGroup, ItemView, Language, OpenOptions, SouvenirOptions } from '@/types/api';

// QA da 15.2 (D398, D399): conversão em lembrança no frontend. Tudo com a API simulada (sem rede, sem banco).
const api = vi.hoisted(() => ({
  getSouvenirOptions: vi.fn(),
  convertToSouvenir: vi.fn(),
  getOpenOptions: vi.fn(),
  openContainer: vi.fn(),
  getCatalogStatus: vi.fn(),
  searchCatalog: vi.fn(),
  listItemOperations: vi.fn(),
  undoOperation: vi.fn(),
  updateItem: vi.fn(),
  scrapeOffComponent: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));
// O seletor de sticker do catálogo vira um botão: cada campo (Autograph sticker, Sticker 5...) escolhe um sticker com id `cat-<rótulo>`.
vi.mock('@/components/item/CatalogCombobox', () => ({
  default: ({ label, onSelect }: { label: string; onSelect: (item: unknown) => void }) => (
    <button type="button" onClick={() => onSelect({ id: `cat-${label}`, name: `Gold ${label}`, localizedName: null, imageUrl: null })}>{`pick ${label}`}</button>
  ),
}));

import { ApiRequestError } from '@/services/api';
import InventoryGroupTable from './InventoryGroupTable';
import InventoryTable from './InventoryTable';
import ConvertSouvenirModal from './ConvertSouvenirModal';
import ItemFormModal from './ItemFormModal';
import ItemOperationsList from './ItemOperationsList';
import OpenContainerModal from './OpenContainerModal';
import { ItemNameCell } from './inventory/ItemNameCell';
import ItemRowActions, { type UnitRowHandlers } from './inventory/ItemRowActions';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = (extra: Partial<SouvenirOptions> = {}): SouvenirOptions => ({
  eligible: true, reason: null, steamStore: { id: 2, name: 'Steam', currency: 'USD' }, defaultFxRate: null,
  weapon: { effectiveCostUsdCents: 1000, costEstimated: false, tradeUnlockAt: null, saleState: 'FOR_SALE' },
  removedStickers: [], keptHanging: null, earliestDate: '2026-11-01T12:00:00.000Z', ...extra,
});
const weapon = (extra: Partial<ItemView> = {}) => makeItem({ id: 7, name: 'AK-47 | Redline', category: 'SKIN', variant: 'NORMAL', souvenirConversion: { allowed: true }, ...extra });
const PRICE = /Price paid \(/;

function openModal(item: ItemView = weapon(), queryClient = client()) {
  const handlers = { onClose: vi.fn(), onDone: vi.fn(), onGone: vi.fn() };
  renderUi(<ConvertSouvenirModal item={item} {...handlers} />, { client: queryClient });
  return { ...handlers, queryClient };
}
const submitButton = () => screen.findByRole('button', { name: 'Convert to Souvenir' });
const lastBody = () => api.convertToSouvenir.mock.calls.at(-1)![1] as Record<string, unknown>;

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getCatalogStatus.mockResolvedValue({ countsBySource: { PATCHES: 0 } });
  api.searchCatalog.mockResolvedValue({ items: [], meta: { catalogUpdatedAt: null, total: 0 } });
  api.listItemOperations.mockResolvedValue([]);
  api.convertToSouvenir.mockResolvedValue({ operation: {}, item: weapon(), tokenItemId: 9 });
});
afterEach(cleanup);

// ---------------------------------------------------------------------------------------------------------------------------------
describe('regressão do OpenContainerModal depois da extração do SteamPaymentFields', () => {
  const terminal = makeItem({
    id: 10, name: 'Terminal', category: 'CAIXA',
    openable: { kind: 'TERMINAL', compatibleKeys: 0, otherKeysInStock: 0, otherKeyNames: [], requiredKeyName: null },
  });
  const openOptions = (extra: Partial<OpenOptions> = {}): OpenOptions => ({
    kind: 'TERMINAL', containerName: 'Terminal', requiredKeyName: null, keys: [], otherKeysInStock: 0, steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: 5, ...extra,
  });
  async function buy(extra: Partial<OpenOptions> = {}) {
    api.getOpenOptions.mockResolvedValue(openOptions(extra));
    api.openContainer.mockResolvedValue({ operation: {}, generatedItem: makeItem({ id: 77 }), consumedItemIds: [10] });
    const onDone = vi.fn();
    renderUi(<OpenContainerModal item={terminal} stores={STORES} onClose={vi.fn()} onDone={onDone} onGone={vi.fn()} onRegisterKey={vi.fn()} />, { client: client() });
    await userEvent.click(await screen.findByRole('radio', { name: 'Buy the item' }));
    await userEvent.click(screen.getByRole('button', { name: 'Item not in the catalog' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Dummy');
    return onDone;
  }

  test('USD: só o preço (sem cotação); o corpo leva o valor em centavos e nenhuma cotação', async () => {
    await buy({ steamStore: { id: 2, name: 'Steam', currency: 'USD' }, defaultFxRate: null });
    expect(screen.queryByLabelText(/rate/)).toBeNull();
    await userEvent.type(screen.getByLabelText(PRICE), '2.5');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(api.openContainer).toHaveBeenCalledTimes(1));
    const body = api.openContainer.mock.calls[0][1];
    expect(body).toMatchObject({ decision: 'BUY', paidPriceCents: 250 });
    expect(body).not.toHaveProperty('fxRateAtPurchase');
  });

  test('BRL: a cotação padrão vem preenchida, a digitada vale e o texto de ajuda aparece; erro de preço vazio fica no campo', async () => {
    await buy();
    expect(screen.getByLabelText(/USD→BRL rate/)).toHaveValue('5');
    expect(screen.getByText('Paid in the Steam store: Steam (BRL)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByLabelText(PRICE)).toHaveAttribute('aria-invalid', 'true');
    expect(api.openContainer).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(PRICE), '10');
    await userEvent.clear(screen.getByLabelText(/USD→BRL rate/));
    await userEvent.type(screen.getByLabelText(/USD→BRL rate/), '5.4');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(api.openContainer).toHaveBeenCalledTimes(1));
    expect(api.openContainer.mock.calls[0][1]).toMatchObject({ paidPriceCents: 1000, fxRateAtPurchase: 5.4 });
  });

  test('terminal comprado: erro de preço do backend (field=paidPriceCents, remapeado de purchasePriceCents) cai no campo do preço, não no aviso do topo', async () => {
    await buy({ steamStore: { id: 2, name: 'Steam', currency: 'USD' }, defaultFxRate: null });
    api.openContainer.mockRejectedValue(new ApiRequestError('INVALID_AMOUNT', 'x', 400, { field: 'paidPriceCents', params: { maxCents: 10000000000, currency: 'USD' } }));
    await userEvent.type(screen.getByLabelText(PRICE), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(api.openContainer).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText(PRICE)).toHaveAttribute('aria-invalid', 'true'));
  });

  test('JPY: preço inteiro em ienes (x100 nos centavos) e decimal recusado no campo', async () => {
    await buy({ steamStore: { id: 2, name: 'Steam', currency: 'JPY' }, defaultFxRate: 150 });
    await userEvent.type(screen.getByLabelText(PRICE), '12.5');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByLabelText(PRICE)).toHaveAttribute('aria-invalid', 'true');
    expect(api.openContainer).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText(PRICE));
    await userEvent.type(screen.getByLabelText(PRICE), '1500');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(api.openContainer).toHaveBeenCalledTimes(1));
    expect(api.openContainer.mock.calls[0][1]).toMatchObject({ paidPriceCents: 150000, fxRateAtPurchase: 150 });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('menu "Converter em lembrança" (inventário individual, agrupado e unidade)', () => {
  const baseHandlers = (extra: Partial<UnitRowHandlers> = {}): UnitRowHandlers => ({
    onEdit: vi.fn(), onSell: vi.fn(), onUnsell: vi.fn(), onDelete: vi.fn(), onHistory: vi.fn(), onOffSale: vi.fn(), onForSale: vi.fn(), ...extra,
  });
  const LIMITS = { fastTurnoverDays: 7, slowItemDays: 21 };
  const LOCK = { isLocked: true, remainingMs: 86_400_000, formatted: '1d', tradeUnlockAt: '2026-12-30T00:00:00.000Z' };
  const itemMenu = async (item: ItemView, handlers = baseHandlers({ onConvertSouvenir: vi.fn() })) => {
    renderUi(<ItemRowActions item={item} handlers={handlers} />);
    await userEvent.click(screen.getByRole('button', { name: /More actions/ }));
    await screen.findAllByRole('menuitem');
    return handlers;
  };
  const entry = () => screen.queryByRole('menuitem', { name: /^Convert to Souvenir/ });

  test('arma elegível: habilitada; clicar chama o manipulador com a unidade', async () => {
    const item = weapon();
    const handlers = await itemMenu(item);
    expect(entry()).not.toBeNull();
    expect(entry()).not.toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(entry()!);
    expect(handlers.onConvertSouvenir).toHaveBeenCalledWith(item);
  });

  test('em trade lock e no holding continua habilitada', async () => {
    await itemMenu(weapon({ tradeLock: LOCK }));
    expect(entry()).not.toHaveAttribute('aria-disabled', 'true');
    cleanup();
    await itemMenu(weapon({ saleState: 'OFF_SALE', offSaleAt: '2026-12-01T00:00:00.000Z' }));
    expect(entry()).not.toBeNull();
    expect(entry()).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('variante não informada: visível e desabilitada; clicar não chama o manipulador', async () => {
    const handlers = await itemMenu(weapon({ variant: null, souvenirConversion: { allowed: false, reason: 'VARIANT_NOT_INFORMED' } }));
    expect(entry()).toHaveAttribute('aria-disabled', 'true');
    expect(within(entry()!).getByText('Edit the item and set the variant to Normal before converting it to a Souvenir.')).toBeInTheDocument();
    await userEvent.click(entry()!);
    expect(handlers.onConvertSouvenir).not.toHaveBeenCalled();
  });

  test.each([
    ['StatTrak', weapon({ variant: 'STATTRAK', souvenirConversion: null })],
    ['faca', weapon({ category: 'FACA', souvenirConversion: null })],
    ['Souvenir', weapon({ variant: 'SOUVENIR', souvenirConversion: null })],
    ['vendida', weapon({ status: 'VENDIDO', souvenirConversion: null })],
    ['vendida mesmo com o campo (API fora do contrato)', weapon({ status: 'VENDIDO' })],
  ])('ausente em %s', async (_name, item) => {
    await itemMenu(item);
    expect(entry()).toBeNull();
  });

  test('sem o manipulador (página de vendas) a entrada não aparece', async () => {
    await itemMenu(weapon(), baseHandlers());
    expect(entry()).toBeNull();
  });

  test('inventário individual (InventoryTable): a linha oferece a ação e chama o manipulador', async () => {
    const onConvertSouvenir = vi.fn();
    const item = weapon();
    renderUi(
      <InventoryTable items={[item, weapon({ id: 8, variant: 'STATTRAK', souvenirConversion: null })]} stores={STORES}
        handlers={baseHandlers({ onConvertSouvenir })} limits={LIMITS} density="compact" order="desc" onOrderChange={() => {}} />,
      { client: client() },
    );
    const menus = screen.getAllByRole('button', { name: /More actions/ });
    await userEvent.click(menus[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Convert to Souvenir' }));
    expect(onConvertSouvenir).toHaveBeenCalledWith(item);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(menus[1]);
    await screen.findAllByRole('menuitem');
    expect(screen.queryByRole('menuitem', { name: 'Convert to Souvenir' })).toBeNull();
  });

  test('inventário agrupado: as unidades expandidas têm a ação (a linha do grupo não)', async () => {
    const onConvertSouvenir = vi.fn();
    const unit = weapon({ id: 1 });
    const group: ItemGroup = {
      key: 'k1', name: 'AK-47 | Redline', category: 'SKIN', variant: 'NORMAL', exterior: 'FT', phase: null, catalog: null, quantity: 1, totalCostUsdCents: 100,
      avgCostUsdCents: 100, costUsesRecordedFx: false, approxCurrency: 'USD', approx: null, componentUnits: 0, stagnantCount: 0,
      stock: { total: 1, forSale: 1, tradeLocked: 0, offSale: 0, nextUnlockAt: null }, units: [unit],
    };
    renderUi(
      <InventoryGroupTable groups={[group]} stores={STORES} handlers={baseHandlers({ onConvertSouvenir })} limits={LIMITS} density="compact"
        order="desc" onOrderChange={() => {}} onToggle={() => {}} expandedKeys={new Set(['k1'])} />,
      { client: client() },
    );
    const unitRow = document.querySelector('tr[data-row-id="1"]') as HTMLElement;
    await userEvent.click(within(unitRow).getByRole('button', { name: /More actions/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Convert to Souvenir' }));
    expect(onConvertSouvenir).toHaveBeenCalledWith(unit);
    const groupRow = document.querySelector('tr[data-row-id="k1"]') as HTMLElement;
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(groupRow).getByRole('button', { name: /More actions/ }));
    await screen.findAllByRole('menuitem');
    expect(screen.queryByRole('menuitem', { name: 'Convert to Souvenir' })).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('modal: pagamento na loja Steam', () => {
  test('USD: sem campo de cotação; 12.5 vira 1250 centavos; corpo sem cotação, sem stickers, sem trade lock e sem observação', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
    const { onDone } = openModal();
    await userEvent.type(await screen.findByLabelText(PRICE), '12.5');
    expect(screen.queryByLabelText(/rate/)).toBeNull();
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    const body = lastBody();
    expect(body).toMatchObject({ paidPriceCents: 1250 });
    expect(Object.keys(body).sort()).toEqual(['convertedAt', 'paidPriceCents']);
    expect(api.convertToSouvenir.mock.calls[0][0]).toBe(7);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  test('BRL: cotação padrão preenchida e enviada; a digitada substitui', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.2 }));
    openModal();
    await userEvent.type(await screen.findByLabelText(/Price paid \(BRL\)/), '10');
    expect(screen.getByLabelText(/USD→BRL rate/)).toHaveValue('5.2');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    expect(lastBody()).toMatchObject({ paidPriceCents: 1000, fxRateAtPurchase: 5.2 });
  });

  test('BRL: a cotação digitada substitui a padrão', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.2 }));
    openModal();
    await userEvent.type(await screen.findByLabelText(/Price paid \(BRL\)/), '10');
    await userEvent.clear(screen.getByLabelText(/USD→BRL rate/));
    await userEvent.type(screen.getByLabelText(/USD→BRL rate/), '5.9');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    expect(lastBody()).toMatchObject({ fxRateAtPurchase: 5.9 });
  });

  test('BRL sem cotação padrão: o campo começa vazio e o corpo segue sem cotação (o backend decide)', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: null }));
    openModal();
    await userEvent.type(await screen.findByLabelText(/Price paid \(BRL\)/), '10');
    expect(screen.getByLabelText(/USD→BRL rate/)).toHaveValue('');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    expect(lastBody()).not.toHaveProperty('fxRateAtPurchase');
  });

  test('JPY: moeda sem casas; 1500 iene vira 150000 (unidade mínima); decimal é recusado no campo e nada é enviado', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ steamStore: { id: 2, name: 'Steam', currency: 'JPY' }, defaultFxRate: 150 }));
    openModal();
    const price = await screen.findByLabelText(/Price paid \(JPY\)/);
    expect(screen.getByLabelText(/USD→JPY rate/)).toHaveValue('150');
    await userEvent.type(price, '12.5');
    await userEvent.click(await submitButton());
    expect(price).toHaveAttribute('aria-invalid', 'true');
    expect(api.convertToSouvenir).not.toHaveBeenCalled();
    await userEvent.clear(price);
    await userEvent.type(price, '1500');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    expect(lastBody()).toMatchObject({ paidPriceCents: 150000, fxRateAtPurchase: 150 });
  });

  test('valor 0 é aceito (tokens ganhos); vazio é recusado com o erro no campo', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
    openModal();
    const price = await screen.findByLabelText(PRICE);
    await userEvent.click(await submitButton());
    expect(price).toHaveAttribute('aria-invalid', 'true');
    expect(api.convertToSouvenir).not.toHaveBeenCalled();
    await userEvent.type(price, '0');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    expect(lastBody()).toMatchObject({ paidPriceCents: 0 });
  });

  test('digitar no campo limpa o erro dele', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
    openModal();
    const price = await screen.findByLabelText(PRICE);
    await userEvent.click(await submitButton());
    expect(price).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(price, '1');
    expect(price).not.toHaveAttribute('aria-invalid', 'true');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('modal: stickers dourados, trade lock e observação', () => {
  const pick = async (label: string) => userEvent.click(await screen.findByRole('button', { name: `pick ${label}` }));
  async function readyWithPrice() {
    api.getSouvenirOptions.mockResolvedValue(options());
    openModal();
    await userEvent.type(await screen.findByLabelText(PRICE), '0');
  }

  test('0 stickers: o corpo não leva `stickers`; título "0 of 5"', async () => {
    await readyWithPrice();
    expect(screen.getByText('Golden stickers (0 of 5)')).toBeInTheDocument();
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalled());
    expect(lastBody()).not.toHaveProperty('stickers');
  });

  test('4 sugeridos (autógrafo, time 1, time 2, mapa) escolhidos: vão na ordem, só o catalogId', async () => {
    await readyWithPrice();
    await pick('Autograph sticker');
    await pick('Team 1 sticker');
    await pick('Team 2 sticker');
    await pick('Map sticker');
    expect(screen.getByText('Golden stickers (4 of 5)')).toBeInTheDocument();
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalled());
    expect(lastBody().stickers).toEqual([
      { catalogId: 'cat-Autograph sticker' }, { catalogId: 'cat-Team 1 sticker' }, { catalogId: 'cat-Team 2 sticker' }, { catalogId: 'cat-Map sticker' },
    ]);
  });

  test('pular um campo do meio não deixa buraco; trocar (Change) devolve o seletor', async () => {
    await readyWithPrice();
    await pick('Team 1 sticker');
    await pick('Map sticker');
    await userEvent.click(screen.getAllByRole('button', { name: 'Change' })[0]);
    expect(await screen.findByRole('button', { name: 'pick Team 1 sticker' })).toBeInTheDocument();
    await pick('Team 1 sticker');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalled());
    expect(lastBody().stickers).toEqual([{ catalogId: 'cat-Team 1 sticker' }, { catalogId: 'cat-Map sticker' }]);
  });

  test('limite de 5: depois do quinto "Add sticker" desabilita e aparece o aviso; os 5 vão no corpo, na ordem', async () => {
    await readyWithPrice();
    const add = screen.getByRole('button', { name: 'Add sticker' });
    expect(add).toBeEnabled();
    await userEvent.click(add);
    expect(add).toBeDisabled();
    expect(screen.getByText('Maximum of 5 stickers.')).toBeInTheDocument();
    for (const label of ['Autograph sticker', 'Team 1 sticker', 'Team 2 sticker', 'Map sticker', 'Sticker 5']) await pick(label);
    expect(screen.getByText('Golden stickers (5 of 5)')).toBeInTheDocument();
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalled());
    expect((lastBody().stickers as { catalogId: string }[]).map((s) => s.catalogId)).toEqual([
      'cat-Autograph sticker', 'cat-Team 1 sticker', 'cat-Team 2 sticker', 'cat-Map sticker', 'cat-Sticker 5',
    ]);
  });

  test('remover um extra libera o "Add sticker" e baixa o contador', async () => {
    await readyWithPrice();
    await userEvent.click(screen.getByRole('button', { name: 'Add sticker' }));
    await pick('Sticker 5');
    expect(screen.getByText('Golden stickers (1 of 5)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove sticker 5' }));
    expect(screen.queryByText('Maximum of 5 stickers.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add sticker' })).toBeEnabled();
    expect(screen.getByText('Golden stickers (0 of 5)')).toBeInTheDocument();
  });

  test('os quatro campos sugeridos não têm botão de remover (só os extras)', async () => {
    await readyWithPrice();
    expect(screen.queryByRole('button', { name: /Remove sticker [1234]$/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add sticker' }));
    expect(screen.getByRole('button', { name: 'Remove sticker 5' })).toBeInTheDocument();
  });

  test('trade lock é opcional: vazio não vai no corpo; preenchido vai em ISO; observação aparada', async () => {
    await readyWithPrice();
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    expect(lastBody()).not.toHaveProperty('tradeUnlockAt');
    expect(lastBody()).not.toHaveProperty('note');
  });

  test('trade lock preenchido vai em ISO e a observação vai aparada', async () => {
    await readyWithPrice();
    fireEvent.change(screen.getByLabelText(/Trade lock end/), { target: { value: '2999-12-27T10:00' } });
    await userEvent.type(screen.getByLabelText(/Note/), '  major  ');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    expect(lastBody().tradeUnlockAt).toMatch(/^2999-12-27T/);
    expect(lastBody().note).toBe('major');
  });

  test('o campo de trade lock é opcional na tela (não é obrigatório)', async () => {
    await readyWithPrice();
    expect(screen.getByLabelText(/Trade lock end/)).not.toBeRequired();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('modal: erros do backend mapeados por campo', () => {
  async function failWith(error: ApiRequestError, opts: Partial<SouvenirOptions> = {}) {
    api.getSouvenirOptions.mockResolvedValue(options(opts));
    api.convertToSouvenir.mockRejectedValue(error);
    const handlers = openModal();
    await userEvent.type(await screen.findByLabelText(/Price paid \(/), '5');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalled());
    return handlers;
  }

  test('data fora do limite: mensagem do motivo (com a data) no campo da data', async () => {
    await failWith(new ApiRequestError('OPERATION_DATE_INVALID', 'x', 422, { field: 'convertedAt', params: { reason: 'BEFORE_TARGET_ACQUIRED', acquiredAt: '2026-11-10T12:00:00.000Z' } }));
    const input = screen.getByLabelText('Conversion date');
    await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getAllByText(/The date cannot be before you got the receiving item \(.+\)\./).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Convert to Souvenir' })).toBeEnabled();
  });

  test('antes da última operação: a data do limite vem em `acquiredAt` (como o backend manda) e entra na mensagem', async () => {
    await failWith(new ApiRequestError('OPERATION_DATE_INVALID', 'x', 422, { field: 'convertedAt', params: { reason: 'BEFORE_LAST_OPERATION', occurredAt: '2026-11-12T12:00:00.000Z' } }));
    await waitFor(() => expect(screen.getAllByText(/The date cannot be before the latest operation on this item \(.*\)\./).length).toBeGreaterThan(0));
    expect(screen.queryByText(/\(\)/)).toBeNull();
  });

  test('trade lock antes da conversão: mensagem no campo do trade lock', async () => {
    await failWith(new ApiRequestError('OPERATION_DATE_INVALID', 'x', 422, { field: 'tradeUnlockAt', params: { reason: 'TRADE_UNLOCK_BEFORE_CONVERTED', tradeUnlockAt: '2026-11-14T12:00:00.000Z' } }));
    await waitFor(() => expect(screen.getByLabelText(/Trade lock end/)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getAllByText('The trade lock end cannot be before the conversion.').length).toBeGreaterThan(0);
  });

  test('cotação exigida: erro no campo da cotação, com a moeda', async () => {
    await failWith(
      new ApiRequestError('FX_RATE_REQUIRED', 'x', 400, { field: 'fxRateAtPurchase', params: { currency: 'BRL' } }),
      { steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: null },
    );
    await waitFor(() => expect(screen.getByLabelText(/USD→BRL rate/)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getAllByText(/Enter the exchange rate for US\$ 1 in BRL/).length).toBeGreaterThan(0);
  });

  test('observação longa demais: erro no campo da observação', async () => {
    await failWith(new ApiRequestError('FIELD_TOO_LONG', 'x', 422, { field: 'note', params: { maxLength: 500 } }));
    await waitFor(() => expect(screen.getByLabelText(/Note/)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getAllByText('Use at most 500 characters.').length).toBeGreaterThan(0);
  });

  test('sem loja Steam (STEAM_STORE_REQUIRED, 409): aviso do topo com o texto da conversão (não o do terminal) e a prévia recarrega', async () => {
    await failWith(new ApiRequestError('STEAM_STORE_REQUIRED', 'x', 409));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => a.textContent?.includes('To pay for the tokens'))).toBe(true);
    expect(screen.queryByText(/To buy the terminal item/)).toBeNull();
    await waitFor(() => expect(api.getSouvenirOptions.mock.calls.length).toBeGreaterThan(1));
  });

  test('arma vendida em outra aba (ITEM_NOT_IN_STOCK): aviso do topo e a prévia recarrega', async () => {
    await failWith(new ApiRequestError('ITEM_NOT_IN_STOCK', 'x', 409));
    expect((await screen.findAllByRole('alert')).some((a) => /not in stock/.test(a.textContent ?? ''))).toBe(true);
    await waitFor(() => expect(api.getSouvenirOptions.mock.calls.length).toBeGreaterThan(1));
  });

  test('regra de conversão (SOUVENIR_CONVERSION_NOT_ALLOWED + reason) traduzida por motivo', async () => {
    await failWith(new ApiRequestError('SOUVENIR_CONVERSION_NOT_ALLOWED', 'x', 422, { params: { reason: 'STATTRAK' } }));
    expect((await screen.findAllByRole('alert')).some((a) => a.textContent === 'StatTrak weapons cannot be converted to a Souvenir.')).toBe(true);
  });

  test('erro de stickers (campo `stickers`, remapeado pelo backend) aparece na seção dos stickers, não no aviso do topo, e o envio fica liberado', async () => {
    await failWith(new ApiRequestError('COMPONENT_LIMIT_EXCEEDED', 'x', 400, { field: 'stickers', params: { max: 5 } }));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => /Too many components/.test(a.textContent ?? ''))).toBe(true);
    expect(screen.getByRole('heading', { name: /Golden stickers/ }).closest('section')?.textContent).toMatch(/Too many components/);
    expect(screen.getByRole('button', { name: 'Convert to Souvenir' })).toBeEnabled();
  });

  test('erro de sticker específico com índice (COMPONENT_CATALOG_MISMATCH): mostra a mensagem com o número', async () => {
    await failWith(new ApiRequestError('COMPONENT_CATALOG_MISMATCH', 'x', 400, { field: 'stickers', params: { index: 1, kind: 'STICKER' } }));
    expect((await screen.findAllByRole('alert')).some((a) => /Component 2: the chosen catalog item is not the right type\./.test(a.textContent ?? ''))).toBe(true);
  });

  // O backend remapeia o campo do erro de preço (`purchasePriceCents`) para o do corpo (`paidPriceCents`): cai no campo do preço.
  test('preço acima do teto (INVALID_AMOUNT, field=paidPriceCents): o erro cai no campo do preço', async () => {
    await failWith(new ApiRequestError('INVALID_AMOUNT', 'x', 400, { field: 'paidPriceCents', params: { maxCents: 10000000000, currency: 'USD' } }));
    await waitFor(() => expect(screen.getByLabelText(/Price paid \(/)).toHaveAttribute('aria-invalid', 'true'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('prévia do backend no modal', () => {
  test('stickers que saem (com contador), pendurado que fica e dica de custo aplicado', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({
      removedStickers: [
        { id: 1, name: 'Sticker | A', catalogId: 'a', imageUrl: null, origin: 'CAME_WITH' },
        { id: 2, name: 'Sticker | B', catalogId: 'b', imageUrl: null, origin: 'APPLIED_FROM_STOCK' },
      ],
      keptHanging: { kind: 'STICKER_SLAB', name: 'Sticker Slab | X' },
    }));
    openModal();
    expect(await screen.findByText('Stickers that will be removed (2)')).toBeInTheDocument();
    expect(screen.getByText('Sticker | A')).toBeInTheDocument();
    expect(screen.getByText('Sticker | B')).toBeInTheDocument();
    expect(screen.getByText('The cost of stickers applied from stock stays in the item.')).toBeInTheDocument();
    expect(screen.getByText('Kept on the weapon: Sticker Slab | X.')).toBeInTheDocument();
  });

  test('sem stickers na arma: mensagem própria e sem a nota do custo', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
    openModal();
    expect(await screen.findByText('This weapon has no stickers to remove.')).toBeInTheDocument();
    expect(screen.queryByText('The cost of stickers applied from stock stays in the item.')).toBeNull();
  });

  test('erro ao carregar a prévia: aviso com "tentar de novo" e o envio fica desabilitado', async () => {
    api.getSouvenirOptions.mockRejectedValueOnce(new ApiRequestError('INTERNAL_ERROR', 'x', 500)).mockResolvedValue(options());
    openModal();
    expect(await screen.findByRole('button', { name: /Try again|Retry/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Convert to Souvenir' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /Try again|Retry/ }));
    await waitFor(() => expect(screen.getByLabelText(PRICE)).toBeInTheDocument());
  });

  test('durante o envio o botão fica desabilitado (sem envio duplo)', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
    let resolve!: (value: unknown) => void;
    api.convertToSouvenir.mockReturnValue(new Promise((r) => { resolve = r; }));
    openModal();
    await userEvent.type(await screen.findByLabelText(PRICE), '1');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled());
    await userEvent.keyboard('{Enter}');
    expect(api.convertToSouvenir).toHaveBeenCalledTimes(1);
    resolve({ operation: {}, item: weapon(), tokenItemId: 9 });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('invalidação (item.convertSouvenir)', () => {
  test('depois de converter, inventário, vendas/estatísticas, lojas, saldos, lucro real, histórico e valor de mercado são invalidados', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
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
    openModal(weapon(), qc);
    await userEvent.type(await screen.findByLabelText(PRICE), '1');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalledTimes(1));
    for (const [name, key] of Object.entries(seeded)) {
      await waitFor(() => expect(qc.getQueryState(key)?.isInvalidated, name).toBe(true));
    }
    expect(qc.getQueryState(queryKeys.catalog.status)?.isInvalidated).toBe(false);
  });

  test('a falha da conversão (sem efeito) não invalida os dados', async () => {
    api.getSouvenirOptions.mockResolvedValue(options());
    api.convertToSouvenir.mockRejectedValue(new ApiRequestError('FIELD_TOO_LONG', 'x', 422, { field: 'note', params: { maxLength: 500 } }));
    const qc = client();
    qc.setQueryData(queryKeys.profitSummary.all, { stale: true });
    openModal(weapon(), qc);
    await userEvent.type(await screen.findByLabelText(PRICE), '1');
    await userEvent.click(await submitButton());
    await waitFor(() => expect(api.convertToSouvenir).toHaveBeenCalled());
    await screen.findAllByRole('alert');
    expect(qc.getQueryState(queryKeys.profitSummary.all)?.isInvalidated).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('histórico da unidade', () => {
  const souvenirOp = (extra: Record<string, unknown> = {}, souvenir: Record<string, unknown> = {}) => ({
    id: 11, kind: 'SOUVENIR_CONVERSION', outcome: 'TRANSFERRED', occurredAt: '2026-12-10T12:00:00.000Z', undoneAt: null, note: null, role: 'TARGET',
    counterparts: [{ itemId: 9, name: 'Souvenir-O-Matic Tokens', localizedName: null, role: 'CONSUMED', status: 'CONSUMIDO' }],
    undoable: true, undoBlockedReason: null,
    detail: {
      container: null, decision: null, undoneGenerated: null,
      souvenir: {
        previousVariant: 'NORMAL', payment: { priceCents: 1250, currency: 'BRL', fxRate: 5, storeId: 2 }, paymentUndone: false,
        removedStickers: [], addedStickers: [], tokenItemId: 9, ...souvenir,
      },
    },
    ...extra,
  });
  const renderList = (item = makeItem({ id: 7 })) => renderUi(<ItemOperationsList item={item} />, { client: client() });

  test('com desfazer: valor na moeda da Steam, contadores no singular/zero e botão "Undo conversion"; confirmar chama o desfazer e invalida', async () => {
    api.listItemOperations.mockResolvedValue([souvenirOp({}, { removedStickers: [{ catalogId: 'a', name: 'A', slot: 0, origin: 'CAME_WITH' }], addedStickers: [] })]);
    api.undoOperation.mockResolvedValue({ operation: {}, items: [] });
    renderList();
    expect(await screen.findByText(/paid R\$\s?12\.50 in tokens/)).toBeInTheDocument();
    expect(screen.getByText(/stickers removed: 1/)).toBeInTheDocument();
    expect(screen.getByText(/golden stickers added: 0/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo conversion' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Undo the conversion to Souvenir?')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /Undo|Confirm/ }));
    await waitFor(() => expect(api.undoOperation).toHaveBeenCalledWith(11));
    expect(await screen.findByText('Conversion undone. The weapon is Normal again.')).toBeInTheDocument();
  });

  test('desfeita: "pagamento devolvido", data de desfeita e nenhum botão de desfazer', async () => {
    api.listItemOperations.mockResolvedValue([souvenirOp({ undoneAt: '2026-12-11T12:00:00.000Z', undoable: false }, { paymentUndone: true, tokenItemId: null })]);
    renderList();
    expect(await screen.findByText(/payment of R\$\s?12\.50 returned/)).toBeInTheDocument();
    expect(screen.queryByText(/in tokens/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Undo/ })).toBeNull();
    expect(screen.getByText(/undone on/)).toBeInTheDocument();
  });

  test('bloqueada (arma vendida): sem botão, com o motivo', async () => {
    api.listItemOperations.mockResolvedValue([souvenirOp({ undoable: false, undoBlockedReason: 'TARGET_SOLD' })]);
    renderList();
    await screen.findByText(/paid R\$/);
    expect(screen.queryByRole('button', { name: 'Undo conversion' })).toBeNull();
    expect(screen.getByText(/sold/i)).toBeInTheDocument();
  });

  test('sem pagamento no retrato (payment nulo): não quebra e mostra só os contadores', async () => {
    api.listItemOperations.mockResolvedValue([souvenirOp({}, { payment: null })]);
    renderList();
    expect(await screen.findByText(/stickers removed: 0/)).toBeInTheDocument();
    expect(screen.queryByText(/in tokens/)).toBeNull();
  });

  test('unidade de tokens consumida: o histórico dela mostra "pagou a conversão de <arma>" e o nome traduzido', async () => {
    api.listItemOperations.mockResolvedValue([]);
    const tokens = makeItem({
      id: 9, name: 'Souvenir-O-Matic Tokens', category: 'OUTRO', catalog: null, catalogId: null, status: 'CONSUMIDO',
      consumedIn: { operationId: 11, kind: 'SOUVENIR_CONVERSION', occurredAt: '2026-12-10T12:00:00.000Z', targetItemId: 7, targetName: 'AK-47 | Redline', lost: false },
    } as Partial<ItemView>);
    renderList(tokens);
    expect(await screen.findByText(/Consumed on .*: paid to convert AK-47 \| Redline to Souvenir/)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('variante travada na edição enquanto a conversão está ativa', () => {
  const formProps = { stores: STORES, onClose: vi.fn(), onSaved: vi.fn(), onGone: vi.fn() };
  const converted = () => weapon({ variant: 'SOUVENIR', souvenirConversion: null, convertedToSouvenir: { operationId: 11, occurredAt: '2026-12-10T12:00:00.000Z' } });

  test('travada, com a explicação, e salvar outra coisa não envia a variante', async () => {
    api.updateItem.mockResolvedValue(converted());
    renderUi(<ItemFormModal item={converted()} {...formProps} />, { client: client() });
    const select = await screen.findByLabelText('Variant');
    expect(select).toBeDisabled();
    expect(select).toHaveValue('SOUVENIR');
    expect(screen.getByText('This weapon was converted to a Souvenir. Undo the conversion to change this field.')).toBeInTheDocument();
    const float = screen.getByLabelText(/^Float/);
    await userEvent.clear(float);
    await userEvent.type(float, '0.21');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateItem).toHaveBeenCalledTimes(1));
    expect(api.updateItem.mock.calls[0][1]).not.toHaveProperty('variant');
  });

  test('depois do desfazer (convertedToSouvenir nulo) a variante volta a ser editável, sem a explicação', async () => {
    renderUi(<ItemFormModal item={weapon({ variant: 'NORMAL' })} {...formProps} />, { client: client() });
    const select = await screen.findByLabelText('Variant');
    expect(select).toBeEnabled();
    expect(screen.queryByText(/Undo the conversion to change this field/)).toBeNull();
    await userEvent.selectOptions(select, 'STATTRAK');
    expect(select).toHaveValue('STATTRAK');
  });

  test('Souvenir comum (cadastrado assim, sem conversão): variante editável', async () => {
    renderUi(<ItemFormModal item={weapon({ variant: 'SOUVENIR', souvenirConversion: null, convertedToSouvenir: null })} {...formProps} />, { client: client() });
    expect(await screen.findByLabelText('Variant')).toBeEnabled();
  });

  test('erro CONVERTED_FIELD_LOCKED do backend (409): mensagem com o nome do campo traduzido', async () => {
    const { errorMessageFor } = await import('@/i18n/errorMessage');
    const messages = await loadMessages('en');
    const flat = (key: string): string | undefined => key.split('.').reduce<any>((n, p) => (n && typeof n === 'object' ? n[p] : undefined), messages);
    const t = (key: string, params?: Record<string, string | number>) => (flat(key) ?? key).replace(/\{(\w+)\}/g, (_m, name) => String(params?.[name] ?? `{${name}}`));
    const text = errorMessageFor(new ApiRequestError('CONVERTED_FIELD_LOCKED', 'x', 409, { field: 'variant' }), t);
    expect(text).not.toContain('{');
    expect(text).toMatch(/Undo the conversion to change/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('nome da unidade de tokens e nota "convertida em lembrança"', () => {
  test('a linha do inventário mostra o nome traduzido dos tokens, sem o nome em inglês bruto no lugar', async () => {
    const messages = await loadMessages('pt-BR');
    const tokens = makeItem({ id: 9, name: 'Souvenir-O-Matic Tokens', category: 'OUTRO', catalog: null, catalogId: null, status: 'CONSUMIDO', souvenirConversion: null });
    renderUi(
      <InventoryTable items={[tokens]} stores={STORES} handlers={{ onEdit: vi.fn(), onSell: vi.fn(), onUnsell: vi.fn(), onDelete: vi.fn(), onHistory: vi.fn(), onOffSale: vi.fn(), onForSale: vi.fn() }}
        limits={{ fastTurnoverDays: 7, slowItemDays: 21 }} density="compact" order="desc" onOrderChange={() => {}} />,
      { language: 'pt-BR', messages, client: client() },
    );
    expect(screen.getAllByText(/Souvenir-O-Matic/).length).toBeGreaterThan(0);
  });

  test('"convertida em lembrança em <data>" aparece sob o nome da arma convertida no inventário', () => {
    const converted = weapon({ souvenirConversion: null, convertedToSouvenir: { operationId: 3, occurredAt: '2026-12-10T12:00:00.000Z' } });
    renderUi(
      <InventoryTable items={[converted]} stores={STORES} handlers={{ onEdit: vi.fn(), onSell: vi.fn(), onUnsell: vi.fn(), onDelete: vi.fn(), onHistory: vi.fn(), onOffSale: vi.fn(), onForSale: vi.fn() }}
        limits={{ fastTurnoverDays: 7, slowItemDays: 21 }} density="compact" order="desc" onOrderChange={() => {}} />,
      { client: client() },
    );
    expect(screen.getByText(/converted to Souvenir on/)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('textos nos 13 idiomas', () => {
  const LANGS: Language[] = ['en', 'pt-BR', 'es', 'ru', 'tr', 'fr', 'it', 'zh-CN', 'de', 'pl', 'uk', 'ja', 'ko'];
  const flat = (obj: unknown, prefix = ''): Record<string, string> => {
    const out: Record<string, string> = {};
    if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) Object.assign(out, typeof v === 'string' ? { [`${prefix}${k}`]: v } : flat(v, `${prefix}${k}.`));
    return out;
  };
  const dictionaries = async () => {
    const entries = await Promise.all(LANGS.map(async (code) => [code, flat(await loadMessages(code))] as const));
    return Object.fromEntries(entries) as Record<Language, Record<string, string>>;
  };
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

  // Chaves da conversão, com os parâmetros que o código de fato passa (nenhum placeholder pode sobrar fora desta lista).
  const PARAMS: Record<string, string[]> = {
    'souvenirForm.title': ['name'], 'souvenirForm.variantChange': ['from', 'to'], 'souvenirForm.removedTitle': ['count'], 'souvenirForm.keptHanging': ['name'],
    'souvenirForm.earliestHint': ['date'], 'souvenirForm.stickersTitle': ['count', 'max'], 'souvenirForm.sticker.extra': ['n'], 'souvenirForm.summary': ['cost', 'date'],
    'souvenirForm.success': ['name'], 'operations.convertedToSouvenir': ['date'], 'operations.consumedInSouvenir': ['date', 'target'],
    'operations.souvenirPaid': ['value'], 'operations.souvenirPaymentReturned': ['value'], 'operations.souvenirRemoved': ['count'], 'operations.souvenirAdded': ['count'],
    'errorReasons.OPERATION_DATE_INVALID_BEFORE_LAST_OPERATION': ['date'],
  };

  test('nenhuma chave da conversão falta em nenhum idioma, nenhuma está vazia e os marcadores batem com o inglês', async () => {
    const all = await dictionaries();
    const keys = Object.keys(all.en).filter((k) =>
      k.startsWith('souvenirForm.') || /^operations\.(convertedToSouvenir|souvenirTokens|consumedInSouvenir|souvenirPaid|souvenirPaymentReturned|souvenirRemoved|souvenirAdded|undoSouvenir\w*)$/.test(k)
      || k === 'operations.kinds.SOUVENIR_CONVERSION' || k.startsWith('inventory.actions.convertSouvenir') || k.includes('SOUVENIR_CONVERSION_NOT_ALLOWED')
      || k === 'errors.CONVERTED_FIELD_LOCKED' || k === 'errorDetails.CONVERTED_FIELD_LOCKED' || k.includes('TRADE_UNLOCK_BEFORE_CONVERTED')
      || k.includes('BEFORE_LAST_OPERATION') || k.includes('COMPONENT_KIND_NOT_ALLOWED'));
    expect(keys.length).toBeGreaterThan(40);
    const problems: string[] = [];
    for (const code of LANGS) {
      for (const key of keys) {
        const text = all[code][key];
        if (text === undefined) problems.push(`${code}: falta ${key}`);
        else if (text.trim() === '') problems.push(`${code}: vazio ${key}`);
        else if (placeholders(text) !== placeholders(all.en[key])) problems.push(`${code}: marcadores de ${key}: ${placeholders(text)} != ${placeholders(all.en[key])}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('os motivos de inelegibilidade devolvidos pela prévia têm texto em todos os idiomas', async () => {
    const all = await dictionaries();
    const reasons = ['CATEGORY', 'STATTRAK', 'ALREADY_SOUVENIR', 'VARIANT_NOT_INFORMED', 'CONSUMED', 'NOT_IN_STOCK'];
    for (const code of LANGS) for (const reason of reasons) expect(all[code][`errorReasons.SOUVENIR_CONVERSION_NOT_ALLOWED_${reason}`], `${code} ${reason}`).toBeTruthy();
  });

  test('só os marcadores que o código passa aparecem nos textos (nenhum {x} sobrando)', async () => {
    const all = await dictionaries();
    const problems: string[] = [];
    for (const code of LANGS) {
      for (const [key, params] of Object.entries(PARAMS)) {
        const left = (all[code][key] ?? '').match(/\{(\w+)\}/g) ?? [];
        for (const marker of left) if (!params.includes(marker.slice(1, -1))) problems.push(`${code} ${key}: ${marker}`);
      }
      for (const [key, text] of Object.entries(all[code])) {
        if (!key.startsWith('souvenirForm.') || key in PARAMS) continue;
        if (/\{\w+\}/.test(text)) problems.push(`${code} ${key}: marcador sem parâmetro`);
      }
    }
    expect(problems).toEqual([]);
  });

  test.each(LANGS)('modal renderizado em %s: nenhum marcador {x} nem chave crua na tela', async (code) => {
    const messages = await loadMessages(code);
    api.getSouvenirOptions.mockResolvedValue(options({
      steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.2,
      removedStickers: [{ id: 1, name: 'Sticker | A', catalogId: 'a', imageUrl: null, origin: 'CAME_WITH' }],
      keptHanging: { kind: 'CHARM', name: 'Charm | X' },
    }));
    renderUi(<ConvertSouvenirModal item={weapon()} onClose={vi.fn()} onDone={vi.fn()} onGone={vi.fn()} />, { client: client(), language: code, messages });
    await screen.findByText('Sticker | A');
    await waitFor(() => expect(document.body.textContent).toContain('Sticker | A'));
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\{\w+\}/);
    expect(text).not.toMatch(/\b(souvenirForm|openForm|operations|itemForm)\.\w+/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
describe('correções da revisão (15.4)', () => {
  test('slab vazio e tokens só pelo nome E pela operação: um OUTRO "Sticker Slab" cadastrado à mão não é confundido', () => {
    const consumedIn = (kind: 'SEAL_SLAB' | 'SOUVENIR_CONVERSION') => ({ operationId: 1, occurredAt: '2026-11-15T12:00:00.000Z', kind, lost: false, targetItemId: 2, targetName: 'x' });
    const { unmount } = renderUi(<ItemNameCell item={makeItem({ name: 'Sticker Slab', category: 'OUTRO', status: 'CONSUMIDO', consumedIn: consumedIn('SEAL_SLAB') })} />, { client: client() });
    expect(screen.getByText('Sticker Slab (empty)')).toBeInTheDocument();
    unmount();
    renderUi(<ItemNameCell item={makeItem({ name: 'Sticker Slab', category: 'OUTRO' })} />, { client: client() });
    expect(screen.getByText('Sticker Slab')).toBeInTheDocument();
    expect(screen.queryByText('Sticker Slab (empty)')).toBeNull();
  });

  test('resumo com custo efetivo nulo: mostra "—" em vez de quebrar, e o texto não promete "lucro real não muda" de forma absoluta', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ weapon: { effectiveCostUsdCents: null, costEstimated: true, tradeUnlockAt: null, saleState: 'FOR_SALE' } }));
    openModal();
    const summary = await screen.findByText(/The weapon becomes a Souvenir\./);
    expect(summary.textContent).toMatch(/Its cost \(—\)/);
    expect(summary.textContent).toMatch(/because of this operation/);
  });

  test('a data da conversão tem o limite inferior da prévia (min = data mais antiga aceita)', async () => {
    api.getSouvenirOptions.mockResolvedValue(options({ earliestDate: '2026-11-13T12:00:00.000Z' }));
    openModal();
    const input = await screen.findByLabelText('Conversion date');
    expect((input as HTMLInputElement).min).toMatch(/^2026-11-13T\d\d:\d\d$/);
  });
});
