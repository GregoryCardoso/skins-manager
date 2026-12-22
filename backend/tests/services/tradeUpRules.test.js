// Etapa 16 (D413, D415, D420): regras puras do contrato de troca (sem banco): chance, float previsto, variantes e inelegibilidades.
const rules = require('../../src/services/operations/tradeUpRules');

const CONTRACT_AT = new Date('2026-11-19T15:00:00.000Z');

let seq = 0;
// Entrada: skin `rarity` da coleção `col` (ou grupos livres).
const unit = (over = {}) => {
  seq += 1;
  return {
    id: seq, name: `Entrada ${seq}`, category: 'SKIN', hasCatalog: true, rarity: 'Mil-Spec Grade', variant: 'NORMAL', floatValue: 0.3, minFloat: 0, maxFloat: 0.5,
    tradeUnlockAt: null, groups: [{ kind: 'COLLECTION', id: 'a', name: 'A' }], ...over,
  };
};
const member = (catalogId, over = {}) => ({
  catalogId, category: 'SKIN', name: catalogId, phase: null, rarity: 'Restricted', minFloat: 0, maxFloat: 0.08, hasStattrak: true, hasSouvenir: false, ...over,
});
// Pools: { 'COLLECTION:a': [membros], ... }
const pools = (spec) => new Map(Object.entries(spec).map(([key, members]) => [key, { name: key, members }]));
const sim = (units, poolSpec, extra = {}) => rules.simulate(units, { contractAt: CONTRACT_AT, poolsByGroup: pools(poolSpec), complete: true, ...extra });
const many = (count, over = {}) => Array.from({ length: count }, () => unit(over));
const probOf = (result, catalogId) => result.outcomes.find((o) => o.catalogIds.includes(catalogId)).probability;
const sum = (result) => result.outcomes.reduce((total, o) => total + o.probability, 0);

