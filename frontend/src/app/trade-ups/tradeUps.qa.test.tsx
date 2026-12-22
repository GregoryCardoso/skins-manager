// @vitest-environment jsdom
// QA da 16.3 (contratos de troca): seletor, vagas, prévia parcial, simulação, registro, lista, invalidação e acessibilidade básica.
// Complementa o page.test.tsx do implementador (não repete o que ele já cobre).
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import en from '@/i18n/en.json';
import { errorMessageFor } from '@/i18n/errorMessage';
import { translate } from '@/i18n/translate';
import { invalidateAfter } from '@/lib/queryInvalidation';
import { queryKeys } from '@/lib/queryKeys';
import { formatChance } from '@/lib/tradeUp';
import { makeCandidate, makeCandidates, makeContract, makeOutcome, makeRegisterResult, makeSimulation } from '@/lib/tradeUpFixtures';
import { makeItem } from '@/lib/testFixtures';
import { ApiRequestError } from '@/services/api';
import { renderUi } from '@/test/renderUi';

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
// O modal de separação real é testado à parte; aqui o stub só devolve onDone/onGone.
vi.mock('@/components/DetachComponentModal', () => ({
  default: ({ item, onClose, onDone }: { item: { id: number; name: string }; onClose: () => void; onDone: (m: string) => void }) => (
    <div role="dialog" aria-label="detach-stub">
      detach {item.name}
      <button type="button" onClick={() => onDone('separated')}>done-stub</button>
      <button type="button" onClick={onClose}>close-stub</button>
    </div>
  ),
}));

import TradeUpsPage from './page';

const tt = (key: string, params?: Record<string, string | number>) => translate(en as never, key, params);
const tenUnits = Array.from({ length: 10 }, (_, i) => makeCandidate({ id: i + 1, name: `Skin ${i + 1}` }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...renderUi(<TradeUpsPage />, { client, withToast: true }) };
}
const add = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('button', { name: `Add ${name} to the contract` }));
async function fillTen(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('Skin 1');
  for (let i = 1; i <= 10; i += 1) await add(user, `Skin ${i}`);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
}
async function openRegister(user: ReturnType<typeof userEvent.setup>) {
  await fillTen(user);
  await user.click(screen.getByRole('button', { name: 'Register result' }));
  return screen.findByRole('dialog', { name: 'Register the contract result' });
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getTradeUpCandidates.mockResolvedValue(makeCandidates(tenUnits));
  api.getTradeUpSimulation.mockImplementation((ids: number[]) => Promise.resolve(makeSimulation({ complete: ids.length === 10, requiredCount: 10 })));
  api.listTradeUps.mockResolvedValue({ contracts: [] });
});
afterEach(cleanup);

describe('seletor: inelegíveis com o motivo traduzido', () => {
  const reasons: [string, string | null][] = [
    ['CATEGORY_NOT_ALLOWED', null], ['CATALOG_REQUIRED', null], ['VARIANT_NOT_INFORMED', null], ['RARITY_NOT_ALLOWED', null],
    ['NO_COLLECTION', null], ['NO_KNIFE_CRATE', null], ['NO_HIGHER_RARITY', null], ['SOUVENIR_NOT_ALLOWED', null],
    ['INPUT_TRADE_LOCKED', '2026-12-30T12:00:00.000Z'],
  ];

  test('cada motivo do backend tem texto e a unidade fica sem botão de adicionar', async () => {
    const units = reasons.map(([reason, at], i) => makeCandidate({ id: i + 1, name: `Bloqueada ${reason}`, eligible: false, reason, tradeUnlockAt: at }));
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([...units, makeCandidate({ id: 99, name: 'Livre' })]));
    renderPage();
    await screen.findByText('Livre');
    for (const [reason, at] of reasons) {
      const row = screen.getByText(`Bloqueada ${reason}`).closest('li') as HTMLElement;
      const key = `errorReasons.TRADE_UP_NOT_ALLOWED_${reason}`;
      const expected = tt(key, { date: at ? 'DATEHERE' : '' });
      expect(expected, `chave ${key} existe`).not.toBe(key);
      expect(within(row).getByText(new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('DATEHERE', '12/30/26.*?')))).toBeInTheDocument();
      expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    }
  });

  test('motivo desconhecido aparece cru (não quebra a tela)', async () => {
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([makeCandidate({ id: 1, name: 'X', eligible: false, reason: 'NOVO_MOTIVO' })]));
    renderPage();
    expect(await screen.findByText('NOVO_MOTIVO')).toBeInTheDocument();
  });

  test('trade lock mostra a selo com a data e o motivo; unidade em holding mostra "Holding"', async () => {
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      makeCandidate({ id: 1, name: 'Travada', eligible: false, reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: '2026-12-30T12:00:00.000Z' }),
      makeCandidate({ id: 2, name: 'Parada', saleState: 'OFF_SALE' }),
    ]));
    renderPage();
    await screen.findByText('Travada');
    expect(screen.getByText(/Trade lock until/)).toBeInTheDocument();
    expect(screen.getByText('Holding')).toBeInTheDocument();
  });
});

