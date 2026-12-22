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
import type { OpenOptions } from '@/types/api';

// QA da 16.4: fluxo completo pela página com o modal REAL (o teste do implementador usa um stub): abrir pela aba invalida e recarrega tudo.
const api = vi.hoisted(() => ({
  getOpeningContainers: vi.fn(),
  getOpeningContents: vi.fn(),
  listOpenings: vi.fn(),
  listStores: vi.fn(),
  getItem: vi.fn(),
  undoOperation: vi.fn(),
  getOpenOptions: vi.fn(),
  openContainer: vi.fn(),
  getCatalogStatus: vi.fn(),
  searchCatalog: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));

import OpeningsPage from './page';

const terminal = makeContainer({ itemId: 3, name: 'Sealed Genesis Terminal', catalogId: 'crate-5176', kind: 'TERMINAL', requiredKeyName: null, compatibleKeyCount: 0, effectiveCostUsdCents: 400 });
const caseWithKey = makeContainer({ itemId: 1, name: 'Kilowatt Case', catalogId: 'crate-kilowatt', compatibleKeyCount: 1 });
const caseNoKey = makeContainer({ itemId: 2, name: 'Chroma Case', catalogId: 'crate-chroma', compatibleKeyCount: 0, requiredKeyName: 'Chroma Case Key' });

const terminalOptions = (extra: Partial<OpenOptions> = {}): OpenOptions => ({
  kind: 'TERMINAL', containerName: 'Sealed Genesis Terminal', requiredKeyName: null, keys: [], otherKeysInStock: 0, steamStore: null, defaultFxRate: null, ...extra,
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...renderUi(<OpeningsPage />, { client, withToast: true }) };
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getOpeningContainers.mockResolvedValue(makeContainers([terminal, caseWithKey, caseNoKey]));
  api.getOpeningContents.mockImplementation((catalogId: string) => Promise.resolve(makeContents({ catalogId })));
  api.listOpenings.mockResolvedValue(makeHistory([]));
  api.listStores.mockResolvedValue([]);
  api.getCatalogStatus.mockResolvedValue({ countsBySource: { PATCHES: 0 } });
  api.searchCatalog.mockResolvedValue({ items: [], meta: { catalogUpdatedAt: null, total: 0 } });
  api.getOpenOptions.mockResolvedValue(terminalOptions());
  api.getItem.mockResolvedValue(makeItem({ id: 3, name: 'Sealed Genesis Terminal', category: 'OUTRO', cost: { effectiveUsdCents: 400, estimated: false } as never }));
});
afterEach(cleanup);

describe('abrir pela aba com o modal real', () => {
  test('terminal recusado: confirmação, chamada com decisão DECLINE e recarga de recipientes e histórico (sem F5)', async () => {
    const user = userEvent.setup();
    api.openContainer.mockResolvedValue({ operation: { id: 11 }, generatedItem: null, consumedIds: [3] });
    renderPage();
    await screen.findByText('Sealed Genesis Terminal');
    const containerCalls = api.getOpeningContainers.mock.calls.length;
    const listCalls = api.listOpenings.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Open Sealed Genesis Terminal' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /Don't buy/ }));
    // sem item obtido para escolher: o terminal recusado não gera nada
    expect(within(dialog).queryByText('Item obtained')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Record the loss' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Do not buy' }));
    await waitFor(() => expect(api.openContainer).toHaveBeenCalledTimes(1));
    expect(api.openContainer.mock.calls[0][0]).toBe(3);
    expect(api.openContainer.mock.calls[0][1]).toMatchObject({ decision: 'DECLINE' });
    expect(api.openContainer.mock.calls[0][1]).not.toHaveProperty('generated');
    await waitFor(() => expect(api.getOpeningContainers.mock.calls.length).toBeGreaterThan(containerCalls));
    await waitFor(() => expect(api.listOpenings.mock.calls.length).toBeGreaterThan(listCalls));
    expect(await screen.findByText(/was not bought/)).toBeInTheDocument();
  });

  test('terminal: "Comprar" sem loja Steam escolhida avisa, oferece "Ir para Lojas" e não deixa enviar', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Sealed Genesis Terminal');
    await user.click(screen.getByRole('button', { name: 'Open Sealed Genesis Terminal' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: 'Buy the item' }));
    expect(within(dialog).getByText(/choose your Steam store/)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Go to Stores' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Open' })).toBeDisabled();
    expect(api.openContainer).not.toHaveBeenCalled();
  });

  test('caixa: o atalho do conteúdo preenche o item obtido; abrir envia keyItemId e o item escolhido', async () => {
    const user = userEvent.setup();
    api.getOpenOptions.mockResolvedValue({
      kind: 'CASE', containerName: 'Kilowatt Case', requiredKeyName: 'Kilowatt Case Key',
      keys: [{ itemId: 9, name: 'Kilowatt Case Key', localizedName: null, offSale: false, acquiredAt: '2026-11-01T12:00:00.000Z', effectiveCostUsdCents: 250, costEstimated: false, tradeLocked: false }],
      otherKeysInStock: 0, steamStore: null, defaultFxRate: null,
    } satisfies OpenOptions);
    api.getItem.mockResolvedValue(makeItem({ id: 1, name: 'Kilowatt Case', category: 'CAIXA', cost: { effectiveUsdCents: 200, estimated: false } as never }));
    api.openContainer.mockResolvedValue({ operation: { id: 12 }, generatedItem: makeItem({ id: 50 }), consumedIds: [1, 9] });
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Open Kilowatt Case' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(await within(dialog).findByLabelText('Pick from what can come out'), 'skin-ak');
    expect(within(dialog).queryByText(/not in the list/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(api.openContainer).toHaveBeenCalledTimes(1));
    const [id, body] = api.openContainer.mock.calls[0];
    expect(id).toBe(1);
    expect(body).toMatchObject({ keyItemId: 9, generated: { catalogId: 'skin-ak' } });
  });

  test('"Cadastrar chave" sem loja Steam configurada: o cadastro abre só com o nome da chave (sem loja pré-escolhida)', async () => {
    const user = userEvent.setup();
    api.listStores.mockResolvedValue([
      { id: 1, name: 'CSFloat', currency: 'USD', isActive: true, isPrimary: true, sellsHere: true, saleFeeType: 'DEDUCTED', saleFeeRate: 0.02, saleFeeRounding: 'CEIL', saleMinFeeCents: null, saleFixedFeeCents: 0, allowsWithdrawal: false, withdrawalFeeRate: null, withdrawalFixedFeeCents: 0, saleHoldDays: 0, createdAt: '', updatedAt: '', saleFeesConfigured: true, inUse: false },
    ]);
    renderPage();
    const row = (await screen.findByText('Chroma Case')).closest('li') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Register key' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByDisplayValue('Chroma Case Key')).toBeInTheDocument();
    expect(within(dialog).queryByDisplayValue('Steam')).not.toBeInTheDocument();
  });
});