describe('chance (E16-Q3): cada entrada é um voto igual para a sua coleção', () => {
  const a3 = ['a1', 'a2', 'a3'].map((id) => member(id));
  test('3 da coleção A (3 saídas) + 7 da B: A 30 %, B 70 %, cada saída de A exatamente 10 %', () => {
    const units = [...many(3, { groups: [{ kind: 'COLLECTION', id: 'a', name: 'A' }] }), ...many(7, { groups: [{ kind: 'COLLECTION', id: 'b', name: 'B' }] })];
    const result = sim(units, { 'COLLECTION:a': a3, 'COLLECTION:b': [member('b1')] });
    expect(result.errors).toEqual([]);
    expect(result.complete).toBe(true);
    expect(result.groups.map((g) => [g.id, g.inputCount, g.probability])).toEqual([['b', 7, 0.7], ['a', 3, 0.3]]);
    for (const id of ['a1', 'a2', 'a3']) expect(probOf(result, id)).toBe(0.1);
    expect(probOf(result, 'b1')).toBeCloseTo(0.7, 12);
    expect(sum(result)).toBeCloseTo(1, 12);
  });

  test('mudar o número de saídas de B não altera os 30 % / 70 % (as "filler skins" não manipulam a chance)', () => {
    const units = [...many(3, { groups: [{ kind: 'COLLECTION', id: 'a', name: 'A' }] }), ...many(7, { groups: [{ kind: 'COLLECTION', id: 'b', name: 'B' }] })];
    for (const outs of [1, 2, 5, 9]) {
      const b = Array.from({ length: outs }, (_, i) => member(`b${i}`));
      const result = sim(units, { 'COLLECTION:a': a3, 'COLLECTION:b': b });
      const totalA = ['a1', 'a2', 'a3'].reduce((t, id) => t + probOf(result, id), 0);
      const totalB = b.reduce((t, m) => t + probOf(result, m.catalogId), 0);
      expect(totalA).toBeCloseTo(0.3, 12);
      expect(totalB).toBeCloseTo(0.7, 12);
      for (const id of ['a1', 'a2', 'a3']) expect(probOf(result, id)).toBeCloseTo(0.1, 12);
      for (const m of b) expect(probOf(result, m.catalogId)).toBeCloseTo(0.7 / outs, 12);
      expect(sum(result)).toBeCloseTo(1, 12);
    }
  });

  test('10 entradas de uma coleção só, 7+3 com 2 e 4 saídas e 10 coleções de uma saída cada', () => {
    const one = sim(many(10), { 'COLLECTION:a': ['x', 'y', 'z', 'w'].map((id) => member(id)) });
    for (const id of ['x', 'y', 'z', 'w']) expect(probOf(one, id)).toBeCloseTo(0.25, 12);

    const units = [...many(7, { groups: [{ kind: 'COLLECTION', id: 'a', name: 'A' }] }), ...many(3, { groups: [{ kind: 'COLLECTION', id: 'b', name: 'B' }] })];
    const two = sim(units, { 'COLLECTION:a': [member('a1'), member('a2')], 'COLLECTION:b': ['b1', 'b2', 'b3', 'b4'].map((id) => member(id)) });
    expect(probOf(two, 'a1')).toBeCloseTo(0.35, 12);
    expect(probOf(two, 'b1')).toBeCloseTo(0.075, 12);
    expect(sum(two)).toBeCloseTo(1, 12);

    const spec = {};
    const tenUnits = Array.from({ length: 10 }, (_, i) => {
      spec[`COLLECTION:c${i}`] = [member(`o${i}`)];
      return unit({ groups: [{ kind: 'COLLECTION', id: `c${i}`, name: `C${i}` }] });
    });
    const ten = sim(tenUnits, spec);
    for (let i = 0; i < 10; i += 1) expect(probOf(ten, `o${i}`)).toBeCloseTo(0.1, 12);
    expect(sum(ten)).toBeCloseTo(1, 12);
  });

  test('só entram resultados da raridade seguinte; as demais raridades da coleção são ignoradas', () => {
    const result = sim(many(10), { 'COLLECTION:a': [member('r1'), member('cl', { rarity: 'Classified' }), member('ms', { rarity: 'Mil-Spec Grade' })] });
    expect(result.outcomes.map((o) => o.catalogIds[0])).toEqual(['r1']);
    expect(result.resultRarity).toBe('Restricted');
  });

  test('skin em duas coleções: a parcela da entrada divide-se pela união e há o aviso', () => {
    const both = unit({ groups: [{ kind: 'COLLECTION', id: 'a', name: 'A' }, { kind: 'COLLECTION', id: 'b', name: 'B' }] });
    const result = sim([both, ...many(9, { groups: [{ kind: 'COLLECTION', id: 'a', name: 'A' }] })], {
      'COLLECTION:a': [member('r1')], 'COLLECTION:b': [member('r1'), member('r2')],
    });
    expect(result.warnings).toContainEqual({ type: 'AMBIGUOUS_GROUP', itemIds: [both.id] });
    expect(probOf(result, 'r1')).toBeCloseTo(0.9 + 0.1 / 2, 12);
    expect(probOf(result, 'r2')).toBeCloseTo(0.05, 12);
    expect(sum(result)).toBeCloseTo(1, 12);
  });

  test('fases do mesmo nome viram uma linha só, com as fases listadas', () => {
    const gold = Array.from({ length: 5 }, () => unit({ rarity: 'Covert', groups: [{ kind: 'CRATE', id: 'x', name: 'X' }] }));
    const result = sim(gold, {
      'CRATE:x': [
        member('dop1', { category: 'FACA', rarity: 'Covert', name: '★ Karambit | Doppler', phase: 'Phase 1' }),
        member('dop2', { category: 'FACA', rarity: 'Covert', name: '★ Karambit | Doppler', phase: 'Phase 2' }),
        member('fade', { category: 'FACA', rarity: 'Covert', name: '★ Karambit | Fade' }),
      ],
    });
    expect(result.outcomes).toHaveLength(2);
    const dop = result.outcomes.find((o) => o.name === '★ Karambit | Doppler');
    expect(dop.catalogIds).toEqual(['dop1', 'dop2']);
    expect(dop.phases).toEqual(['Phase 1', 'Phase 2']);
    expect(dop.probability).toBeCloseTo(0.5, 12);
  });
});