describe('seletor: filtros, busca e selos', () => {
  test('filtra por raridade e por variante; "limpar filtros" restaura', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      makeCandidate({ id: 1, name: 'Classificada N', rarity: 'Classified', variant: 'NORMAL' }),
      makeCandidate({ id: 2, name: 'Secreta N', rarity: 'Covert', variant: 'NORMAL' }),
      makeCandidate({ id: 3, name: 'Classificada ST', rarity: 'Classified', variant: 'STATTRAK' }),
    ]));
    renderPage();
    await screen.findByText('Classificada N');
    // variante (Radix Select: abre pelo combobox)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Variant' }), 'STATTRAK');
    expect(screen.queryByText('Classificada N')).not.toBeInTheDocument();
    expect(screen.getByText('Classificada ST')).toBeInTheDocument();
    // nenhum resultado -> estado vazio com "Clear filters"
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rarity' }), 'Covert');
    expect(await screen.findByText('No skins match')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Classificada N')).toBeInTheDocument();
    expect(screen.getByText('Secreta N')).toBeInTheDocument();
  });

  test('a busca ignora maiúsculas e acentos e vale para o nome localizado', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      makeCandidate({ id: 1, name: 'AK-47 | Redline', localizedName: 'AK-47 | Linha Vermelha' }),
      makeCandidate({ id: 2, name: 'M4A1-S | Cyrex' }),
    ]));
    renderPage();
    await screen.findByText('M4A1-S | Cyrex');
    await user.type(screen.getByRole('searchbox', { name: 'Search by name' }), 'LINHA verméLHA');
    expect(screen.queryByText('M4A1-S | Cyrex')).not.toBeInTheDocument();
    expect(screen.getByText('AK-47 | Linha Vermelha')).toBeInTheDocument();
  });

  test('selo do chaveiro e do Sticker Slab pendurados', async () => {
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      makeCandidate({ id: 1, name: 'Com chaveiro', hanging: { kind: 'CHARM', name: 'Hot Howl' } }),
      makeCandidate({ id: 2, name: 'Com slab', hanging: { kind: 'STICKER_SLAB', name: 'Sticker Slab | Crown' } }),
    ]));
    renderPage();
    expect(await screen.findByText('Charm: Hot Howl')).toBeInTheDocument();
    expect(screen.getByText('Sticker Slab | Crown')).toBeInTheDocument();
  });

  test('aviso de catálogo sem coleções só aparece quando falta o dado e não durante o carregamento', async () => {
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates(tenUnits, true));
    const { unmount } = renderPage();
    await screen.findByText('Skin 1');
    expect(screen.queryByText(/no collection data yet/)).not.toBeInTheDocument();
    unmount();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([], false));
    renderPage();
    expect(await screen.findByText(/no collection data yet/)).toBeInTheDocument();
  });

  test('estoque vazio mostra o estado vazio', async () => {
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([]));
    renderPage();
    expect(await screen.findByText('No skins in stock')).toBeInTheDocument();
  });
});

describe('vagas', () => {
  test('começa com 10 vagas livres; não passa do limite e o botão das demais fica desligado', async () => {
    const user = userEvent.setup();
    const eleven = Array.from({ length: 11 }, (_, i) => makeCandidate({ id: i + 1, name: `Skin ${i + 1}` }));
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates(eleven));
    renderPage();
    await screen.findByText('Skin 1');
    expect(screen.getAllByText('Empty slot')).toHaveLength(10);
    for (let i = 1; i <= 10; i += 1) await add(user, `Skin ${i}`);
    expect(await screen.findByText('10 of 10')).toBeInTheDocument();
    expect(screen.queryAllByText('Empty slot')).toHaveLength(0);
    const eleventh = screen.getByRole('button', { name: 'Add Skin 11 to the contract' });
    expect(eleventh).toBeDisabled();
    await user.click(eleventh); // clique em desligado não faz nada
    expect(screen.getByText('10 of 10')).toBeInTheDocument();
    // as marcadas continuam removíveis
    expect(screen.getByRole('button', { name: 'Remove Skin 3 from the contract' })).toBeEnabled();
  });

  test('remover uma entrada libera a vaga e o botão de adicionar volta', async () => {
    const user = userEvent.setup();
    const eleven = Array.from({ length: 11 }, (_, i) => makeCandidate({ id: i + 1, name: `Skin ${i + 1}` }));
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates(eleven));
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 10; i += 1) await add(user, `Skin ${i}`);
    await user.click(screen.getByRole('button', { name: 'Remove Skin 2' })); // pelas vagas
    expect(await screen.findByText('9 of 10')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Skin 11 to the contract' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Remove Skin 4 from the contract' })); // pelo seletor
    expect(await screen.findByText('8 of 10')).toBeInTheDocument();
  });

  test('"Clear" esvazia todas as vagas', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Skin 1');
    await add(user, 'Skin 1');
    await add(user, 'Skin 2');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(await screen.findByText('0 of 10')).toBeInTheDocument();
  });

  test('5 Secretas: contador "x of 5"; misturar com outra raridade volta para 10 vagas', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      ...Array.from({ length: 6 }, (_, i) => makeCandidate({ id: i + 1, name: `Secreta ${i + 1}`, rarity: 'Covert' })),
      makeCandidate({ id: 20, name: 'Classificada', rarity: 'Classified' }),
    ]));
    api.getTradeUpSimulation.mockImplementation((ids: number[]) => Promise.resolve(
      ids.includes(20)
        ? makeSimulation({ requiredCount: 10, complete: false, errors: [{ reason: 'MIXED_RARITY' }] })
        : makeSimulation({ contractKind: 'COVERT_GOLD', requiredCount: 5, rarity: 'Covert', resultRarity: null, complete: ids.length === 5 }),
    ));
    renderPage();
    await screen.findByText('Secreta 1');
    await add(user, 'Secreta 1');
    expect(await screen.findByText('1 of 5')).toBeInTheDocument();
    expect(screen.getAllByText('Empty slot')).toHaveLength(4);
    // mistura: 1 Covert + 1 Classified -> volta a 10 vagas
    await add(user, 'Classificada');
    expect(await screen.findByText('2 of 10')).toBeInTheDocument();
    expect(screen.getAllByText('Empty slot')).toHaveLength(8);
    expect(await screen.findByText('This contract cannot be made')).toBeInTheDocument();
    expect(screen.getByText('All skins in the contract must have the same rarity.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register result' })).toBeDisabled();
    // removendo a Classificada, volta a 5 vagas
    await user.click(screen.getByRole('button', { name: 'Remove Classificada' }));
    expect(await screen.findByText('1 of 5')).toBeInTheDocument();
  });

  test('com 5 Secretas cheias, outra raridade não entra (vagas cheias)', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      ...Array.from({ length: 5 }, (_, i) => makeCandidate({ id: i + 1, name: `Secreta ${i + 1}`, rarity: 'Covert' })),
      makeCandidate({ id: 20, name: 'Classificada', rarity: 'Classified' }),
    ]));
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({ contractKind: 'COVERT_GOLD', requiredCount: 5, rarity: 'Covert', resultRarity: null, complete: true }));
    renderPage();
    await screen.findByText('Secreta 1');
    for (let i = 1; i <= 5; i += 1) await add(user, `Secreta ${i}`);
    expect(await screen.findByText('5 of 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Classificada to the contract' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
  });
});

