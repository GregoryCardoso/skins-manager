// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeContentItem, makeContents, makeGroup } from '@/lib/openingsFixtures';
import { makeItem, makeStore, STORES } from '@/lib/testFixtures';
import { renderUi } from '@/test/renderUi';
import type { OpenOptions } from '@/types/api';

const api = vi.hoisted(() => ({
  getOpenOptions: vi.fn(),
  openContainer: vi.fn(),
  getCatalogStatus: vi.fn(),
  searchCatalog: vi.fn(),
}));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));

import ItemFormModal from './ItemFormModal';
import OpenContainerModal from './OpenContainerModal';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = (extra: Partial<OpenOptions> = {}): OpenOptions => ({
  kind: 'CASE', containerName: 'Kilowatt Case', requiredKeyName: 'Kilowatt Case Key',
  keys: [{ itemId: 9, name: 'Kilowatt Case Key', localizedName: null, offSale: false, acquiredAt: '2026-11-01T12:00:00.000Z', effectiveCostUsdCents: 250, costEstimated: false, tradeLocked: false }],
  otherKeysInStock: 0, steamStore: null, defaultFxRate: null, ...extra,
});
const container = makeItem({
  id: 10, name: 'Kilowatt Case', category: 'CAIXA', openable: { kind: 'CASE', compatibleKeys: 1, otherKeysInStock: 0, otherKeyNames: [], requiredKeyName: 'Kilowatt Case Key' },
});

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getCatalogStatus.mockResolvedValue({ countsBySource: { PATCHES: 0 } });
  api.searchCatalog.mockResolvedValue({ items: [], meta: { catalogUpdatedAt: null, total: 0 } });
  api.getOpenOptions.mockResolvedValue(options());
});
afterEach(cleanup);

function renderModal(contents?: ReturnType<typeof makeContents> | null) {
  return renderUi(
    <OpenContainerModal item={container} stores={STORES} contents={contents} onClose={vi.fn()} onDone={vi.fn()} onGone={vi.fn()} onRegisterKey={vi.fn()} />,
    { client: client() },
  );
}

describe('OpenContainerModal com a lista do que pode sair (16.4)', () => {
  test('sem a lista (inventário): não há atalho nem aviso', async () => {
    renderModal();
    await screen.findByText('Item obtained');
    expect(screen.queryByLabelText('Pick from what can come out')).not.toBeInTheDocument();
    expect(screen.queryByText(/not in the list of what can come out/)).not.toBeInTheDocument();
  });

  test('com a lista: o atalho escolhe o item (agrupado por raridade) e dispensa a busca; item da lista não avisa', async () => {
    const user = userEvent.setup();
    renderModal(makeContents());
    const select = await screen.findByLabelText('Pick from what can come out');
    expect(select.querySelectorAll('optgroup').length).toBeGreaterThan(1);
    await user.selectOptions(select, 'skin-ak');
    expect(await screen.findByRole('button', { name: /Change item|Change/ })).toBeInTheDocument();
    expect(select).toHaveValue('skin-ak');
    expect(screen.queryByText(/not in the list of what can come out/)).not.toBeInTheDocument();
  });

  test('item de fora da lista: aparece o aviso (e só ele)', async () => {
    api.searchCatalog.mockResolvedValue({
      items: [{ id: 'skin-fora', name: 'M4A4 | Howl', category: 'SKIN', imageUrl: null, hasStattrak: true, hasSouvenir: false, phases: [] }],
      meta: { catalogUpdatedAt: null, total: 1 },
    });
    const user = userEvent.setup();
    renderModal(makeContents({ groups: [makeGroup({ items: [makeContentItem({ catalogIds: ['skin-ak'], name: 'AK-47 | Redline' })] })] }));
    const search = await screen.findByLabelText('Catalog item');
    await user.type(search, 'howl');
    await user.click(await screen.findByRole('option', { name: /M4A4 \| Howl/ }));
    expect(await screen.findByText(/not in the list of what can come out/)).toBeInTheDocument();
  });
});

describe('Cadastrar chave pelo atalho (16.4)', () => {
  test('o cadastro abre com o nome da chave e a loja Steam do usuário já escolhida', () => {
    const stores = [...STORES, makeStore({ id: 7, name: 'Minha Steam', currency: 'BRL', isSteamStore: true })];
    renderUi(<ItemFormModal preset={{ name: 'Kilowatt Case Key' }} stores={stores} onClose={vi.fn()} onSaved={vi.fn()} onGone={vi.fn()} />, { client: client() });
    expect(screen.getByDisplayValue('Kilowatt Case Key')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Minha Steam')).toBeInTheDocument();
  });
});