describe('float previsto (E16-Q4)', () => {
  test('10 entradas de float 0,30 na faixa 0,00-0,50: normalizado 0,60; saída 0,00-0,08 -> 0,048 (Nova de Fábrica)', () => {
    const result = sim(many(10, { floatValue: 0.3, minFloat: 0, maxFloat: 0.5 }), { 'COLLECTION:a': [member('r1', { minFloat: 0, maxFloat: 0.08 })] });
    expect(result.averageNormalizedFloat).toBeCloseTo(0.6, 12);
    expect(result.outcomes[0].predictedFloat).toBeCloseTo(0.048, 12);
    expect(result.outcomes[0].predictedExterior).toBe('FN');
    expect(rules.predictFloat(0.6, 0, 0.08)).toBeCloseTo(0.048, 12);
    expect(rules.predictFloat(0.5, 0.06, 0.8)).toBeCloseTo(0.43, 12);
  });

  test('normalização: faixa degenerada conta 0; limites 0 e 1; fora da faixa é limitado; sem float ou faixa é nulo', () => {
    expect(rules.normalizeFloat(0.3, 0.3, 0.3)).toBe(0);
    expect(rules.normalizeFloat(0, 0, 0.5)).toBe(0);
    expect(rules.normalizeFloat(0.5, 0, 0.5)).toBe(1);
    expect(rules.normalizeFloat(0.9, 0, 0.5)).toBe(1);
    expect(rules.normalizeFloat(-0.1, 0, 0.5)).toBe(0);
    expect(rules.normalizeFloat(0.3, 0.06, 0.8)).toBeCloseTo((0.3 - 0.06) / 0.74, 12);
    expect(rules.normalizeFloat(null, 0, 0.5)).toBeNull();
    expect(rules.normalizeFloat(0.3, null, 0.5)).toBeNull();
    expect(rules.averageNormalizedFloat([])).toBeNull();
  });

  test('média de 0 e 1 vale 0,5; saída de faixa estreita; exterior previsto nas fronteiras', () => {
    const units = [...many(5, { floatValue: 0, minFloat: 0, maxFloat: 1 }), ...many(5, { floatValue: 1, minFloat: 0, maxFloat: 1 })];
    const half = sim(units, { 'COLLECTION:a': [member('wide', { minFloat: 0, maxFloat: 1 }), member('narrow', { minFloat: 0.06, maxFloat: 0.08 })] });
    expect(half.averageNormalizedFloat).toBe(0.5);
    expect(half.outcomes.find((o) => o.catalogIds[0] === 'narrow').predictedFloat).toBeCloseTo(0.07, 12);
    expect(half.outcomes.find((o) => o.catalogIds[0] === 'narrow').predictedExterior).toBe('MW');
    expect(half.outcomes.find((o) => o.catalogIds[0] === 'wide').predictedExterior).toBe('BS');
    // Média 0,5 (exata) x faixa 0..max: o previsto é a metade de `max`, também exata. Fronteiras: 0,07 MW; 0,15 FT; 0,38 WW; 0,45 BS.
    const exteriorFor = (max) => sim(units, { 'COLLECTION:a': [member('o', { minFloat: 0, maxFloat: max })] }).outcomes[0].predictedExterior;
    expect([0.1398, 0.14, 0.2998, 0.3, 0.7598, 0.76, 0.8998, 0.9].map(exteriorFor)).toEqual(['FN', 'MW', 'MW', 'FT', 'FT', 'WW', 'WW', 'BS']);
  });

  test('entrada sem float (ou sem faixa no catálogo): float previsto indisponível, com aviso', () => {
    const lacking = unit({ floatValue: null });
    const result = sim([lacking, ...many(9)], { 'COLLECTION:a': [member('r1')] });
    expect(result.errors).toEqual([]);
    expect(result.averageNormalizedFloat).toBeNull();
    expect(result.outcomes[0].predictedFloat).toBeNull();
    expect(result.outcomes[0].predictedExterior).toBeNull();
    expect(result.warnings).toContainEqual({ type: 'FLOAT_UNAVAILABLE', itemIds: [lacking.id] });
    const noRange = sim(many(10, { minFloat: null, maxFloat: null }), { 'COLLECTION:a': [member('r1')] });
    expect(noRange.outcomes[0].predictedFloat).toBeNull();
  });
});