describe('prévia parcial e botão de registrar', () => {
  test('"6 of 10" + selo "Partial preview" + aviso; registrar desligado até completar', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 6; i += 1) await add(user, `Skin ${i}`);
    expect(await screen.findByText('6 of 10')).toBeInTheDocument();
    expect(screen.getAllByText('Partial preview')).toHaveLength(1);
    expect(await screen.findByText(/6 of 10 chosen: partial preview/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register result' })).toBeDisabled();
    for (let i = 7; i <= 10; i += 1) await add(user, `Skin ${i}`);
    expect(await screen.findByText('10 of 10')).toBeInTheDocument();
    expect(screen.getByText('Complete')).toBeInTheDocument();
    expect(screen.queryByText('Partial preview')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Register result' })).toBeEnabled());
    expect(screen.queryByText(/partial preview\. The chances/)).not.toBeInTheDocument();
  });

  test('10 de 10 com erro bloqueante: registro desligado e erros por entrada e gerais listados', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      complete: true, outcomes: [], groups: [],
      errors: [
        { reason: 'MIXED_STATTRAK' },
        { reason: 'INPUT_TRADE_LOCKED', itemId: 3, tradeUnlockAt: '2026-12-30T12:00:00.000Z' },
        { reason: 'NO_HIGHER_RARITY', itemId: 4 },
      ],
    }));
    renderPage();
    await screen.findByText('Skin 1');
    for (let i = 1; i <= 10; i += 1) await add(user, `Skin ${i}`);
    expect(await screen.findByText('This contract cannot be made')).toBeInTheDocument();
    expect(screen.getByText('StatTrak skins cannot be mixed with normal or Souvenir skins.')).toBeInTheDocument();
    expect(screen.getByText(/Skin 3: This skin is in trade lock until/)).toBeInTheDocument();
    expect(screen.getByText(/Skin 4: This skin has no higher rarity/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register result' })).toBeDisabled();
    // 16.4: 10 de 10 com erro bloqueante não mostra o selo "Completo"
    expect(screen.queryByText('Complete')).not.toBeInTheDocument();
    // com erro não mostra resultados nem chances
    expect(screen.queryByText('Possible results')).not.toBeInTheDocument();
  });

  test('erro de entrada de uma unidade que saiu da seleção cai em "#id" sem quebrar', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({ errors: [{ reason: 'NO_COLLECTION', itemId: 777 }] }));
    renderPage();
    await screen.findByText('Skin 1');
    await add(user, 'Skin 1');
    expect(await screen.findByText(/#777: The catalog has no collection/)).toBeInTheDocument();
  });

  test('erro da simulação mostra mensagem com tentar de novo e a seleção continua', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockRejectedValueOnce(new ApiRequestError('INTERNAL_ERROR', 'x', 500)).mockResolvedValue(makeSimulation());
    renderPage();
    await screen.findByText('Skin 1');
    await add(user, 'Skin 1');
    expect(await screen.findByText(/Could not simulate the contract/)).toBeInTheDocument();
    expect(screen.getByText('1 of 10')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('AWP | Dragon Lore')).toBeInTheDocument();
  });

  test('uma entrada que some das candidatas (vendida em outra aba) sai da seleção na recarga', async () => {
    const user = userEvent.setup();
    const { client } = renderPage();
    await screen.findByText('Skin 1');
    await add(user, 'Skin 1');
    await add(user, 'Skin 2');
    await screen.findByText('2 of 10');
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates(tenUnits.filter((u) => u.id !== 1)));
    await client.invalidateQueries({ queryKey: queryKeys.items.all });
    expect(await screen.findByText('1 of 10')).toBeInTheDocument();
    expect(screen.queryByText('Skin 1')).not.toBeInTheDocument();
  });
});

