// QA da Etapa 16 (D413, D415, D420): casos de borda das regras puras do contrato de troca (sem banco).
const rules = require('../../src/services/operations/tradeUpRules');

const CONTRACT_AT = new Date('2026-11-19T15:00:00.000Z');
let seq = 1000;
const COL = (id) => ({ kind: 'COLLECTION', id, name: id.toUpperCase() });
const CRATE = (id) => ({ kind: 'CRATE', id, name: id.toUpperCase() });
const unit = (over = {}) => {
  seq += 1;
  return {
    id: seq, name: `Entrada ${seq}`, category: 'SKIN', hasCatalog: true, rarity: 'Mil-Spec Grade', variant: 'NORMAL', floatValue: 0.3, minFloat: 0, maxFloat: 0.5,
    tradeUnlockAt: null, groups: [COL('a')], ...over,
  };
};
const many = (n, over = {}) => Array.from({ length: n }, () => unit(over));
const member = (catalogId, over = {}) => ({
  catalogId, category: 'SKIN', name: catalogId, phase: null, rarity: 'Restricted', minFloat: 0, maxFloat: 0.08, hasStattrak: true, hasSouvenir: false, ...over,
});
const knife = (id, over = {}) => member(id, { category: 'FACA', rarity: 'Covert', ...over });
const glove = (id, over = {}) => member(id, { category: 'LUVA', rarity: 'Extraordinary', hasStattrak: false, minFloat: 0.06, maxFloat: 0.8, ...over });
const pools = (spec) => new Map(Object.entries(spec).map(([key, members]) => [key, { name: key, members }]));
const sim = (units, spec, extra = {}) => rules.simulate(units, { contractAt: CONTRACT_AT, poolsByGroup: pools(spec), complete: true, ...extra });
const A = { 'COLLECTION:a': [member('r1'), member('r2')] };
const reasons = (r) => r.errors.map((e) => e.reason);
const sum = (r) => r.outcomes.reduce((t, o) => t + o.probability, 0);
const goldUnit = (over = {}) => unit({ rarity: 'Covert', groups: [CRATE('x')], minFloat: 0, maxFloat: 1, ...over });
const GOLD = { 'CRATE:x': [knife('k1'), knife('k2'), glove('g1')] };

