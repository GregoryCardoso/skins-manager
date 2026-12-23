import { describe, expect, test } from 'vitest';
import { makeCandidate } from '@/lib/tradeUpFixtures';
import type { CatalogItem, CraftEvaluation } from '@/types/api';
import {
  EMPTY_CRAFT, addCatalog, buildDraft, contractItemIds, craftCapacity, findOutcomePrice, pruneStores, removeEntry, setOutcomePrice, toggleStock,
  updateEntry, type CraftState,
} from './craft';

const skin: CatalogItem = {
  id: 'skin-a', source: 'SKINS', category: 'SKIN', name: 'AK-47 | Redline', localizedName: null, imageUrl: null, minFloat: 0.1, maxFloat: 0.7,
  hasStattrak: true, hasSouvenir: false, phase: null, rarity: 'Classified',
};
const catalog = (state: CraftState, quantity: number, rarity = 'Classified') =>
  addCatalog(state, { skin: { ...skin, rarity }, floatValue: 0.2, variant: 'NORMAL', price: null }, quantity);
const outcome = { catalogIds: ['o1', 'o2'], predictedExterior: 'FT' as const };

describe('vagas e entradas', () => {
  test('repetir ×N respeita as vagas (10; 5 se tudo for Covert)', () => {
    expect(catalog(EMPTY_CRAFT, 15).entries).toHaveLength(10);
    const covert = catalog(EMPTY_CRAFT, 15, 'Covert');
    expect(covert.entries).toHaveLength(5);
    expect(craftCapacity(covert.entries)).toBe(5);
    expect(new Set(catalog(EMPTY_CRAFT, 10).entries.map((e) => e.uid)).size).toBe(10);
  });

  test('unidade do estoque entra, sai e não passa das vagas', () => {
    const unit = makeCandidate({ id: 7 });
    const one = toggleStock(EMPTY_CRAFT, unit);
    expect(one.entries).toHaveLength(1);
    expect(toggleStock(one, unit).entries).toHaveLength(0);
    const full = catalog(EMPTY_CRAFT, 10);
    expect(toggleStock(full, unit)).toBe(full);
  });

  test('o corpo enviado leva só o que o contrato pede; sem preço digitado não vai `price`', () => {
    let state = toggleStock(EMPTY_CRAFT, makeCandidate({ id: 7 }));
    state = catalog(state, 1);
    expect(buildDraft(state)).toEqual({
      inputs: [{ source: 'STOCK', itemId: 7 }, { source: 'CATALOG', catalogId: 'skin-a', floatValue: 0.2, variant: 'NORMAL' }],
    });
    state = updateEntry(state, state.entries[0].uid, { price: { cents: 500, currency: 'USD' } });
    expect(buildDraft({ ...state, saleStoreId: 3 })).toMatchObject({ saleStoreId: 3, inputs: [{ price: { cents: 500, currency: 'USD' } }, {}] });
    expect(removeEntry(state, state.entries[0].uid).entries).toHaveLength(1);
  });
});

describe('preço e loja por resultado', () => {
  test('vale só para o exterior e o StatTrak em que foi informado, e volta a valer', () => {
    const state = setOutcomePrice(EMPTY_CRAFT, outcome, false, { price: { cents: 900, currency: 'USD' } });
    expect(findOutcomePrice(state.outcomePrices, outcome, false)?.price?.cents).toBe(900);
    expect(findOutcomePrice(state.outcomePrices, { ...outcome, predictedExterior: 'MW' }, false)).toBeNull();
    expect(findOutcomePrice(state.outcomePrices, outcome, true)).toBeNull();
    const other = setOutcomePrice(state, { ...outcome, predictedExterior: 'MW' }, false, { price: { cents: 100, currency: 'USD' } });
    expect(other.outcomePrices).toHaveLength(2);
  });

  test('voltar ao sugerido mantém a loja; sem preço e sem loja a entrada sai', () => {
    let state = setOutcomePrice(EMPTY_CRAFT, outcome, false, { price: { cents: 900, currency: 'USD' } });
    state = setOutcomePrice(state, outcome, false, { storeId: 2 });
    state = setOutcomePrice(state, outcome, false, { price: null });
    expect(state.outcomePrices).toEqual([{ catalogId: 'o1', exterior: 'FT', stattrak: false, storeId: 2 }]);
    expect(setOutcomePrice(state, outcome, false, { storeId: null }).outcomePrices).toEqual([]);
  });

  test('loja excluída sai do craft; o preço digitado fica', () => {
    let state = catalog(EMPTY_CRAFT, 1);
    state = updateEntry(state, state.entries[0].uid, { price: { cents: 5, currency: 'BRL', storeId: 9 } });
    state = setOutcomePrice({ ...state, saleStoreId: 9 }, outcome, false, { storeId: 9 });
    const pruned = pruneStores(state, new Set([1]));
    expect(pruned.saleStoreId).toBeNull();
    expect(pruned.entries[0].price).toEqual({ cents: 5, currency: 'BRL', storeId: null });
    expect(pruned.outcomePrices).toEqual([]);
    expect(pruneStores(pruned, new Set([1]))).toBe(pruned);
  });
});

describe('usar no contrato', () => {
  const evaluation = (status: CraftEvaluation['status'], possibleFrom: string | null = null) => ({ status, possibleFrom }) as CraftEvaluation;
  const stock = toggleStock(EMPTY_CRAFT, makeCandidate({ id: 7 })).entries;

  test('só com unidades do estoque, contrato completo e nada em trade lock', () => {
    expect(contractItemIds(stock, evaluation('COMPLETE'))).toEqual([7]);
    expect(contractItemIds(stock, evaluation('INCOMPLETE'))).toEqual([7]);
    expect(contractItemIds(stock, evaluation('PARTIAL'))).toBeNull();
    expect(contractItemIds(stock, evaluation('BLOCKED'))).toBeNull();
    expect(contractItemIds(stock, evaluation('COMPLETE', '2026-12-30T00:00:00.000Z'))).toBeNull();
    expect(contractItemIds(catalog(EMPTY_CRAFT, 1).entries, evaluation('COMPLETE'))).toBeNull();
  });
});