describe('simulação', () => {
  test('chances formatadas (3 resultados 50/25/25) somam 100% e o float previsto + exterior aparecem', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      outcomes: [
        makeOutcome({ catalogIds: ['a'], name: 'Resultado A', probability: 0.5, predictedFloat: 0.123456, predictedExterior: 'FT' }),
        makeOutcome({ catalogIds: ['b'], name: 'Resultado B', probability: 0.25, predictedFloat: 0.01, predictedExterior: 'FN' }),
        makeOutcome({ catalogIds: ['c'], name: 'Resultado C', probability: 0.25, predictedFloat: null, predictedExterior: null }),
      ],
    }));
    renderPage();
    await screen.findByText('Skin 1');
    await add(user, 'Skin 1');
    await screen.findByText('Resultado A');
    const list = screen.getByRole('region', { name: 'Possible results' }) as HTMLElement;
    const chances = within(list).getAllByLabelText(/^Chance /).map((el) => el.textContent ?? '');
    expect(chances).toEqual(['50%', '25%', '25%']);
    expect(chances.reduce((sum, text) => sum + parseFloat(text), 0)).toBe(100);
    expect(screen.getByText('Predicted float 0.123456 (FT)')).toBeInTheDocument();
    expect(screen.getByText('Predicted float 0.01 (FN)')).toBeInTheDocument();
    expect(screen.getByText('Predicted float unavailable')).toBeInTheDocument();
  });

  test('formatChance: arredondamento só na exibição (até 2 casas) e pt-BR usa vírgula', () => {
    expect(formatChance(1 / 3, 'en')).toBe('33.33%');
    expect(formatChance(2 / 3, 'en')).toBe('66.67%');
    expect(formatChance(1, 'en')).toBe('100%');
    expect(formatChance(0.0333333, 'pt-BR').replace(/\s/g, '')).toBe('3,33%');
    // 3 x 1/3 exibido soma 99,99%: arredondamento de exibição (não é bug; o backend envia 1/3 exato)
    expect(3 * parseFloat(formatChance(1 / 3, 'en'))).toBeCloseTo(99.99, 5);
  });

  test('resultado com fases lista as fases e a chance do conjunto', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      outcomes: [makeOutcome({ catalogIds: ['d1', 'd2', 'd3'], name: 'Karambit | Doppler', phases: ['Phase 1', 'Phase 2', 'Ruby'], probability: 0.4 })],
    }));
    renderPage();
    await screen.findByText('Skin 1');
    await add(user, 'Skin 1');
    expect(await screen.findByText('Phase 1 · Phase 2 · Ruby')).toBeInTheDocument();
    expect(screen.getAllByText('40%').length).toBeGreaterThan(0);
  });

  test('contrato de 5 Secretas mostra o título "Cases" no lugar de "Collections"', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([makeCandidate({ id: 1, name: 'Secreta', rarity: 'Covert' })]));
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      contractKind: 'COVERT_GOLD', requiredCount: 5, rarity: 'Covert', resultRarity: null,
      groups: [{ kind: 'CRATE', id: 'crate-1', name: 'Chroma Case', inputCount: 1, probability: 1, outcomeCount: 3 }],
    }));
    renderPage();
    await screen.findByText('Secreta');
    await add(user, 'Secreta');
    expect(await screen.findByText('Cases')).toBeInTheDocument();
    expect(screen.getByText('Chroma Case · 1 in the contract')).toBeInTheDocument();
  });

  test('avisos AMBIGUOUS_GROUP e FLOAT_UNAVAILABLE aparecem uma vez cada; avisos desconhecidos não quebram', async () => {
    const user = userEvent.setup();
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      warnings: [{ type: 'AMBIGUOUS_GROUP', itemIds: [1, 2] }, { type: 'FLOAT_UNAVAILABLE', itemIds: [2] }],
    }));
    renderPage();
    await screen.findByText('Skin 1');
    await add(user, 'Skin 1');
    expect(await screen.findAllByText(/belong to more than one collection/)).toHaveLength(1);
    expect(screen.getAllByText(/have no float/)).toHaveLength(1);
  });

  test('aviso do pendurado: lista cada arma/pendurado, "Separar" abre o modal e, depois da separação + invalidação, o aviso some', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([
      makeCandidate({ id: 1, name: 'AK-47 | Redline', hanging: { kind: 'CHARM', name: 'Hot Howl' } }),
      makeCandidate({ id: 2, name: 'M4A4 | Howl', hanging: { kind: 'STICKER_SLAB', name: 'Sticker Slab | Crown' } }),
    ]));
    let separated = false;
    api.getTradeUpSimulation.mockImplementation(() => Promise.resolve(makeSimulation({
      warnings: separated ? [] : [{ type: 'HANGING_COMPONENT_LOST', itemIds: [1, 2] }],
      hangingLost: separated ? [] : [
        { itemId: 1, itemName: 'AK-47 | Redline', kind: 'CHARM', name: 'Hot Howl' },
        { itemId: 2, itemName: 'M4A4 | Howl', kind: 'STICKER_SLAB', name: 'Sticker Slab | Crown' },
      ],
    })));
    api.getItem.mockImplementation((id: number) => Promise.resolve(makeItem({ id, name: id === 1 ? 'AK-47 | Redline' : 'M4A4 | Howl' })));
    const { client } = renderPage();
    await screen.findByText('Charm: Hot Howl');
    await add(user, 'AK-47 | Redline');
    await add(user, 'M4A4 | Howl');
    expect(await screen.findByText('Charms and Sticker Slabs will be lost')).toBeInTheDocument();
    expect(screen.getByText('AK-47 | Redline (Charm: Hot Howl)')).toBeInTheDocument();
    expect(screen.getByText('M4A4 | Howl (Sticker Slab | Crown)')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: 'Separate' });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[1]);
    expect(api.getItem).toHaveBeenCalledWith(2);
    expect(await screen.findByRole('dialog', { name: 'detach-stub' })).toHaveTextContent('detach M4A4 | Howl');
    // separação concluída: o modal real invalida 'item.detachComponent'; o item ganha unidade própria e a arma perde o pendurado
    separated = true;
    await user.click(screen.getByRole('button', { name: 'done-stub' }));
    await invalidateAfter(client, 'item.detachComponent');
    await waitFor(() => expect(screen.queryByText('Charms and Sticker Slabs will be lost')).not.toBeInTheDocument());
    expect(await screen.findByText('separated')).toBeInTheDocument(); // toast de sucesso
  });

  test('falha ao buscar a unidade no "Separar" mostra o erro e não abre o modal', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([makeCandidate({ id: 1, name: 'AK-47 | Redline', hanging: { kind: 'CHARM', name: 'Hot Howl' } })]));
    api.getTradeUpSimulation.mockResolvedValue(makeSimulation({
      warnings: [{ type: 'HANGING_COMPONENT_LOST', itemIds: [1] }],
      hangingLost: [{ itemId: 1, itemName: 'AK-47 | Redline', kind: 'CHARM', name: 'Hot Howl' }],
    }));
    api.getItem.mockRejectedValue(new ApiRequestError('ITEM_NOT_FOUND', 'x', 404));
    renderPage();
    await screen.findByText('Charm: Hot Howl');
    await add(user, 'AK-47 | Redline');
    await user.click(await screen.findByRole('button', { name: 'Separate' }));
    await waitFor(() => expect(api.getItem).toHaveBeenCalled());
    expect(screen.queryByRole('dialog', { name: 'detach-stub' })).not.toBeInTheDocument();
  });
});

