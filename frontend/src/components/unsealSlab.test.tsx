// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { API_ERROR_CODES } from '@/i18n/errorCodes';
import type { Language } from '@/i18n/languages';
import { isoToLocalInput, localInputToIso } from '@/lib/dateInput';
import { formatDate } from '@/lib/format';
import { queryKeys } from '@/lib/queryKeys';
import { makeItem, STORES } from '@/lib/testFixtures';
import { loadMessages, renderUi } from '@/test/renderUi';
import type { ItemGroup, ItemView, SlabUnsealOptions } from '@/types/api';

// 16.5 (D431, D432): telas de "Retirar do slab": modal, menu, histórico, nota de origem, invalidação e textos nos 13 idiomas.
// Tudo com a API simulada (sem rede, sem banco).
const api = vi.hoisted(() => ({ getSlabUnsealOptions: vi.fn(), unsealSlab: vi.fn(), listItemOperations: vi.fn(), undoOperation: vi.fn() }));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));

import { ApiRequestError } from '@/services/api';
import GeneratedFromNote from './GeneratedFromNote';
import InventoryGroupTable from './InventoryGroupTable';
import InventoryTable from './InventoryTable';
import ItemRowActions, { type UnitRowHandlers } from './inventory/ItemRowActions';
import ItemOperationsList from './ItemOperationsList';
import UnsealSlabModal from './UnsealSlabModal';

