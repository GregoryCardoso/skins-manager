import { describe, expect, test } from 'vitest';
import {
  buildRegisterBody, EMPTY_PICKER_FILTERS, filterCandidates, findOutcomeByCatalogId, floatDifference, formatChance, hasActivePickerFilters,
  outcomeChoices, pruneSelection, rarityOptions, raritySlug, resultCategories, slotCapacity, splitSimulationErrors, toggleSelection,
  type RegisterInput,
} from './tradeUp';
import { makeCandidate, makeOutcome } from './tradeUpFixtures';

describe('vagas e seleção (D419)', () => {
  test('10 vagas, ou 5 quando todas as escolhidas são Covert', () => {
    expect(slotCapacity([])).toBe(10);
    expect(slotCapacity([makeCandidate()])).toBe(10);
    expect(slotCapacity([makeCandidate({ rarity: 'Covert' }), makeCandidate({ id: 2, rarity: 'Covert' })])).toBe(5);
    expect(slotCapacity([makeCandidate({ rarity: 'Covert' }), makeCandidate({ id: 2 })])).toBe(10);
  });

  test('marca, desmarca e respeita o limite de vagas', () => {
    expect(toggleSelection([], 1, 10)).toEqual([1]);
    expect(toggleSelection([1, 2], 2, 10)).toEqual([1]);
    expect(toggleSelection([1, 2], 3, 2)).toEqual([1, 2]);
    expect(toggleSelection([1, 2], 1, 2)).toEqual([2]);
  });

  test('a seleção perde a unidade que saiu do estoque', () => {
    expect(pruneSelection([1, 2, 3], [{ id: 1 }, { id: 3 }])).toEqual([1, 3]);
  });
});

describe('filtros do seletor', () => {
  const units = [
    makeCandidate({ id: 1, name: 'AK-47 | Redline', eligible: false, reason: 'NO_COLLECTION' }),
    makeCandidate({ id: 2, name: 'AWP | Asiimov', localizedName: 'AWP | Ásiimov', rarity: 'Covert' }),
    makeCandidate({ id: 3, name: 'M4A4 | Howl', variant: 'STATTRAK', rarity: 'Restricted', floatValue: 0.1 }),
    makeCandidate({ id: 4, name: 'M4A4 | Howl', variant: 'NORMAL', rarity: 'Restricted', floatValue: null }),
  ];

  test('elegíveis primeiro, depois nome e float (sem float por último)', () => {
    expect(filterCandidates(units, EMPTY_PICKER_FILTERS).map((u) => u.id)).toEqual([2, 3, 4, 1]);
  });

  test('busca ignora acento e caixa e vale para o nome localizado', () => {
    expect(filterCandidates(units, { ...EMPTY_PICKER_FILTERS, search: 'asiimov' }).map((u) => u.id)).toEqual([2]);
    expect(filterCandidates(units, { ...EMPTY_PICKER_FILTERS, search: 'ÁSIIMOV' }).map((u) => u.id)).toEqual([2]);
  });

  test('raridade, variante e só elegíveis', () => {
    expect(filterCandidates(units, { ...EMPTY_PICKER_FILTERS, rarity: 'Restricted' }).map((u) => u.id)).toEqual([3, 4]);
    expect(filterCandidates(units, { ...EMPTY_PICKER_FILTERS, variant: 'STATTRAK' }).map((u) => u.id)).toEqual([3]);
    expect(filterCandidates(units, { ...EMPTY_PICKER_FILTERS, eligibleOnly: true }).map((u) => u.id)).toEqual([2, 3, 4]);
    expect(hasActivePickerFilters(EMPTY_PICKER_FILTERS)).toBe(false);
    expect(hasActivePickerFilters({ ...EMPTY_PICKER_FILTERS, rarity: 'Covert' })).toBe(true);
  });

  test('raridades presentes, na ordem da escada', () => {
    expect(rarityOptions(units)).toEqual(['Restricted', 'Classified', 'Covert']);
    expect(rarityOptions([{ rarity: 'Zzz' }, { rarity: 'Covert' }, { rarity: null }])).toEqual(['Covert', 'Zzz']);
  });

  test('nome da raridade do catálogo para a chave', () => {
    expect(raritySlug('Mil-Spec Grade')).toBe('milSpec');
    expect(raritySlug('Contraband')).toBe('contraband');
    expect(raritySlug('Outra')).toBeNull();
    expect(raritySlug(null)).toBeNull();
  });
});