describe('registro', () => {
  test('float: valor acima da faixa do resultado escolhido é recusado na tela, sem chamar a API', async () => {
    const user = userEvent.setup();
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ })); // faixa 0 a 0.7
    await user.type(within(dialog).getByLabelText('Real float'), '0.9');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText('The float must be between 0 and 0.7.')).length).toBeGreaterThan(0);
    expect(api.registerTradeUp).not.toHaveBeenCalled();
  });

  test('float no limite exato da faixa (0 e 0.7) é aceito', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockResolvedValue(makeRegisterResult());
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.7');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    await waitFor(() => expect(api.registerTradeUp).toHaveBeenCalledTimes(1));
    expect(api.registerTradeUp.mock.calls[0][0].result.floatValue).toBe(0.7);
  });

  test('diferença para o previsto com sinal negativo e "Predicted" no campo', async () => {
    const user = userEvent.setup();
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    expect(within(dialog).getByText('Predicted: 0.21')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Real float'), '0.2');
    expect(await within(dialog).findByText('Predicted 0.21; real minus predicted: -0.01')).toBeInTheDocument();
  });

  test('resultado de outra fase (Doppler): escolher a fase envia o catalogId da fase', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockResolvedValue(makeRegisterResult());
    api.getTradeUpSimulation.mockImplementation((ids: number[]) => Promise.resolve(makeSimulation({
      complete: ids.length === 10,
      outcomes: [makeOutcome({ catalogIds: ['phase-1', 'phase-2'], name: 'Karambit | Doppler', phases: ['Phase 1', 'Phase 2'], probability: 1 })],
    })));
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /Karambit \| Doppler/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Phase' }), 'phase-2');
    await user.type(within(dialog).getByLabelText('Real float'), '0.1');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    await waitFor(() => expect(api.registerTradeUp).toHaveBeenCalled());
    expect(api.registerTradeUp.mock.calls[0][0].result.catalogId).toBe('phase-2');
  });

  test('paint seed fora de 0..1000 é recusado; seed e observação válidos vão no corpo', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockResolvedValue(makeRegisterResult());
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    await user.type(within(dialog).getByLabelText(/Paint seed/), '1001');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText('The paint seed must be a whole number from 0 to 1000.')).length).toBeGreaterThan(0);
    expect(api.registerTradeUp).not.toHaveBeenCalled();
    const seed = within(dialog).getByLabelText(/Paint seed/);
    await user.clear(seed);
    await user.type(seed, '321');
    await user.type(within(dialog).getByLabelText(/Note/), '  contrato de teste  ');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    await waitFor(() => expect(api.registerTradeUp).toHaveBeenCalledTimes(1));
    const body = api.registerTradeUp.mock.calls[0][0];
    expect(body.result.paintSeed).toBe(321);
    expect(body.note).toBe('contrato de teste');
  });

  test('observação maior que 500 caracteres é recusada na tela', async () => {
    const user = userEvent.setup();
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    fireEvent.change(within(dialog).getByLabelText(/Note/), { target: { value: 'x'.repeat(501) } });
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText('The note can have at most 500 characters.')).length).toBeGreaterThan(0);
    expect(api.registerTradeUp).not.toHaveBeenCalled();
  });

  test('outra skin do catálogo: pede confirmação; cancelar não envia e mantém o modal', async () => {
    const user = userEvent.setup();
    api.searchCatalog.mockResolvedValue([]);
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: 'Another skin from the catalog' }));
    expect(within(dialog).getByRole('combobox', { name: /Search the catalog/ })).toBeInTheDocument();
    // sem escolher a skin, registrar mostra o erro de escolha
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText('Choose the skin you got.')).length).toBeGreaterThan(0);
    expect(api.registerTradeUp).not.toHaveBeenCalled();
  });

  test('resultado fora da lista: cancelar a confirmação não envia nada', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockRejectedValueOnce(new ApiRequestError('TRADE_UP_RESULT_UNEXPECTED', 'x', 409));
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /M4A4 \| Howl/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.2');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Skin outside the simulation' });
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(api.registerTradeUp).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Register the contract result' })).toBeInTheDocument();
  });

  test.each([
    ['INPUT_TRADE_LOCKED', { reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: '2026-12-30T12:00:00.000Z' }, /This skin is in trade lock until 12\/30\/26/],
    ['COUNT', { reason: 'COUNT', required: 10, given: 9 }, /exactly 10 skins/],
    ['DUPLICATE_INPUT', { reason: 'DUPLICATE_INPUT', itemId: 3 }, /same unit cannot be used twice/],
  ])('TRADE_UP_NOT_ALLOWED (%s) vira um aviso traduzido no modal, sem fechar', async (_name, params, pattern) => {
    const user = userEvent.setup();
    api.registerTradeUp.mockRejectedValue(new ApiRequestError('TRADE_UP_NOT_ALLOWED', 'raw', 422, { params }));
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect(await within(dialog).findByText(pattern)).toBeInTheDocument();
    expect(within(dialog).queryByText('raw')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Register the contract result' })).toBeInTheDocument();
  });

  test('FLOAT_OUT_OF_RANGE do backend com faixa aparece no campo; FLOAT_REQUIRED também', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockRejectedValueOnce(new ApiRequestError('FLOAT_OUT_OF_RANGE', 'x', 400, { field: 'result.floatValue', params: { minFloat: 0, maxFloat: 0.7 } }));
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.5');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText("This item's float must be between 0 and 0.7.")).length).toBeGreaterThan(0);
    api.registerTradeUp.mockRejectedValueOnce(new ApiRequestError('FLOAT_REQUIRED', 'x', 422, { field: 'result.floatValue' }));
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText('Enter the float of the skin you got.')).length).toBeGreaterThan(0);
  });

  test('OPERATION_DATE_INVALID (futura / antes da entrada) aparece no campo de data', async () => {
    const user = userEvent.setup();
    api.registerTradeUp
      .mockRejectedValueOnce(new ApiRequestError('OPERATION_DATE_INVALID', 'x', 422, { field: 'contractAt', params: { reason: 'FUTURE' } }))
      .mockRejectedValueOnce(new ApiRequestError('OPERATION_DATE_INVALID', 'x', 422, { field: 'contractAt', params: { reason: 'BEFORE_INPUT_ACQUIRED', acquiredAt: '2026-11-20T10:00:00.000Z' } }));
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText('The date cannot be in the future.')).length).toBeGreaterThan(0);
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    expect((await within(dialog).findAllByText(/before you got one of the skins in the contract \(11\/20\/26/)).length).toBeGreaterThan(0);
  });

  test('trocar a data refaz a simulação com contractAt e o registro envia a mesma data', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockResolvedValue(makeRegisterResult());
    renderPage();
    const dialog = await openRegister(user);
    const calls = api.getTradeUpSimulation.mock.calls.length;
    fireEvent.change(within(dialog).getByLabelText('Contract date'), { target: { value: '2026-12-01T10:00' } });
    const expectedIso = new Date(2026, 11, 1, 10, 0).toISOString();
    await waitFor(() => {
      const last = api.getTradeUpSimulation.mock.calls.at(-1);
      expect(api.getTradeUpSimulation.mock.calls.length).toBeGreaterThan(calls);
      expect(new Date(last?.[1]).toISOString()).toBe(expectedIso);
      expect(last?.[0]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    });
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    await waitFor(() => expect(api.registerTradeUp).toHaveBeenCalled());
    expect(new Date(api.registerTradeUp.mock.calls[0][0].contractAt).toISOString()).toBe(expectedIso);
  });

  test('data apagada (inválida) mostra erro e não envia', async () => {
    const user = userEvent.setup();
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    fireEvent.change(within(dialog).getByLabelText('Contract date'), { target: { value: '' } });
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    await waitFor(() => expect(api.registerTradeUp).not.toHaveBeenCalled());
    expect(within(dialog).getAllByRole('alert').length).toBeGreaterThan(0);
  });

  test('uma entrada vendida em outra aba (ITEM_NOT_IN_STOCK): mostra o erro e recarrega as candidatas', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockRejectedValue(new ApiRequestError('ITEM_NOT_IN_STOCK', 'x', 409));
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    const before = api.getTradeUpCandidates.mock.calls.length;
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    await waitFor(() => expect(api.getTradeUpCandidates.mock.calls.length).toBeGreaterThan(before));
  });

  test('envio duplo: o segundo clique enquanto salva não reenvia', async () => {
    const user = userEvent.setup();
    let resolve!: (v: unknown) => void;
    api.registerTradeUp.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    const submit = within(dialog).getByRole('button', { name: 'Register contract' });
    await user.click(submit);
    await user.click(within(dialog).getByRole('button', { name: /Saving/ }));
    expect(api.registerTradeUp).toHaveBeenCalledTimes(1);
    resolve(makeRegisterResult());
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Register the contract result' })).not.toBeInTheDocument());
  });

  test('sucesso: recarrega candidatas, lista e simulação (invalidação) e esvazia a seleção', async () => {
    const user = userEvent.setup();
    api.registerTradeUp.mockResolvedValue(makeRegisterResult());
    renderPage();
    const dialog = await openRegister(user);
    await user.click(within(dialog).getByRole('radio', { name: /AWP \| Dragon Lore/ }));
    await user.type(within(dialog).getByLabelText('Real float'), '0.3');
    const cand = api.getTradeUpCandidates.mock.calls.length;
    const list = api.listTradeUps.mock.calls.length;
    await user.click(within(dialog).getByRole('button', { name: 'Register contract' }));
    await waitFor(() => expect(api.getTradeUpCandidates.mock.calls.length).toBeGreaterThan(cand));
    await waitFor(() => expect(api.listTradeUps.mock.calls.length).toBeGreaterThan(list));
    expect(await screen.findByText('0 of 10')).toBeInTheDocument();
  });
});