describe('composição: bordas de quantidade e mistura', () => {
  test('9 e 11 entradas no comum; 4 e 6 Secretas no de 5; zero entradas no registro', () => {
    expect(sim(many(9), A).errors).toEqual([{ reason: 'COUNT', required: 10, given: 9 }]);
    expect(sim(many(11), A).errors).toEqual([{ reason: 'COUNT', required: 10, given: 11 }]);
    expect(sim(many(4).map((u) => ({ ...u, rarity: 'Covert', groups: [CRATE('x')] })), GOLD).errors).toEqual([{ reason: 'COUNT', required: 5, given: 4 }]);
    expect(sim(Array.from({ length: 6 }, () => goldUnit()), GOLD).errors).toEqual([{ reason: 'COUNT', required: 5, given: 6 }]);
    expect(reasons(sim([], A))).toEqual(['COUNT']);
    // Prévia: menos nunca é erro, mais sempre é.
    expect(sim(many(3), A, { complete: false }).errors).toEqual([]);
    expect(sim(many(11), A, { complete: false }).errors).toEqual([{ reason: 'COUNT', required: 10, given: 11 }]);
  });

  test('mistura de raridades (incluindo Covert + Classified) e de variantes', () => {
    const units = [...many(9), unit({ rarity: 'Restricted' })];
    expect(reasons(sim(units, A))).toContain('MIXED_RARITY');
    const withCovert = [...many(4, { rarity: 'Classified' }), goldUnit()];
    expect(reasons(sim(withCovert, { ...A, ...GOLD }))).toContain('MIXED_RARITY');
    expect(reasons(sim([...many(9, { variant: 'STATTRAK' }), unit()], A))).toEqual(['MIXED_STATTRAK']);
    expect(reasons(sim([...many(5, { variant: 'STATTRAK' }), ...many(5, { variant: 'SOUVENIR' })], A))).toEqual(['MIXED_STATTRAK']);
  });

  test('10 Souvenir e Souvenir + normal dão resultado normal; Souvenir no de 5 é recusado, sem derrubar o resto', () => {
    const allSouv = sim(many(10, { variant: 'SOUVENIR' }), A);
    expect(allSouv.errors).toEqual([]);
    expect(allSouv.stattrak).toBe(false);
    expect(sim([...many(4, { variant: 'SOUVENIR' }), ...many(6)], A).stattrak).toBe(false);
    const gold = Array.from({ length: 5 }, () => goldUnit({ variant: 'SOUVENIR' }));
    expect(sim(gold, GOLD).errors.every((e) => e.reason === 'SOUVENIR_NOT_ALLOWED')).toBe(true);
    expect(sim(gold, GOLD).errors).toHaveLength(5);
  });

  test('faca, luva e Contraband como entrada; legado; variante nula; categoria OUTRO', () => {
    for (const [over, reason] of [
      [{ category: 'FACA' }, 'CATEGORY_NOT_ALLOWED'], [{ category: 'LUVA' }, 'CATEGORY_NOT_ALLOWED'], [{ category: 'OUTRO' }, 'CATEGORY_NOT_ALLOWED'],
      [{ rarity: 'Contraband' }, 'RARITY_NOT_ALLOWED'], [{ rarity: 'Extraordinary' }, 'RARITY_NOT_ALLOWED'], [{ rarity: null }, 'RARITY_NOT_ALLOWED'],
      [{ hasCatalog: false, rarity: null }, 'CATALOG_REQUIRED'], [{ variant: null }, 'VARIANT_NOT_INFORMED'],
    ]) {
      const result = sim([...many(9), unit(over)], A);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].reason).toBe(reason);
      expect(result.outcomes).toEqual([]);
    }
  });

  test('coleção sem nenhuma saída da raridade seguinte -> NO_HIGHER_RARITY com o itemId', () => {
    const spec = { 'COLLECTION:a': [member('r1')], 'COLLECTION:map': [member('m1', { rarity: 'Mil-Spec Grade' })] };
    const bad = unit({ groups: [COL('map')] });
    const r = sim([...many(9), bad], spec);
    expect(r.errors).toEqual([{ reason: 'NO_HIGHER_RARITY', itemId: bad.id }]);
  });

  test('entrada sem coleção conhecida: NO_COLLECTION; grupo sem pool carregado também', () => {
    const noGroup = unit({ groups: [] });
    expect(sim([...many(9), noGroup], A).errors).toEqual([{ reason: 'NO_COLLECTION', itemId: noGroup.id }]);
    const unknownPool = unit({ groups: [COL('zzz')] });
    expect(sim([...many(9), unknownPool], A).errors).toEqual([{ reason: 'NO_HIGHER_RARITY', itemId: unknownPool.id }]);
  });

  test('o mesmo id repetido na lista não é tratado pelas regras (o service bloqueia): documenta o comportamento', () => {
    const u = unit();
    const r = sim(Array.from({ length: 10 }, () => u), A);
    expect(r.errors).toEqual([]);
  });
});