const SLAB_NAME = 'Sticker Slab | Titan | Katowice 2014';
const SUBMIT = 'Remove from Sticker Slab';
const DATE = 'Removal date';
const LOCK = 'Trade lock end';
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = (extra: Partial<SlabUnsealOptions> = {}): SlabUnsealOptions => ({
  eligible: true, reason: null,
  slab: { name: SLAB_NAME, localizedName: null, effectiveCostUsdCents: 1234, costEstimated: false, tradeUnlockAt: null, saleState: 'FOR_SALE' },
  sticker: { catalogId: 's1', name: 'Sticker | Titan | Katowice 2014', localizedName: null, imageUrl: null },
  earliestDate: '2026-11-01T12:00:00.000Z', defaultTradeLockDays: 7, ...extra,
});
const slab = (extra: Partial<ItemView> = {}) => makeItem({ id: 7, name: SLAB_NAME, category: 'OUTRO', catalog: null, slabUnseal: { allowed: true }, ...extra });
const open = (qc = client()) => {
  const spies = { onDone: vi.fn(), onGone: vi.fn() };
  renderUi(<UnsealSlabModal item={slab()} onClose={vi.fn()} onDone={spies.onDone} onGone={spies.onGone} />, { client: qc });
  return spies;
};
const field = (label: string) => screen.findByLabelText(new RegExp(`^${label}`)) as Promise<HTMLInputElement>;
const set = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const submit = () => userEvent.click(screen.getByRole('button', { name: SUBMIT }));
const lastBody = () => api.unsealSlab.mock.calls.at(-1)![1] as Record<string, string>;

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getSlabUnsealOptions.mockResolvedValue(options());
  api.unsealSlab.mockResolvedValue({ operation: {}, stickerItem: slab(), slabItemId: 7 });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 22, 15, 4, 33));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('UnsealSlabModal', () => {
  test('mostra o sticker, o aviso, o custo, a data de agora e o trade lock com 7 dias; sem pagamento', async () => {
    open();
    expect((await field(DATE)).value).toBe('2026-12-22T15:04');
    expect((await field(LOCK)).value).toBe('2026-12-29T15:04');
    expect(screen.getByText('→ Sticker | Titan | Katowice 2014')).toBeInTheDocument();
    expect(screen.getByText(/breaks the Sticker Slab/)).toBeInTheDocument();
    expect(screen.getByText(/cost of the slab \(\$12\.34\)/)).toBeInTheDocument();
    expect(screen.getByText(/For no lock, use the removal date/)).toBeInTheDocument();
    expect((await field(DATE)).getAttribute('min')).toBe(isoToLocalInput('2026-11-01T12:00:00.000Z'));
    expect(screen.queryByLabelText(/Price paid|rate/)).toBeNull();
  });

  test('o trade lock acompanha a data até ser editado; depois disso não muda mais', async () => {
    open();
    set(await field(DATE), '2026-12-10T08:00');
    expect((await field(LOCK)).value).toBe('2026-12-17T08:00');
    set(await field(LOCK), '2026-12-12T09:00');
    set(await field(DATE), '2026-12-05T08:00');
    expect((await field(LOCK)).value).toBe('2026-12-12T09:00');
    await submit();
    await waitFor(() => expect(api.unsealSlab).toHaveBeenCalledTimes(1));
    expect(lastBody()).toEqual({ unsealedAt: localInputToIso('2026-12-05T08:00'), tradeUnlockAt: localInputToIso('2026-12-12T09:00') });
  });

  test('envio padrão: datas com offset local e observação aparada; sucesso avisa', async () => {
    const spies = open();
    await field(DATE);
    await userEvent.type(await field('Note'), '  oi  ');
    await submit();
    await waitFor(() => expect(spies.onDone).toHaveBeenCalledWith(`The sticker was removed from ${SLAB_NAME}.`));
    expect(api.unsealSlab).toHaveBeenCalledWith(7, {
      unsealedAt: localInputToIso('2026-12-22T15:04'), tradeUnlockAt: localInputToIso('2026-12-29T15:04'), note: 'oi',
    });
  });

  test('trade lock vazio não é aceito (não volta a ser preenchido) e nada é enviado', async () => {
    open();
    set(await field(LOCK), '');
    await submit();
    expect(api.unsealSlab).not.toHaveBeenCalled();
    expect((await field(LOCK)).value).toBe('');
    expect(await field(LOCK)).toHaveAttribute('aria-invalid', 'true');
  });

  test('precisão de minuto do campo: a data mínima de um slab com segundos vai no mesmo minuto do earliestDate', async () => {
    const earliestDate = new Date(2026, 11, 1, 10, 20, 45).toISOString();
    api.getSlabUnsealOptions.mockResolvedValue(options({ earliestDate }));
    open();
    const min = (await field(DATE)).getAttribute('min')!;
    set(await field(DATE), min);
    await submit();
    await waitFor(() => expect(api.unsealSlab).toHaveBeenCalledTimes(1));
    // o backend grava o earliestDate (ajuste dentro do minuto, D433); a tela não arredonda
    expect(Date.parse(earliestDate) - Date.parse(lastBody().unsealedAt)).toBe(45000);
  });

  test.each([
    ['NOT_A_SLAB', 'Only a Sticker Slab with a sticker can have it removed.'],
    ['STICKER_NOT_FOUND', 'The sticker inside this Sticker Slab is not in the catalog. Fix the item name or update the catalog.'],
    ['CONSUMED', 'This unit was consumed. Undo the operation first.'],
    ['NOT_IN_STOCK', 'Only a Sticker Slab in stock can have its sticker removed.'],
  ] as const)('inelegível (%s): explica e bloqueia o envio', async (reason, text) => {
    api.getSlabUnsealOptions.mockResolvedValue(options({ eligible: false, reason, sticker: null }));
    open();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: SUBMIT })).toBeDisabled();
    expect(screen.queryByLabelText(new RegExp(`^${DATE}`))).toBeNull();
  });

  const LIMIT = '2026-11-20T12:00:00.000Z';
  test.each([
    ['unsealedAt', 'BEFORE_SLAB_ACQUIRED', { acquiredAt: LIMIT }, `The date cannot be before you got the Sticker Slab (${formatDate(LIMIT, 'en')}).`, DATE],
    ['unsealedAt', 'BEFORE_LAST_OPERATION', { occurredAt: LIMIT }, null, DATE],
    ['unsealedAt', 'FUTURE', {}, null, DATE],
    ['tradeUnlockAt', 'TRADE_UNLOCK_BEFORE_UNSEALED', { tradeUnlockAt: LIMIT }, 'The trade lock end cannot be before the removal.', LOCK],
  ] as const)('erro de data no campo %s (%s), com texto próprio e sem invalidar', async (name, reason, params, text, label) => {
    const qc = client();
    qc.setQueryData(queryKeys.profitSummary.all, { stale: true });
    api.unsealSlab.mockRejectedValue(new ApiRequestError('OPERATION_DATE_INVALID', 'mensagem crua', 422, { field: name, params: { reason, ...params } }));
    open(qc);
    await field(DATE);
    await submit();
    await waitFor(async () => expect(await field(label)).toHaveAttribute('aria-invalid', 'true'));
    if (text) expect(screen.getAllByText(text, { exact: false }).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain('mensagem crua');
    expect(document.body.textContent).not.toMatch(/errorReasons\./);
    expect(qc.getQueryState(queryKeys.profitSummary.all)?.isInvalidated).toBe(false);
  });

  test.each(['ITEM_CONSUMED', 'ITEM_NOT_IN_STOCK', 'SLAB_UNSEAL_NOT_ALLOWED'])('erro de estado (%s): aviso no topo e recarrega as listas', async (code) => {
    const qc = client();
    qc.setQueryData(queryKeys.profitSummary.all, { stale: true });
    api.unsealSlab.mockRejectedValue(new ApiRequestError(code, 'x', 409, { params: { itemId: 7 } }));
    const spies = open(qc);
    await field(DATE);
    await submit();
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    await waitFor(() => expect(qc.getQueryState(queryKeys.profitSummary.all)?.isInvalidated).toBe(true));
    expect(spies.onDone).not.toHaveBeenCalled();
  });

  test('ITEM_NOT_FOUND fecha pelo onGone; erro da prévia bloqueia o envio', async () => {
    api.unsealSlab.mockRejectedValue(new ApiRequestError('ITEM_NOT_FOUND', 'x', 404));
    const spies = open();
    await field(DATE);
    await submit();
    await waitFor(() => expect(spies.onGone).toHaveBeenCalled());
    cleanup();
    api.getSlabUnsealOptions.mockRejectedValue(new ApiRequestError('ITEM_NOT_FOUND', 'x', 404));
    open();
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
    expect(screen.getByRole('button', { name: SUBMIT })).toBeDisabled();
  });

  test('não envia duas vezes durante o envio', async () => {
    let resolve: (v: unknown) => void = () => {};
    api.unsealSlab.mockReturnValue(new Promise((r) => { resolve = r; }));
    open();
    await field(DATE);
    const button = screen.getByRole('button', { name: SUBMIT });
    await userEvent.click(button);
    await userEvent.click(button);
    expect(api.unsealSlab).toHaveBeenCalledTimes(1);
    resolve({ operation: {}, stickerItem: slab(), slabItemId: 7 });
  });

  test('sucesso invalida inventário, vendas, lojas, saldos, lucro real, histórico, mercado e importações', async () => {
    const qc = client();
    const seeded = [
      queryKeys.items.list({ status: 'EM_ESTOQUE' }), queryKeys.items.groups({ view: 'grouped' }), queryKeys.items.operations(7),
      queryKeys.sales.stats({ period: '30d' }), queryKeys.stores.all, queryKeys.storeBalances.current, queryKeys.profitSummary.all,
      queryKeys.marketValues.summary, queryKeys.imports.batches,
    ];
    for (const key of seeded) qc.setQueryData(key, { stale: true });
    open(qc);
    await field(DATE);
    await submit();
    for (const key of seeded) await waitFor(() => expect(qc.getQueryState(key)?.isInvalidated, key.join('.')).toBe(true));
  });
});