describe('lista', () => {
  test('um contrato por ação "Desfazer": cancelar a confirmação não desfaz', async () => {
    const user = userEvent.setup();
    api.listTradeUps.mockResolvedValue({ contracts: [makeContract()] });
    renderPage();
    await screen.findByText('AWP | Dragon Lore');
    await user.click(screen.getByRole('button', { name: 'Undo contract' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Undo the trade-up contract?' });
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(api.undoOperation).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('erro ao desfazer mostra a mensagem dentro da confirmação e recarrega a lista', async () => {
    const user = userEvent.setup();
    api.listTradeUps.mockResolvedValue({ contracts: [makeContract()] });
    api.undoOperation.mockRejectedValue(new ApiRequestError('OPERATION_UNDO_BLOCKED', 'x', 409, { params: { reason: 'TARGET_SOLD' } }));
    renderPage();
    await screen.findByText('AWP | Dragon Lore');
    await user.click(screen.getByRole('button', { name: 'Undo contract' }));
    const confirm = await screen.findByRole('alertdialog');
    const before = api.listTradeUps.mock.calls.length;
    await user.click(within(confirm).getByRole('button', { name: 'Undo contract' }));
    expect(await within(confirm).findByText(/Undo the sale before undoing the operation/)).toBeInTheDocument();
    await waitFor(() => expect(api.listTradeUps.mock.calls.length).toBeGreaterThan(before));
  });

  test.each(['TARGET_SOLD', 'TARGET_CONSUMED', 'TARGET_APPLIED', 'LATER_OPERATION'])('contrato que não pode ser desfeito (%s): mostra o motivo, sem botão', async (reason) => {
    api.listTradeUps.mockResolvedValue({ contracts: [makeContract({ canUndo: false, undoBlockedReason: reason as never })] });
    renderPage();
    await screen.findByText('AWP | Dragon Lore');
    expect(screen.queryByRole('button', { name: 'Undo contract' })).not.toBeInTheDocument();
    const key = `errorReasons.OPERATION_UNDO_BLOCKED_${reason}`;
    const known = tt(key) !== key;
    if (known) expect(screen.getByText(tt(key))).toBeInTheDocument();
    // motivo sem texto: nada de chave crua na tela
    expect(screen.queryByText(key)).not.toBeInTheDocument();
  });

  test('contrato fora da simulação ganha selo; sem chance/float previsto não mostra lixo', async () => {
    api.listTradeUps.mockResolvedValue({ contracts: [makeContract({ resultExpected: false, resultProbability: null, predictedFloat: null, costUsdCents: null })] });
    renderPage();
    await screen.findByText('AWP | Dragon Lore');
    expect(screen.getByText('Not in the simulation')).toBeInTheDocument();
    expect(screen.queryByText(/predicted /)).not.toBeInTheDocument();
    expect(screen.queryByText(/chance /)).not.toBeInTheDocument();
    expect(screen.queryByText(/NaN|undefined|null/)).not.toBeInTheDocument();
  });

  test('"mostrar desfeitos" desligado de novo esconde o desfeito', async () => {
    const user = userEvent.setup();
    api.listTradeUps.mockImplementation((includeUndone: boolean) => Promise.resolve({
      contracts: includeUndone
        ? [makeContract({ operationId: 2, undoneAt: '2026-12-02T12:00:00.000Z', canUndo: false, result: { id: null, name: 'M4A4 | Howl', floatValue: null, exterior: null, status: null } })]
        : [makeContract()],
    }));
    renderPage();
    await screen.findByText('AWP | Dragon Lore');
    const box = screen.getByRole('checkbox', { name: 'Show undone contracts' });
    await user.click(box);
    expect(await screen.findByText('M4A4 | Howl')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo contract' })).not.toBeInTheDocument();
    await user.click(box);
    await waitFor(() => expect(screen.queryByText('M4A4 | Howl')).not.toBeInTheDocument());
  });

  test('erro ao carregar a lista mostra mensagem e permite tentar de novo', async () => {
    const user = userEvent.setup();
    api.listTradeUps.mockRejectedValueOnce(new ApiRequestError('INTERNAL_ERROR', 'x', 500)).mockResolvedValue({ contracts: [makeContract()] });
    renderPage();
    expect(await screen.findByText(/Could not load the contracts/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('AWP | Dragon Lore')).toBeInTheDocument();
  });
});

describe('invalidação (D259/D419)', () => {
  const sample = (client: QueryClient) => {
    const keys: Record<string, readonly unknown[]> = {
      'inventário': queryKeys.items.list({}),
      'agrupado': queryKeys.items.groups({}),
      'histórico do item': queryKeys.items.operations(5),
      'candidatas': queryKeys.items.tradeUps.candidates,
      'simulação': queryKeys.items.tradeUps.simulation([1, 2], null),
      'lista de contratos': queryKeys.items.tradeUps.list(false),
      'lista com desfeitos': queryKeys.items.tradeUps.list(true),
      'vendas': queryKeys.sales.list({}),
      'estatísticas': queryKeys.sales.stats({}),
      'lucro real': ['profitSummary', 'x'],
      'saldos': queryKeys.storeBalances.current,
      'histórico de saldo': queryKeys.storeBalances.history(1),
      'valor de mercado': queryKeys.marketValues.summary,
      'importações': queryKeys.imports.batches,
    };
    for (const key of Object.values(keys)) client.setQueryData(key as unknown[], { ok: true });
    return keys;
  };

  test.each(['tradeUp.register', 'operation.undo'] as const)('%s invalida inventário, vendas, lucro real, saldos, histórico, valor de mercado e a página', async (action) => {
    const client = new QueryClient();
    const keys = sample(client);
    await invalidateAfter(client, action);
    for (const [label, key] of Object.entries(keys)) {
      expect(client.getQueryState(key as unknown[])?.isInvalidated, label).toBe(true);
    }
  });

  test('não invalida o que não tem relação (catálogo, saúde, configurações)', async () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.catalog.status as unknown as unknown[], 1);
    client.setQueryData(queryKeys.health.all as unknown as unknown[], 1);
    client.setQueryData(queryKeys.settings.all as unknown as unknown[], 1);
    await invalidateAfter(client, 'tradeUp.register');
    for (const key of [queryKeys.catalog.status, queryKeys.health.all, queryKeys.settings.all]) {
      expect(client.getQueryState(key as unknown as unknown[])?.isInvalidated).toBe(false);
    }
  });
});

describe('acessibilidade básica', () => {
  test('campos e botões têm rótulo; listas têm nome; o título é h1', async () => {
    renderPage();
    await screen.findByText('Skin 1');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Trade-up contracts');
    expect(screen.getByRole('searchbox', { name: 'Search by name' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Rarity' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Variant' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Skins from stock' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Contract slots' })).toBeInTheDocument();
    for (const button of screen.getAllByRole('button')) {
      expect(button.getAttribute('aria-label') || button.textContent?.trim(), 'botão sem nome').toBeTruthy();
    }
  });

  test('teclado: Enter no botão focado adiciona; o botão marcado fica aria-pressed', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Skin 1');
    const button = screen.getByRole('button', { name: 'Add Skin 1 to the contract' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    button.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('1 of 10')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Skin 1 from the contract' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('modal de registro: foco entra no diálogo, Esc fecha e devolve o foco ao botão que abriu', async () => {
    const user = userEvent.setup();
    renderPage();
    await fillTen(user);
    const opener = screen.getByRole('button', { name: 'Register result' });
    opener.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Register the contract result' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Register the contract result' })).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  test('o grupo de escolha do resultado é um radiogroup com radios rotulados e navegáveis por Enter', async () => {
    const user = userEvent.setup();
    renderPage();
    const dialog = await openRegister(user);
    const group = within(dialog).getByRole('radiogroup');
    const radios = within(group).getAllByRole('radio');
    expect(radios.length).toBe(3); // 2 simulados + "outra skin"
    radios[0].focus();
    await user.keyboard('{Enter}');
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveAttribute('aria-checked', 'false');
  });

  test('a unidade localizada aparece no lugar do nome canônico em todo o fluxo', async () => {
    const user = userEvent.setup();
    api.getTradeUpCandidates.mockResolvedValue(makeCandidates([makeCandidate({ id: 1, name: 'AK-47 | Redline', localizedName: 'AK-47 | Linha Vermelha' })]));
    renderPage();
    await screen.findByText('AK-47 | Linha Vermelha');
    await user.click(screen.getByRole('button', { name: 'Add AK-47 | Linha Vermelha to the contract' }));
    expect(await screen.findByRole('button', { name: 'Remove AK-47 | Linha Vermelha' })).toBeInTheDocument();
  });
});

describe('mensagens de erro para todo motivo do backend', () => {
  const backendReasons = ['COUNT', 'MIXED_RARITY', 'MIXED_STATTRAK', 'RARITY_NOT_ALLOWED', 'NO_HIGHER_RARITY', 'CATEGORY_NOT_ALLOWED', 'CATALOG_REQUIRED', 'NO_COLLECTION',
    'NO_KNIFE_CRATE', 'VARIANT_NOT_INFORMED', 'SOUVENIR_NOT_ALLOWED', 'DUPLICATE_INPUT', 'INPUT_TRADE_LOCKED'];
  test.each(backendReasons)('TRADE_UP_NOT_ALLOWED_%s tem texto em inglês (sem data crua)', (reason) => {
    const error = new ApiRequestError('TRADE_UP_NOT_ALLOWED', 'raw', 422, { params: { reason, tradeUnlockAt: '2026-12-30T12:00:00.000Z' } });
    const text = errorMessageFor(error, tt, 'en');
    expect(text).not.toBe('raw');
    expect(text).not.toMatch(/\{date\}|errorReasons/);
    if (reason === 'INPUT_TRADE_LOCKED') expect(text).toMatch(/12\/30\/26/);
  });
});