describe('exibição', () => {
  test('chance em %, até 2 casas', () => {
    expect(formatChance(0.3, 'en')).toBe('30%');
    expect(formatChance(1 / 30, 'en')).toBe('3.33%');
    expect(formatChance(0.7, 'pt-BR')).toBe('70%');
  });

  test('diferença real − previsto com sinal, sem ruído de ponto flutuante', () => {
    expect(floatDifference(0.25, 0.21, 'en')).toBe('+0.04');
    expect(floatDifference(0.2, 0.21, 'pt-BR')).toBe('-0,01');
    expect(floatDifference(0.21, 0.21, 'en')).toBe('0');
    expect(floatDifference(null, 0.21, 'en')).toBeNull();
    expect(floatDifference(0.2, null, 'en')).toBeNull();
  });

  test('fases viram uma opção por catalogId; sem fases, sem rótulo', () => {
    expect(outcomeChoices({ catalogIds: ['a', 'b'], phases: ['Phase 1', 'Phase 2'] })).toEqual([
      { catalogId: 'a', label: 'Phase 1' }, { catalogId: 'b', label: 'Phase 2' },
    ]);
    expect(outcomeChoices({ catalogIds: ['a', 'b'], phases: [] })).toEqual([{ catalogId: 'a', label: null }, { catalogId: 'b', label: null }]);
  });

  test('acha o resultado simulado pelo catalogId de qualquer fase', () => {
    const outcomes = [makeOutcome({ catalogIds: ['a', 'b'] }), makeOutcome({ catalogIds: ['c'] })];
    expect(findOutcomeByCatalogId(outcomes, 'b')).toBe(outcomes[0]);
    expect(findOutcomeByCatalogId(outcomes, 'x')).toBeNull();
    expect(findOutcomeByCatalogId(outcomes, null)).toBeNull();
  });

  test('erros da simulação por entrada e gerais', () => {
    const split = splitSimulationErrors([{ reason: 'COUNT' }, { reason: 'NO_COLLECTION', itemId: 3 }]);
    expect(split.general).toEqual([{ reason: 'COUNT' }]);
    expect(split.perItem).toEqual([{ reason: 'NO_COLLECTION', itemId: 3 }]);
  });

  test('categorias do resultado: skin no comum, faca e luva no de Secretos', () => {
    expect(resultCategories('STANDARD')).toEqual(['SKIN']);
    expect(resultCategories('COVERT_GOLD')).toEqual(['FACA', 'LUVA']);
    expect(resultCategories(null)).toEqual(['SKIN']);
    expect(resultCategories('COVERT_GOLD', true)).toEqual(['FACA']);
    expect(resultCategories('STANDARD', true)).toEqual(['SKIN']);
  });
});

describe('corpo do registro', () => {
  const base: RegisterInput = {
    inputItemIds: [1, 2], catalogId: 'skin-awp-dragon-lore', floatText: '0,25', floatValue: 0.25, paintSeedValue: null, paintSeedText: '',
    inspectLink: '', note: '', contractAtText: '2026-12-01T10:00', confirmUnexpected: false, range: { min: 0, max: 0.7 },
  };

  test('corpo mínimo: entradas, data e resultado com float', () => {
    const built = buildRegisterBody(base);
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.body.inputItemIds).toEqual([1, 2]);
      expect(built.body.result).toEqual({ catalogId: 'skin-awp-dragon-lore', floatValue: 0.25 });
      expect(built.body.contractAt).toMatch(/^2026-12-01T/);
      expect(built.body.confirmUnexpectedResult).toBeUndefined();
      expect(built.body.note).toBeUndefined();
    }
  });

  test('opcionais: seed, inspect, nota e confirmação do resultado inesperado', () => {
    const built = buildRegisterBody({ ...base, paintSeedText: '12', paintSeedValue: 12, inspectLink: ' steam://x ', note: ' ok ', confirmUnexpected: true });
    expect(built.ok && built.body.result).toEqual({ catalogId: 'skin-awp-dragon-lore', floatValue: 0.25, paintSeed: 12, inspectLink: 'steam://x' });
    expect(built.ok && built.body.note).toBe('ok');
    expect(built.ok && built.body.confirmUnexpectedResult).toBe(true);
  });

  test('erros de formato: sem skin, sem float, float fora da faixa, seed, nota longa e data inválida', () => {
    expect(buildRegisterBody({ ...base, catalogId: null })).toEqual({ ok: false, errors: { catalogId: 'tradeUps.register.chooseResult' } });
    expect(buildRegisterBody({ ...base, floatValue: null, floatText: '' })).toEqual({ ok: false, errors: { floatValue: 'tradeUps.register.floatRequired' } });
    expect(buildRegisterBody({ ...base, floatValue: 0.9, floatText: '0,9' })).toEqual({ ok: false, errors: { floatValue: 'tradeUps.register.floatRange' } });
    expect(buildRegisterBody({ ...base, paintSeedText: '2000', paintSeedValue: 2000 })).toEqual({ ok: false, errors: { paintSeed: 'tradeUps.register.seedRange' } });
    expect(buildRegisterBody({ ...base, paintSeedText: 'x', paintSeedValue: null })).toEqual({ ok: false, errors: { paintSeed: 'tradeUps.register.seedRange' } });
    expect(buildRegisterBody({ ...base, note: 'x'.repeat(501) })).toEqual({ ok: false, errors: { note: 'tradeUps.register.noteTooLong' } });
    expect(buildRegisterBody({ ...base, contractAtText: '' })).toEqual({ ok: false, errors: { contractAt: 'errors.INVALID_DATE' } });
  });

  test('float nos limites da faixa é aceito; sem faixa conhecida vale 0 a 1', () => {
    expect(buildRegisterBody({ ...base, floatValue: 0, floatText: '0' }).ok).toBe(true);
    expect(buildRegisterBody({ ...base, floatValue: 0.7, floatText: '0,7' }).ok).toBe(true);
    expect(buildRegisterBody({ ...base, floatValue: 1, floatText: '1', range: null }).ok).toBe(true);
    expect(buildRegisterBody({ ...base, floatValue: 1.1, floatText: '1,1', range: null }).ok).toBe(false);
  });
});
