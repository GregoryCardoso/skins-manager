import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, test } from 'vitest';
import en from '@/i18n/en.json';
import { LANGUAGES } from '@/i18n/languages';
import {
  choiceToCatalog, contentChoices, countByKind, filterContainers, formatOddsPercent, groupContainers, isOutsideContents, oddsForGroup, oddsWithoutItems,
} from './openings';
import { CASE_ODDS, makeContainer, makeContentItem, makeContents, makeGroup } from './openingsFixtures';
import { invalidateAfter, type InvalidationAction } from './queryInvalidation';
import { queryKeys } from './queryKeys';

// QA da 16.4: bordas das funções puras, da invalidação e dos textos.
describe('filtros e agrupamento (bordas)', () => {
  test('busca ignora acentos e maiúsculas e procura também no nome traduzido', () => {
    const list = [
      makeContainer({ itemId: 1, name: 'Chroma Case', localizedName: 'Caixa Cromática', catalogId: 'a' }),
      makeContainer({ itemId: 2, name: 'Gamma Case', localizedName: null, catalogId: 'b' }),
    ];
    expect(filterContainers(list, { type: 'ALL', search: 'CROMATICA' }).map((c) => c.itemId)).toEqual([1]);
    expect(filterContainers(list, { type: 'ALL', search: '  gamma  ' }).map((c) => c.itemId)).toEqual([2]);
    expect(filterContainers(list, { type: 'CASE', search: '' })).toHaveLength(2);
    expect(filterContainers(list, { type: 'TERMINAL', search: '' })).toHaveLength(0);
    expect(filterContainers([], { type: 'ALL', search: 'x' })).toEqual([]);
  });

  test('busca com caracteres de regex não quebra', () => {
    const list = [makeContainer({ name: 'Case (1)' })];
    expect(filterContainers(list, { type: 'ALL', search: '(1' })).toHaveLength(1);
    expect(filterContainers(list, { type: 'ALL', search: '.*' })).toHaveLength(0);
  });

  test('agrupa por catalogId (não pelo nome), conta trade lock e holding e ordena tipo > nome', () => {
    const list = [
      makeContainer({ itemId: 1, name: 'Z Case', catalogId: 'z', tradeLocked: true }),
      makeContainer({ itemId: 2, name: 'Z Case', catalogId: 'z', offSale: true }),
      makeContainer({ itemId: 3, name: 'A Terminal', catalogId: 't', kind: 'TERMINAL' }),
      makeContainer({ itemId: 4, name: 'A Case', catalogId: 'a' }),
      makeContainer({ itemId: 5, name: 'Mid Capsule', catalogId: 'c', kind: 'CAPSULE' }),
    ];
    const groups = groupContainers(list);
    expect(groups.map((g) => g.catalogId)).toEqual(['a', 'z', 'c', 't']);
    const z = groups.find((g) => g.catalogId === 'z');
    expect(z).toMatchObject({ tradeLockedCount: 1, offSaleCount: 1 });
    expect(z?.units).toHaveLength(2);
    expect(countByKind(list)).toEqual({ ALL: 5, CASE: 3, CAPSULE: 1, PACKAGE: 0, TERMINAL: 1 });
  });

  test('unidades do mesmo grupo: a mais antiga primeiro; empate de data pelo id', () => {
    const list = [
      makeContainer({ itemId: 9, acquiredAt: '2026-11-01T00:00:00.000Z' }),
      makeContainer({ itemId: 8, acquiredAt: '2026-11-01T00:00:00.000Z' }),
      makeContainer({ itemId: 7, acquiredAt: '2026-11-05T00:00:00.000Z' }),
    ];
    expect(groupContainers(list)[0].units.map((u) => u.itemId)).toEqual([8, 9, 7]);
  });
});