describe('Secretas: caixas, facas e luvas', () => {
  test('Covert sem caixa (só coleção) e pacote de souvenir (CRATE sem faca/luva): NO_KNIFE_CRATE', () => {
    const noCrate = Array.from({ length: 5 }, () => goldUnit({ groups: [COL('a')] }));
    expect(reasons(sim(noCrate, { ...A, ...GOLD }))).toEqual(Array(5).fill('NO_KNIFE_CRATE'));
    const pkg = Array.from({ length: 5 }, () => goldUnit({ groups: [CRATE('pkg')] }));
    expect(reasons(sim(pkg, { 'CRATE:pkg': [member('p1', { rarity: 'Covert' })] }))).toEqual(Array(5).fill('NO_KNIFE_CRATE'));
  });

  test('"Sealed ... Terminal" conta como caixa quando tem faca ou luva', () => {
    const units = Array.from({ length: 5 }, () => goldUnit({ groups: [{ kind: 'CRATE', id: 'term', name: 'Sealed Dead Hand Terminal' }] }));
    const r = sim(units, { 'CRATE:term': [knife('tk')] });
    expect(r.errors).toEqual([]);
    expect(r.groups[0].name).toBe('Sealed Dead Hand Terminal');
    expect(r.outcomes.map((o) => o.catalogIds[0])).toEqual(['tk']);
    expect(r.outcomes[0].probability).toBe(1);
  });

  test('StatTrak: só facas; caixa só com luvas ou com facas sem StatTrak -> NO_HIGHER_RARITY; sem luva nos resultados', () => {
    const st = Array.from({ length: 5 }, () => goldUnit({ variant: 'STATTRAK' }));
    const r = sim(st, GOLD);
    expect(r.errors).toEqual([]);
    expect(r.outcomes.map((o) => o.category)).toEqual(['FACA', 'FACA']);
    expect(sum(r)).toBeCloseTo(1, 12);
    expect(reasons(sim(st, { 'CRATE:x': [glove('g1')] }))).toEqual(Array(5).fill('NO_HIGHER_RARITY'));
    expect(reasons(sim(st, { 'CRATE:x': [knife('k1', { hasStattrak: false })] }))).toEqual(Array(5).fill('NO_HIGHER_RARITY'));
  });

  test('caixas diferentes somam 100 %; item em duas caixas gera AMBIGUOUS_GROUP e divide o voto', () => {
    const spec = { 'CRATE:x': [knife('k1'), knife('k2')], 'CRATE:y': [knife('y1')] };
    const units = [...Array.from({ length: 3 }, () => goldUnit()), ...Array.from({ length: 2 }, () => goldUnit({ groups: [CRATE('y')] }))];
    const r = sim(units, spec);
    expect(r.outcomes.find((o) => o.catalogIds[0] === 'k1').probability).toBeCloseTo(0.3, 12);
    expect(r.outcomes.find((o) => o.catalogIds[0] === 'y1').probability).toBeCloseTo(0.4, 12);
    expect(sum(r)).toBeCloseTo(1, 12);
    const amb = goldUnit({ groups: [CRATE('x'), CRATE('y')] });
    const r2 = sim([amb, ...Array.from({ length: 4 }, () => goldUnit())], spec);
    expect(r2.warnings).toContainEqual({ type: 'AMBIGUOUS_GROUP', itemIds: [amb.id] });
    expect(sum(r2)).toBeCloseTo(1, 12);
    expect(r2.groups.every((g) => g.inputCount > 0)).toBe(true);
    // A ambígua não entra no resumo por caixa: a soma das chances dos grupos é < 1.
    expect(r2.groups.reduce((t, g) => t + g.probability, 0)).toBeCloseTo(0.8, 12);
  });

  test('Doppler com 2 fases + faca simples: a chance é por nome (fases somam uma linha só), 3 caixas incoerentes não ocorrem', () => {
    const spec = { 'CRATE:x': [knife('d1', { name: 'Karambit | Doppler', phase: 'Phase 1' }), knife('d2', { name: 'Karambit | Doppler', phase: 'Phase 2' }), knife('f1', { name: 'Falchion | Fade' })] };
    const r = sim(Array.from({ length: 5 }, () => goldUnit()), spec);
    expect(r.outcomes).toHaveLength(2);
    const dop = r.outcomes.find((o) => o.name === 'Karambit | Doppler');
    expect(dop.catalogIds).toEqual(['d1', 'd2']);
    expect(dop.probability).toBeCloseTo(0.5, 12);
    expect(sum(r)).toBeCloseTo(1, 12);
  });
});