describe('conteúdo e acessibilidade', () => {
  test('grupo ★ vem recolhido (itens só depois de expandir); grupo comum já mostra os itens', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Show what can come out of Kilowatt Case' }));
    expect(await screen.findByText('AWP | Dragon Lore')).toBeInTheDocument();
    expect(screen.queryByText('★ Karambit | Fade')).not.toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: /Show items \(1\)/ });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(await screen.findByText('★ Karambit | Fade')).toBeInTheDocument();
  });

  test('botões e imagens têm nome acessível; listas têm rótulo; o histórico desfeito não tem botão "Desfazer"', async () => {
    api.listOpenings.mockResolvedValue(makeHistory([makeEntry({ operationId: 1 }), makeEntry({ operationId: 2, undoneAt: '2026-11-20T12:00:00.000Z', canUndo: false, undoBlockedReason: 'ALREADY_UNDONE' })], makeSummary()));
    const { container } = renderPage();
    await screen.findByText('Kilowatt Case');
    for (const button of screen.getAllByRole('button')) {
      const name = button.getAttribute('aria-label') ?? button.textContent ?? '';
      expect(name.trim().length, button.outerHTML).toBeGreaterThan(0);
    }
    for (const img of container.querySelectorAll('img')) expect(img.hasAttribute('alt')).toBe(true);
    expect(screen.getByRole('list', { name: 'Containers in stock' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
  });

  test('"Mostrar conteúdo" marca o botão com aria-pressed e só um recipiente fica selecionado', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Kilowatt Case');
    const a = screen.getByRole('button', { name: 'Show what can come out of Kilowatt Case' });
    const b = screen.getByRole('button', { name: 'Show what can come out of Chroma Case' });
    await user.click(a);
    expect(a).toHaveAttribute('aria-pressed', 'true');
    await user.click(b);
    expect(a).toHaveAttribute('aria-pressed', 'false');
    expect(b).toHaveAttribute('aria-pressed', 'true');
  });

  test('conteúdo com muitas skins e fases do Doppler: uma linha com as fases', async () => {
    const user = userEvent.setup();
    api.getOpeningContents.mockResolvedValue(makeContents({
      groups: [makeGroup({ rarity: 'Covert', items: [makeContentItem({ catalogIds: ['d1', 'd2'], name: '★ Karambit | Doppler', category: 'FACA', phases: ['Phase 1', 'Phase 2'] }), ...Array.from({ length: 30 }, (_, i) => makeContentItem({ catalogIds: [`s${i}`], name: `Skin ${i}` }))] })],
    }));
    renderPage();
    await screen.findByText('Kilowatt Case');
    await user.click(screen.getByRole('button', { name: 'Show what can come out of Kilowatt Case' }));
    expect(await screen.findByText('Phase 1 · Phase 2')).toBeInTheDocument();
    expect(screen.getByText('Skin 29')).toBeInTheDocument();
  });
});