describe('conteúdo e chances (bordas)', () => {
  test('oddsForGroup: grupo ★ casa com a linha rareSpecial; raridade sem linha na tabela e tabela nula dão nulo', () => {
    expect(oddsForGroup(CASE_ODDS, { rarity: null, rareSpecial: true })?.percent).toBe(0.26);
    expect(oddsForGroup(CASE_ODDS, { rarity: 'Covert', rareSpecial: false })?.percent).toBe(0.64);
    expect(oddsForGroup(CASE_ODDS, { rarity: 'Consumer Grade', rareSpecial: false })).toBeNull();
    expect(oddsForGroup(null, { rarity: 'Covert', rareSpecial: false })).toBeNull();
  });

  test('oddsWithoutItems: caixa sem Mil-Spec e sem ★ no catálogo mostra as duas linhas; sem tabela, nenhuma', () => {
    const contents = makeContents({ groups: [makeGroup({ rarity: 'Covert' }), makeGroup({ rarity: 'Classified' }), makeGroup({ rarity: 'Restricted' })] });
    expect(oddsWithoutItems(contents).map((o) => o.rarity)).toEqual(['Mil-Spec Grade', null]);
    expect(oddsWithoutItems(makeContents({ officialOdds: null }))).toEqual([]);
  });

  test('formatOddsPercent: vírgula no pt-BR, ponto no en, 0,26 sem arredondar para 0,3', () => {
    expect(formatOddsPercent(79.92, 'en')).toBe('79.92%');
    expect(formatOddsPercent(0.26, 'en')).toBe('0.26%');
    expect(formatOddsPercent(79.92, 'pt-BR')).toMatch(/^79,92\s?%$/);
    expect(formatOddsPercent(100, 'en')).toBe('100%');
  });

  test('isOutsideContents: indisponível, sem lista ou sem item escolhido nunca avisa', () => {
    const contents = makeContents();
    expect(isOutsideContents(contents, 'skin-ak')).toBe(false);
    expect(isOutsideContents(contents, 'skin-outro')).toBe(true);
    expect(isOutsideContents(contents, null)).toBe(false);
    expect(isOutsideContents(null, 'x')).toBe(false);
    expect(isOutsideContents(undefined, 'x')).toBe(false);
    expect(isOutsideContents(makeContents({ available: false, groups: [] }), 'x')).toBe(false);
  });

  test('contentChoices: uma escolha por fase; fases que não casam com os ids ficam sem fase; choiceToCatalog leva a categoria e a fase', () => {
    const doppler = makeContentItem({ catalogIds: ['p1', 'p2'], phases: ['Phase 1', 'Phase 2'], category: 'FACA', name: '★ Karambit | Doppler' });
    const odd = makeContentItem({ catalogIds: ['x1', 'x2'], phases: ['Phase 1'], name: 'Odd' });
    const choices = contentChoices(makeContents({ groups: [makeGroup({ items: [doppler, odd] })] }));
    expect(choices.map((c) => [c.catalogId, c.phase])).toEqual([['p1', 'Phase 1'], ['p2', 'Phase 2'], ['x1', null], ['x2', null]]);
    expect(choiceToCatalog(choices[1])).toMatchObject({ id: 'p2', phase: 'Phase 2', category: 'FACA' });
    expect(contentChoices(null)).toEqual([]);
  });
});

describe('invalidação (D424): toda ação que muda itens recarrega a aba sem F5', () => {
  const OPENING_KEYS = [queryKeys.items.openings.containers, queryKeys.items.openings.contents('crate-1'), queryKeys.items.openings.list(true, 'ALL'), queryKeys.items.openings.list(false, 'CASE')];

  test.each<InvalidationAction>(['item.open', 'operation.undo', 'item.create', 'item.update', 'item.delete', 'item.sell', 'item.unsell', 'item.offSale', 'tradeUp.register', 'item.convertSouvenir', 'item.sealSlab', 'item.unsealSlab'])(
    'após %s todas as consultas da aba ficam inválidas',
    async (action) => {
      const client = new QueryClient();
      for (const key of OPENING_KEYS) client.setQueryData(key, { ok: true });
      await invalidateAfter(client, action);
      for (const key of OPENING_KEYS) expect(client.getQueryState(key)?.isInvalidated, `${action} ${JSON.stringify(key)}`).toBe(true);
    },
  );
});

describe('textos usados pelo código existem no inglês e em todos os idiomas', () => {
  const flat = (value: unknown, prefix = ''): Record<string, string> =>
    Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>((acc, [key, v]) => {
      const p = prefix ? `${prefix}.${key}` : key;
      if (typeof v === 'string') acc[p] = v;
      else Object.assign(acc, flat(v, p));
      return acc;
    }, {});
  const base = flat(en);

  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return sources(full);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
    });
  const root = path.resolve(__dirname, '..');
  const files = [...sources(path.join(root, 'components', 'openings')), path.join(root, 'app', 'openings', 'page.tsx')];

  test('toda chave literal t(\'openings.…\') usada nos componentes existe no en.json', () => {
    const used = new Set<string>();
    for (const file of files) for (const m of readFileSync(file, 'utf8').matchAll(/\bt(?:Loose)?\(\s*'([\w.]+)'/g)) used.add(m[1]);
    expect(used.size).toBeGreaterThan(20);
    const missing = [...used].filter((key) => !(key in base));
    expect(missing).toEqual([]);
  });

  test('chaves dinâmicas: tipos, motivos de indisponibilidade e raridades (incluindo Contraband e Extraordinary) em todos os idiomas', async () => {
    const needed = [
      'openings.kind.CASE', 'openings.kind.CAPSULE', 'openings.kind.PACKAGE', 'openings.kind.TERMINAL',
      'openings.contents.unavailable.NO_CONTENTS', 'openings.contents.unavailable.CATALOG_WITHOUT_COLLECTIONS',
      'tradeUps.rarity.extraordinary', 'tradeUps.rarity.contraband', 'tradeUps.rarity.highGrade', 'tradeUps.rarity.remarkable', 'tradeUps.rarity.exotic',
    ];
    for (const language of LANGUAGES as string[]) {
      const dict = flat((await import(`@/i18n/${language}.json`)).default);
      for (const key of needed) expect(dict[key], `${language} ${key}`).toBeTruthy();
    }
  });

  test('idiomas não ingleses: nenhum texto longo de openings.* ficou igual ao inglês (tradução esquecida)', async () => {
    const offenders: string[] = [];
    for (const language of (LANGUAGES as string[]).filter((l) => l !== 'en')) {
      const dict = flat((await import(`@/i18n/${language}.json`)).default);
      for (const [key, value] of Object.entries(base)) {
        if (!key.startsWith('openings.') || value.length < 40) continue;
        if (dict[key] === value) offenders.push(`${language}:${key}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