describe('composição e variantes', () => {
  const pool = { 'COLLECTION:a': [member('r1'), member('r2', { hasStattrak: false })] };
  const reasons = (result) => result.errors.map((e) => e.reason);

  test('quantidade: 9 e 11 entradas (a prévia aceita menos, mas nunca mais)', () => {
    expect(reasons(sim(many(9), pool))).toEqual(['COUNT']);
    expect(sim(many(9), pool).errors[0]).toMatchObject({ required: 10, given: 9 });
    expect(reasons(sim(many(11), pool))).toEqual(['COUNT']);
    const preview = sim(many(4), pool, { complete: false });
    expect(preview.errors).toEqual([]);
    expect(preview.complete).toBe(false);
    expect(preview.outcomes.map((o) => o.probability).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(reasons(sim(many(11), pool, { complete: false }))).toEqual(['COUNT']);
    expect(reasons(sim([], pool))).toEqual(['COUNT']);
  });

  test('mistura de raridades e de StatTrak com normal ou Souvenir', () => {
    expect(reasons(sim([...many(9), unit({ rarity: 'Restricted' })], pool))).toEqual(['MIXED_RARITY']);
    expect(reasons(sim([...many(9, { variant: 'STATTRAK' }), unit()], pool))).toEqual(['MIXED_STATTRAK']);
    expect(reasons(sim([...many(9, { variant: 'STATTRAK' }), unit({ variant: 'SOUVENIR' })], pool))).toEqual(['MIXED_STATTRAK']);
    expect(sim(many(10, { variant: 'STATTRAK' }), pool).stattrak).toBe(true);
  });

  test('StatTrak só tem saídas StatTrak; Souvenir (sozinho ou misturado com normal) dá resultado normal', () => {
    const st = sim(many(10, { variant: 'STATTRAK' }), pool);
    expect(st.outcomes.map((o) => o.catalogIds[0])).toEqual(['r1']);
    expect(st.outcomes[0].probability).toBe(1);
    const normal = sim(many(10), pool);
    expect(normal.outcomes.map((o) => o.catalogIds[0]).sort()).toEqual(['r1', 'r2']);
    for (const mix of [many(10, { variant: 'SOUVENIR' }), [...many(4, { variant: 'SOUVENIR' }), ...many(6)]]) {
      const result = sim(mix, pool);
      expect(result.errors).toEqual([]);
      expect(result.stattrak).toBe(false);
      expect(result.outcomes.map((o) => o.catalogIds[0]).sort()).toEqual(['r1', 'r2']);
    }
  });

  test('entrada no grau máximo da coleção (coleção de mapa) e sem coleção são inelegíveis', () => {
    expect(sim(many(10, { rarity: 'Restricted' }), { 'COLLECTION:a': [member('top', { rarity: 'Restricted' })] }).errors[0]).toMatchObject({ reason: 'NO_HIGHER_RARITY' });
    expect(sim(many(10, { groups: [] }), pool).errors[0]).toMatchObject({ reason: 'NO_COLLECTION' });
    expect(sim(many(10), {}).errors[0]).toMatchObject({ reason: 'NO_HIGHER_RARITY' }); // grupo sem membros carregados
  });

  test('motivos próprios de cada entrada: catálogo, variante, raridade, categoria', () => {
    expect(reasons(sim([unit({ hasCatalog: false }), ...many(9)], pool))).toEqual(['CATALOG_REQUIRED']);
    expect(reasons(sim([unit({ variant: null }), ...many(9)], pool))).toEqual(['VARIANT_NOT_INFORMED']);
    expect(reasons(sim([unit({ rarity: 'Contraband' }), ...many(9)], pool))).toEqual(['RARITY_NOT_ALLOWED']);
    expect(reasons(sim([unit({ rarity: null }), ...many(9)], pool))).toEqual(['RARITY_NOT_ALLOWED']);
    expect(reasons(sim([unit({ rarity: 'Extraordinary' }), ...many(9)], pool))).toEqual(['RARITY_NOT_ALLOWED']);
    expect(reasons(sim([unit({ category: 'FACA' }), ...many(9)], pool))).toEqual(['CATEGORY_NOT_ALLOWED']);
    const withId = sim([unit({ hasCatalog: false }), ...many(9)], pool).errors[0];
    expect(withId.itemId).toBeDefined();
  });

  test('trade lock avaliado na data do contrato: liberação exatamente na data é aceita; 1 ms depois é recusada', () => {
    const at = CONTRACT_AT.toISOString();
    expect(sim([unit({ tradeUnlockAt: at }), ...many(9)], pool).errors).toEqual([]);
    expect(sim([unit({ tradeUnlockAt: null }), ...many(9)], pool).errors).toEqual([]);
    const later = new Date(CONTRACT_AT.getTime() + 1).toISOString();
    const locked = unit({ tradeUnlockAt: later });
    expect(sim([locked, ...many(9)], pool).errors).toEqual([{ reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: later, itemId: locked.id }]);
    // Outra data de contrato muda o veredito.
    expect(sim([locked, ...many(9)], pool, { contractAt: new Date(CONTRACT_AT.getTime() + 1) }).errors).toEqual([]);
  });
});

describe('contrato de 5 Secretos (faca ou luva)', () => {
  const crateA = [
    member('k1', { category: 'FACA', rarity: 'Covert', name: 'Knife One' }),
    member('k2', { category: 'FACA', rarity: 'Covert', name: 'Knife Two', hasStattrak: true }),
    member('g1', { category: 'LUVA', rarity: 'Extraordinary', name: 'Glove One', hasStattrak: false }),
    member('skin', { rarity: 'Covert' }),
  ];
  const gold = (count, over = {}) => Array.from({ length: count }, () => unit({ rarity: 'Covert', groups: [{ kind: 'CRATE', id: 'a', name: 'A Case' }], ...over }));
  const pool = { 'CRATE:a': crateA };

  test('5 Covert: faca e luva da caixa, chance igual entre elas; resultado da raridade seguinte não vale aqui', () => {
    const result = sim(gold(5), pool);
    expect(result.errors).toEqual([]);
    expect(result.contractKind).toBe('COVERT_GOLD');
    expect(result.requiredCount).toBe(5);
    expect(result.resultRarity).toBeNull();
    expect(result.outcomes.map((o) => o.catalogIds[0]).sort()).toEqual(['g1', 'k1', 'k2']);
    for (const o of result.outcomes) expect(o.probability).toBeCloseTo(1 / 3, 12);
  });

  test('StatTrak: só facas (nunca luvas)', () => {
    const result = sim(gold(5, { variant: 'STATTRAK' }), pool);
    expect(result.stattrak).toBe(true);
    expect(result.outcomes.map((o) => o.catalogIds[0]).sort()).toEqual(['k1', 'k2']);
    expect(result.outcomes.every((o) => o.category === 'FACA')).toBe(true);
  });

  test('só conta como caixa o grupo que contém faca ou luva (pacote de souvenir não); sem caixa assim: NO_KNIFE_CRATE', () => {
    const pkg = [member('skin2', { rarity: 'Covert' })];
    const one = unit({ rarity: 'Covert', groups: [{ kind: 'CRATE', id: 'pkg', name: 'Package' }] });
    const result = sim([one, ...gold(4)], { ...pool, 'CRATE:pkg': pkg });
    expect(result.errors).toEqual([{ reason: 'NO_KNIFE_CRATE', itemId: one.id }]);
    expect(rules.crateHasKnifeOrGlove({ members: pkg })).toBe(false);
    expect(rules.crateHasKnifeOrGlove({ members: crateA })).toBe(true);
    expect(rules.crateHasKnifeOrGlove(undefined)).toBe(false);
  });

  test('uma skin em duas caixas (uma delas pacote): usa só a que tem faca; duas com faca viram a união, com aviso', () => {
    const mixed = unit({ rarity: 'Covert', groups: [{ kind: 'CRATE', id: 'pkg', name: 'Package' }, { kind: 'CRATE', id: 'a', name: 'A Case' }] });
    const ok = sim([mixed, ...gold(4)], { ...pool, 'CRATE:pkg': [member('p', { rarity: 'Covert' })] });
    expect(ok.errors).toEqual([]);
    expect(ok.warnings.some((w) => w.type === 'AMBIGUOUS_GROUP')).toBe(false);
    const two = unit({ rarity: 'Covert', groups: [{ kind: 'CRATE', id: 'a', name: 'A Case' }, { kind: 'CRATE', id: 'b', name: 'B Case' }] });
    const union = sim([two, ...gold(4)], { ...pool, 'CRATE:b': [member('kb', { category: 'FACA', rarity: 'Covert' })] });
    expect(union.warnings).toContainEqual({ type: 'AMBIGUOUS_GROUP', itemIds: [two.id] });
    expect(union.outcomes.map((o) => o.catalogIds[0]).sort()).toEqual(['g1', 'k1', 'k2', 'kb']);
    expect(union.outcomes.reduce((t, o) => t + o.probability, 0)).toBeCloseTo(1, 12);
  });

  test('Souvenir não entra no de 5; Covert misturado com outra raridade e quantidade errada', () => {
    const sv = unit({ rarity: 'Covert', variant: 'SOUVENIR', groups: [{ kind: 'CRATE', id: 'a', name: 'A Case' }] });
    expect(sim([sv, ...gold(4)], pool).errors).toEqual([{ reason: 'SOUVENIR_NOT_ALLOWED', itemId: sv.id }]);
    expect(sim([...gold(4), unit({ rarity: 'Classified' })], pool).errors.map((e) => e.reason)).toEqual(['MIXED_RARITY']);
    expect(sim(gold(4), pool).errors[0]).toMatchObject({ reason: 'COUNT', required: 5, given: 4 });
    expect(sim(gold(6), pool).errors[0]).toMatchObject({ reason: 'COUNT', required: 5, given: 6 });
  });
});

describe('unitEligibility (lista de candidatas)', () => {
  const poolsByGroup = pools({ 'COLLECTION:a': [member('r1')], 'COLLECTION:top': [member('t', { rarity: 'Mil-Spec Grade' })], 'CRATE:k': [member('k', { category: 'FACA', rarity: 'Covert' })] });
  const check = (over) => rules.unitEligibility(unit(over), { contractAt: CONTRACT_AT, poolsByGroup });

  test('elegível e os motivos', () => {
    expect(check({})).toEqual({ eligible: true, reason: null });
    expect(check({ rarity: 'Restricted', groups: [{ kind: 'COLLECTION', id: 'top', name: 'T' }] })).toMatchObject({ eligible: false, reason: 'NO_HIGHER_RARITY' });
    expect(check({ groups: [] })).toMatchObject({ eligible: false, reason: 'NO_COLLECTION' });
    expect(check({ rarity: 'Covert', groups: [{ kind: 'CRATE', id: 'k', name: 'K' }] })).toEqual({ eligible: true, reason: null });
    expect(check({ rarity: 'Covert', groups: [{ kind: 'COLLECTION', id: 'a', name: 'A' }] })).toMatchObject({ eligible: false, reason: 'NO_KNIFE_CRATE' });
    expect(check({ rarity: 'Covert', variant: 'SOUVENIR', groups: [{ kind: 'CRATE', id: 'k', name: 'K' }] })).toMatchObject({ eligible: false, reason: 'SOUVENIR_NOT_ALLOWED' });
    expect(check({ rarity: 'Contraband' })).toMatchObject({ eligible: false, reason: 'RARITY_NOT_ALLOWED' });
    expect(check({ tradeUnlockAt: '2026-12-01T00:00:00.000Z' })).toEqual({ eligible: false, reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: '2026-12-01T00:00:00.000Z' });
  });

  test('escada de raridade', () => {
    expect(rules.RARITY_LADDER).toEqual(['Consumer Grade', 'Industrial Grade', 'Mil-Spec Grade', 'Restricted', 'Classified', 'Covert']);
    expect(rules.nextRarity('Consumer Grade')).toBe('Industrial Grade');
    expect(rules.nextRarity('Classified')).toBe('Covert');
    expect(rules.nextRarity('Covert')).toBeNull();
    expect(rules.nextRarity('Contraband')).toBeNull();
  });
});