describe('chance: soma 100 %', () => {
  test('várias coleções com números de saídas diferentes (4+3+2+1 entradas, 5 coleções diferentes no total)', () => {
    const spec = {};
    const units = [];
    const dist = [['a', 4, 1], ['b', 3, 2], ['c', 2, 3], ['d', 1, 5]];
    for (const [id, n, outs] of dist) {
      spec[`COLLECTION:${id}`] = Array.from({ length: outs }, (_, i) => member(`${id}${i}`));
      units.push(...many(n, { groups: [COL(id)] }));
    }
    const r = sim(units, spec);
    expect(r.errors).toEqual([]);
    expect(sum(r)).toBeCloseTo(1, 12);
    expect(r.groups.map((g) => g.probability)).toEqual([0.4, 0.3, 0.2, 0.1]);
  });

  test('entrada em duas coleções com saídas de nome igual: não conta duas vezes', () => {
    const spec = { 'COLLECTION:a': [member('r1', { name: 'Same' })], 'COLLECTION:b': [member('r1b', { name: 'Same' })] };
    const r = sim(many(10, { groups: [COL('a'), COL('b')] }), spec);
    expect(r.outcomes).toHaveLength(1);
    expect(r.outcomes[0].probability).toBe(1);
  });
});

describe('float: bordas', () => {
  test('entrada com min == max (divisão por zero) conta 0 e não gera NaN nem Infinity', () => {
    expect(rules.normalizeFloat(0.3, 0.3, 0.3)).toBe(0);
    expect(rules.normalizeFloat(0.5, 0.3, 0.3)).toBe(0);
    const r = sim(many(10, { minFloat: 0.2, maxFloat: 0.2, floatValue: 0.2 }), A);
    expect(r.averageNormalizedFloat).toBe(0);
    for (const o of r.outcomes) {
      expect(Number.isFinite(o.predictedFloat)).toBe(true);
      expect(o.predictedFloat).toBe(o.minFloat);
    }
  });

  test('faixa invertida (max < min) não quebra', () => {
    expect(rules.normalizeFloat(0.3, 0.5, 0.2)).toBe(0);
  });

  test('limites 0, 1, min e max; fora da faixa é limitado; tipos inválidos são nulos', () => {
    expect(rules.normalizeFloat(0, 0, 0.5)).toBe(0);
    expect(rules.normalizeFloat(0.5, 0, 0.5)).toBe(1);
    expect(rules.normalizeFloat(1, 0, 1)).toBe(1);
    expect(rules.normalizeFloat(0.1, 0.2, 0.5)).toBe(0);
    expect(rules.normalizeFloat(0.9, 0.2, 0.5)).toBe(1);
    expect(rules.normalizeFloat('0.3', 0, 1)).toBeNull();
    expect(rules.normalizeFloat(NaN, 0, 1)).toBeNull();
    expect(rules.normalizeFloat(0.3, null, 1)).toBeNull();
    expect(rules.normalizeFloat(0.3, 0, undefined)).toBeNull();
    expect(rules.normalizeFloat(Infinity, 0, 1)).toBeNull();
  });

  test('entradas com faixas diferentes: cada uma é normalizada pela sua faixa', () => {
    const units = [unit({ floatValue: 0.25, minFloat: 0, maxFloat: 0.5 }), unit({ floatValue: 0.4, minFloat: 0.2, maxFloat: 0.6 })]; // 0,5 e 0,5
    expect(rules.averageNormalizedFloat(units)).toBeCloseTo(0.5, 12);
    const mixed = [unit({ floatValue: 0, minFloat: 0, maxFloat: 1 }), unit({ floatValue: 1, minFloat: 0.06, maxFloat: 1 })];
    expect(rules.averageNormalizedFloat(mixed)).toBeCloseTo(0.5, 12);
  });

  test('uma entrada sem float derruba o previsto (e o aviso lista só ela); lista vazia é nula', () => {
    const noFloat = unit({ floatValue: null });
    const r = sim([...many(9), noFloat], A);
    expect(r.averageNormalizedFloat).toBeNull();
    expect(r.warnings).toContainEqual({ type: 'FLOAT_UNAVAILABLE', itemIds: [noFloat.id] });
    expect(r.outcomes.every((o) => o.predictedFloat === null && o.predictedExterior === null)).toBe(true);
    expect(rules.averageNormalizedFloat([])).toBeNull();
    expect(rules.predictFloat(null, 0, 1)).toBeNull();
    expect(rules.predictFloat(0.5, null, 1)).toBeNull();
  });

  const BOUNDARIES = [[0, 'FN'], [0.0699, 'FN'], [0.07, 'MW'], [0.1499, 'MW'], [0.15, 'FT'], [0.3799, 'FT'], [0.38, 'WW'], [0.4499, 'WW'], [0.45, 'BS'], [1, 'BS']];
  const boundary = (avg) => sim(many(10, { floatValue: avg, minFloat: 0, maxFloat: 1 }), { 'COLLECTION:a': [member('r1', { minFloat: 0, maxFloat: 1 })] }).outcomes[0];
  // Regressão (corrigido na 16.2): somar 10 vezes 0,15 e dividir por 10 dava 0,14999999999999997 -> MW em vez de FT (idem 0,38); a média é arredondada a 12 casas.
  const KNOWN_BAD = new Set([0.15, 0.38]);
  test.each(BOUNDARIES.filter(([v]) => !KNOWN_BAD.has(v)))('exterior previsto com 10 entradas de float %s (saída 0-1) -> %s', (avg, exterior) => {
    expect(boundary(avg).predictedExterior).toBe(exterior);
  });

  test.each(BOUNDARIES.filter(([v]) => KNOWN_BAD.has(v)))('sem ruído de ponto flutuante na média: 10 entradas de float %s -> %s', (avg, exterior) => {
    expect(boundary(avg).predictedExterior).toBe(exterior);
  });

  test('saída de faixa estreita e saída com min == max', () => {
    const spec = { 'COLLECTION:a': [member('r1', { minFloat: 0.1, maxFloat: 0.1 })] };
    const r = sim(many(10, { floatValue: 0.5, minFloat: 0, maxFloat: 0.5 }), spec);
    expect(r.outcomes[0].predictedFloat).toBeCloseTo(0.1, 12);
    expect(r.outcomes[0].predictedExterior).toBe('MW');
  });
});

