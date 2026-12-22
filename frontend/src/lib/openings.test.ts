import { describe, expect, test } from 'vitest';
import {
  choiceToCatalog, contentCatalogIds, contentChoices, countByKind, EMPTY_CONTAINER_FILTERS, filterContainers, formatOddsPercent, groupContainers,
  hasActiveContainerFilters, isOutsideContents, oddsForGroup, oddsWithoutItems,
} from './openings';
import { CASE_ODDS, makeContainer, makeContentItem, makeContents, makeGroup } from './openingsFixtures';

const case1 = makeContainer({ itemId: 1, name: 'Kilowatt Case', catalogId: 'crate-kilowatt', acquiredAt: '2026-11-12T12:00:00.000Z' });
const case2 = makeContainer({ itemId: 2, name: 'Kilowatt Case', catalogId: 'crate-kilowatt', acquiredAt: '2026-11-10T12:00:00.000Z', tradeLocked: true, tradeUnlockAt: '2026-12-01T12:00:00.000Z' });
const capsule = makeContainer({ itemId: 3, name: 'Katowice Capsule', localizedName: 'Cápsula Katowice', catalogId: 'caps-1', kind: 'CAPSULE', requiredKeyName: null, compatibleKeyCount: 0, hasContents: false });
const terminal = makeContainer({ itemId: 4, name: 'Sealed Genesis Terminal', catalogId: 'crate-5176', kind: 'TERMINAL', requiredKeyName: null, compatibleKeyCount: 0, offSale: true });
const pkg = makeContainer({ itemId: 5, name: 'Dust Souvenir Package', catalogId: 'crate-pkg', kind: 'PACKAGE', requiredKeyName: null, compatibleKeyCount: 0 });
const all = [case1, case2, capsule, terminal, pkg];

describe('filtros e agrupamento dos recipientes (16.4)', () => {
  test('filtra por tipo e pela busca (nome canônico e no idioma, sem acento)', () => {
    expect(filterContainers(all, { type: 'CASE', search: '' }).map((c) => c.itemId)).toEqual([1, 2]);
    expect(filterContainers(all, { type: 'ALL', search: 'capsula' }).map((c) => c.itemId)).toEqual([3]);
    expect(filterContainers(all, { type: 'ALL', search: 'KATOWICE' }).map((c) => c.itemId)).toEqual([3]);
    expect(filterContainers(all, { type: 'TERMINAL', search: 'kilowatt' })).toEqual([]);
    expect(filterContainers(all, EMPTY_CONTAINER_FILTERS)).toHaveLength(5);
  });

  test('hasActiveContainerFilters', () => {
    expect(hasActiveContainerFilters(EMPTY_CONTAINER_FILTERS)).toBe(false);
    expect(hasActiveContainerFilters({ type: 'CASE', search: '' })).toBe(true);
    expect(hasActiveContainerFilters({ type: 'ALL', search: '  x ' })).toBe(true);
    expect(hasActiveContainerFilters({ type: 'ALL', search: '   ' })).toBe(false);
  });

  test('agrupa pelo nome (catálogo): a unidade mais antiga primeiro, contagens de trade lock e holding, grupos por tipo e nome', () => {
    const groups = groupContainers(all);
    expect(groups.map((g) => g.name)).toEqual(['Kilowatt Case', 'Katowice Capsule', 'Dust Souvenir Package', 'Sealed Genesis Terminal']);
    const kilowatt = groups[0];
    expect(kilowatt.units.map((u) => u.itemId)).toEqual([2, 1]);
    expect(kilowatt).toMatchObject({ tradeLockedCount: 1, offSaleCount: 0, kind: 'CASE', requiredKeyName: 'Kilowatt Case Key' });
    expect(groups[3]).toMatchObject({ offSaleCount: 1 });
  });

  test('contagem por tipo', () => {
    expect(countByKind(all)).toEqual({ ALL: 5, CASE: 2, CAPSULE: 1, PACKAGE: 1, TERMINAL: 1 });
    expect(countByKind([])).toEqual({ ALL: 0, CASE: 0, CAPSULE: 0, PACKAGE: 0, TERMINAL: 0 });
  });
});

describe('o que pode sair e a chance oficial (16.4)', () => {
  const contents = makeContents();

  test('chance por grupo: raridade ou item raro especial; sem tabela, nulo', () => {
    expect(oddsForGroup(CASE_ODDS, { rarity: 'Classified', rareSpecial: false })?.percent).toBe(3.2);
    expect(oddsForGroup(CASE_ODDS, { rarity: null, rareSpecial: true })?.percent).toBe(0.26);
    expect(oddsForGroup(CASE_ODDS, { rarity: 'Industrial Grade', rareSpecial: false })).toBeNull();
    expect(oddsForGroup(null, { rarity: 'Classified', rareSpecial: false })).toBeNull();
  });

  test('linhas da tabela oficial sem nenhum item no catálogo aparecem mesmo assim', () => {
    expect(oddsWithoutItems(contents).map((row) => row.rarity)).toEqual(['Mil-Spec Grade', 'Restricted']);
    expect(oddsWithoutItems({ groups: [], officialOdds: CASE_ODDS })).toHaveLength(5);
    expect(oddsWithoutItems({ groups: contents.groups, officialOdds: null })).toEqual([]);
  });

  test('formatOddsPercent: até 2 casas, no formato do idioma', () => {
    expect(formatOddsPercent(79.92, 'en')).toBe('79.92%');
    expect(formatOddsPercent(3.2, 'en')).toBe('3.2%');
    expect(formatOddsPercent(0.26, 'pt-BR')).toBe('0,26%');
    expect(formatOddsPercent(15.98, 'de')).toMatch(/^15,98\s?%$/);
  });

  test('item fora da lista: só avisa quando a lista existe e o item escolhido não está nela', () => {
    expect(isOutsideContents(contents, 'skin-ak')).toBe(false);
    expect(isOutsideContents(contents, 'skin-outro')).toBe(true);
    expect(isOutsideContents(contents, null)).toBe(false);
    expect(isOutsideContents(null, 'skin-outro')).toBe(false);
    expect(isOutsideContents(makeContents({ available: false, groups: [] }), 'skin-outro')).toBe(false);
    expect(contentCatalogIds(contents)).toEqual(new Set(['knife-1', 'skin-cv', 'skin-ak']));
  });

  test('escolhas do atalho: uma por fase (Doppler) e uma por item; vira item do catálogo para o formulário', () => {
    const doppler = makeContentItem({ catalogIds: ['dop-1', 'dop-2'], name: '★ Karambit | Doppler', category: 'FACA', phases: ['Phase 1', 'Phase 2'], hasStattrak: true });
    const choices = contentChoices({ groups: [makeGroup({ rarity: null, rareSpecial: true, items: [doppler] }), makeGroup()] });
    expect(choices.map((c) => [c.catalogId, c.phase])).toEqual([['dop-1', 'Phase 1'], ['dop-2', 'Phase 2'], ['skin-ak', null]]);
    expect(choiceToCatalog(choices[1])).toMatchObject({ id: 'dop-2', name: '★ Karambit | Doppler', category: 'FACA', phase: 'Phase 2', hasStattrak: true });
    expect(contentChoices(null)).toEqual([]);
  });
});