describe('menu "Retirar do slab"', () => {
  const handlers = (extra: Partial<UnitRowHandlers> = {}): UnitRowHandlers => ({
    onEdit: vi.fn(), onSell: vi.fn(), onUnsell: vi.fn(), onDelete: vi.fn(), onHistory: vi.fn(), onOffSale: vi.fn(), onForSale: vi.fn(), ...extra,
  });
  const menu = async (item: ItemView, h = handlers({ onUnsealSlab: vi.fn() })) => {
    renderUi(<ItemRowActions item={item} handlers={h} />);
    await userEvent.click(screen.getByRole('button', { name: /More actions/ }));
    await screen.findAllByRole('menuitem');
    return h;
  };
  const entry = () => screen.queryByRole('menuitem', { name: /^Remove from Sticker Slab/ });

  test('habilitada no slab; clicar chama o manipulador com a unidade', async () => {
    const item = slab();
    const h = await menu(item);
    await userEvent.click(entry()!);
    expect(h.onUnsealSlab).toHaveBeenCalledWith(item);
  });

  test('sticker fora do catálogo: visível, desabilitada com o motivo', async () => {
    const h = await menu(slab({ slabUnseal: { allowed: false, reason: 'STICKER_NOT_FOUND' } }));
    expect(entry()).toHaveAttribute('aria-disabled', 'true');
    expect(within(entry()!).getByText(/is not in the catalog/)).toBeInTheDocument();
    await userEvent.click(entry()!);
    expect(h.onUnsealSlab).not.toHaveBeenCalled();
  });

  test.each([
    ['"Outro" comum', makeItem({ category: 'OUTRO', slabUnseal: null })],
    ['sticker', makeItem({ category: 'STICKER', slabUnseal: null })],
    ['slab consumido', slab({ status: 'CONSUMIDO', slabUnseal: null })],
    ['slab vendido', slab({ status: 'VENDIDO', slabUnseal: null })],
  ])('ausente em %s', async (_name, item) => {
    await menu(item);
    expect(entry()).toBeNull();
  });

  test('sem o manipulador (página de vendas) a entrada não aparece', async () => {
    await menu(slab(), handlers());
    expect(entry()).toBeNull();
  });

  test('no inventário individual a ação chega à linha', async () => {
    const onUnsealSlab = vi.fn();
    const item = slab();
    renderUi(
      <InventoryTable items={[item]} stores={STORES} handlers={handlers({ onUnsealSlab })} limits={{ fastTurnoverDays: 7, slowItemDays: 21 }}
        density="compact" order="desc" onOrderChange={() => {}} />,
      { client: client() },
    );
    await userEvent.click(screen.getByRole('button', { name: /More actions/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: SUBMIT }));
    expect(onUnsealSlab).toHaveBeenCalledWith(item);
  });
});