describe('trade lock nas regras', () => {
  test('várias entradas bloqueadas geram um erro por entrada, com a data', () => {
    const a = unit({ tradeUnlockAt: '2026-11-20T00:00:00.000Z' });
    const b = unit({ tradeUnlockAt: '2026-12-20T00:00:00.000Z' });
    const r = sim([...many(8), a, b], A);
    expect(r.errors).toEqual([
      { reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: a.tradeUnlockAt, itemId: a.id },
      { reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: b.tradeUnlockAt, itemId: b.id },
    ]);
  });

  test('unitEligibility: ordem dos motivos (categoria antes de catálogo, catálogo antes de trade lock)', () => {
    const el = (u) => rules.unitEligibility(u, { contractAt: CONTRACT_AT, poolsByGroup: pools(A) });
    expect(el(unit({ category: 'FACA', hasCatalog: false, tradeUnlockAt: '2027-01-01T00:00:00.000Z' })).reason).toBe('CATEGORY_NOT_ALLOWED');
    expect(el(unit({ hasCatalog: false, tradeUnlockAt: '2027-01-01T00:00:00.000Z' })).reason).toBe('CATALOG_REQUIRED');
    expect(el(unit({ tradeUnlockAt: '2027-01-01T00:00:00.000Z' }))).toMatchObject({ eligible: false, reason: 'INPUT_TRADE_LOCKED' });
    expect(el(unit({ variant: 'SOUVENIR', rarity: 'Covert', groups: [CRATE('x')] })).eligible).toBe(false);
    expect(el(unit())).toEqual({ eligible: true, reason: null });
  });
});