describe('menu na visão agrupada', () => {
  test('as unidades expandidas têm a ação', async () => {
    const onUnsealSlab = vi.fn();
    const unit = slab({ id: 1 });
    const group: ItemGroup = {
      key: 'k1', name: SLAB_NAME, category: 'OUTRO', variant: null, exterior: null, phase: null, catalog: null, quantity: 1, totalCostUsdCents: 100,
      avgCostUsdCents: 100, costUsesRecordedFx: false, approxCurrency: 'USD', approx: null, componentUnits: 0, stagnantCount: 0,
      stock: { total: 1, forSale: 1, tradeLocked: 0, offSale: 0, nextUnlockAt: null }, units: [unit],
    };
    const handlers: UnitRowHandlers = { onEdit: vi.fn(), onSell: vi.fn(), onUnsell: vi.fn(), onDelete: vi.fn(), onHistory: vi.fn(), onOffSale: vi.fn(), onForSale: vi.fn(), onUnsealSlab };
    renderUi(
      <InventoryGroupTable groups={[group]} stores={STORES} handlers={handlers} limits={{ fastTurnoverDays: 7, slowItemDays: 21 }} density="compact"
        order="desc" onOrderChange={() => {}} onToggle={() => {}} expandedKeys={new Set(['k1'])} />,
      { client: client() },
    );
    const unitRow = document.querySelector('tr[data-row-id="1"]') as HTMLElement;
    await userEvent.click(within(unitRow).getByRole('button', { name: /More actions/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: SUBMIT }));
    expect(onUnsealSlab).toHaveBeenCalledWith(unit);
  });
});

describe('histórico e nota de origem', () => {
  const operation = (extra: Record<string, unknown> = {}) => ({
    id: 11, kind: 'UNSEAL_SLAB', outcome: 'TRANSFERRED', occurredAt: '2026-12-10T12:00:00.000Z', undoneAt: null, note: null, role: 'CREATED',
    lossUsdCents: null, endedBy: null, counterparts: [{ itemId: 5, name: SLAB_NAME, localizedName: null, role: 'CONSUMED', status: 'CONSUMIDO' }],
    undoable: true, undoBlockedReason: null, detail: { container: null, decision: null, undoneGenerated: null }, ...extra,
  });

  test('desfazer com textos próprios', async () => {
    api.listItemOperations.mockResolvedValue([operation()]);
    api.undoOperation.mockResolvedValue({ operation: {}, items: [] });
    renderUi(<ItemOperationsList item={makeItem({ id: 7 })} />, { client: client() });
    expect(await screen.findByText(/Removed from Sticker Slab/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo removal' }));
    expect(await screen.findByText('Undo the removal from the slab?')).toBeInTheDocument();
    expect(screen.getByText(/The sticker obtained is deleted/)).toBeInTheDocument();
  });

  test('desfeita: mostra o sticker gerado que saiu e não oferece desfazer', async () => {
    api.listItemOperations.mockResolvedValue([operation({
      undoneAt: '2026-12-11T12:00:00.000Z', undoable: false, detail: { container: null, decision: null, undoneGenerated: { name: 'Sticker | Titan | Katowice 2014' } },
    })]);
    renderUi(<ItemOperationsList item={makeItem({ id: 7 })} />, { client: client() });
    expect(await screen.findByText(/Sticker \| Titan \| Katowice 2014/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo removal' })).toBeNull();
  });

  test('slab consumido: "removed from slab, became <sticker>" (nunca "opened")', async () => {
    api.listItemOperations.mockResolvedValue([]);
    const consumed = slab({
      status: 'CONSUMIDO', slabUnseal: null,
      consumedIn: { operationId: 11, occurredAt: '2026-12-10T12:00:00.000Z', kind: 'UNSEAL_SLAB', lost: false, targetItemId: 8, targetName: 'Sticker | A' },
    });
    renderUi(<ItemOperationsList item={consumed} />, { client: client() });
    const note = await screen.findByText(/removed from slab, became Sticker \| A/);
    expect(note.textContent).not.toMatch(/opened/);
  });

  test('abertura de caixa mantém o texto próprio', async () => {
    api.listItemOperations.mockResolvedValue([]);
    const consumed = makeItem({
      id: 3, status: 'CONSUMIDO',
      consumedIn: { operationId: 1, occurredAt: '2026-12-10T12:00:00.000Z', kind: 'OPEN_CASE', lost: false, targetItemId: 8, targetName: 'AK' },
    });
    renderUi(<ItemOperationsList item={consumed} />, { client: client() });
    expect(await screen.findByText(/used to open AK/)).toBeInTheDocument();
  });

  test('nota de origem do sticker: "removed from <slab>"', () => {
    renderUi(<GeneratedFromNote item={makeItem({
      generatedFrom: { operationId: 11, occurredAt: '2026-12-10T12:00:00.000Z', kind: 'UNSEAL_SLAB', container: null, decision: null, containerName: SLAB_NAME, keyName: null },
    })} />);
    expect(screen.getByText(`removed from ${SLAB_NAME}`)).toBeInTheDocument();
  });
});

describe('textos nos 13 idiomas', () => {
  const LANGS: Language[] = ['en', 'pt-BR', 'es', 'ru', 'tr', 'fr', 'it', 'zh-CN', 'de', 'pl', 'uk', 'ja', 'ko'];
  const flat = (obj: unknown, prefix = ''): Record<string, string> => {
    const out: Record<string, string> = {};
    if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) Object.assign(out, typeof v === 'string' ? { [`${prefix}${k}`]: v } : flat(v, `${prefix}${k}.`));
    return out;
  };
  const dictionaries = async () => Object.fromEntries(await Promise.all(LANGS.map(async (c) => [c, flat(await loadMessages(c))] as const))) as Record<Language, Record<string, string>>;
  const markers = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const isKey = (k: string) =>
    k.startsWith('slabUnsealForm.') || k.startsWith('inventory.actions.unsealSlab') || k === 'operations.generatedFrom.UNSEAL_SLAB'
    || /^operations\.(consumedInUnseal|undoUnseal\w*)$/.test(k) || k === 'errors.SLAB_UNSEAL_NOT_ALLOWED' || k.startsWith('errorReasons.SLAB_UNSEAL_NOT_ALLOWED_')
    || k === 'errorReasons.OPERATION_DATE_INVALID_BEFORE_SLAB_ACQUIRED' || k === 'errorReasons.OPERATION_DATE_INVALID_TRADE_UNLOCK_BEFORE_UNSEALED';
  const PARAMS: Record<string, string> = {
    'slabUnsealForm.title': 'name', 'slabUnsealForm.earliestHint': 'date', 'slabUnsealForm.summary': 'cost', 'slabUnsealForm.success': 'name',
    'operations.generatedFrom.UNSEAL_SLAB': 'container', 'operations.consumedInUnseal': 'date,target', 'errorReasons.OPERATION_DATE_INVALID_BEFORE_SLAB_ACQUIRED': 'date',
  };

  test('as 25 chaves novas existem em todos, sem vazio, com os marcadores que o código passa', async () => {
    const all = await dictionaries();
    const keys = Object.keys(all.en).filter(isKey);
    expect(keys.length).toBe(25);
    const problems: string[] = [];
    for (const code of LANGS) {
      for (const key of keys) {
        const text = all[code][key];
        if (text === undefined || text.trim() === '') problems.push(`${code}: falta ${key}`);
        else if (markers(text) !== (PARAMS[key] ?? '')) problems.push(`${code}: marcadores de ${key}: ${markers(text)}`);
        else if (code !== 'en' && text === all.en[key] && !(code === 'fr' && key === 'slabUnsealForm.note')) problems.push(`${code}: igual ao inglês ${key}`);
      }
      if (!all[code]['operations.kind.UNSEAL_SLAB']) problems.push(`${code}: falta operations.kind.UNSEAL_SLAB`);
    }
    expect(problems).toEqual([]);
  });

  test('o erro está na lista de códigos; "Sticker Slab" não é traduzido nas ações', async () => {
    expect(API_ERROR_CODES).toContain('SLAB_UNSEAL_NOT_ALLOWED');
    const all = await dictionaries();
    for (const code of LANGS) {
      expect(all[code]['operations.kind.UNSEAL_SLAB'], code).toContain('Sticker Slab');
      expect(all[code]['slabUnsealForm.submit'], code).toContain(code === 'pt-BR' ? 'slab' : 'Sticker Slab');
    }
  });

  test('o texto de "consumido" na retirada não fala em abrir (en) e o da abertura não mudou', async () => {
    const all = await dictionaries();
    expect(all.en['operations.consumedInUnseal']).toBe('Consumed on {date}: removed from slab, became {target}');
    expect(all.en['operations.consumedInOpen']).toBe('Consumed on {date}: used to open {target}');
    for (const code of LANGS) expect(all[code]['operations.consumedInUnseal'], code).not.toBe(all[code]['operations.consumedInOpen']);
  });

  test.each(LANGS)('modal renderizado em %s: nenhum marcador {x} nem chave crua', async (code) => {
    const messages = await loadMessages(code);
    renderUi(<UnsealSlabModal item={slab()} onClose={vi.fn()} onDone={vi.fn()} onGone={vi.fn()} />, { client: client(), language: code, messages });
    await screen.findByText('→ Sticker | Titan | Katowice 2014');
    await waitFor(() => expect(document.querySelector('input[name="tradeUnlockAt"]')).not.toBeNull());
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\{\w+\}/);
    expect(text).not.toMatch(/\b(slabUnsealForm|errorReasons|operations|common)\.\w+/);
  });
});
