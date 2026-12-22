'use strict';

// Regras puras do contrato de troca (Etapa 16, D413, D415; 2.2.3). Sem banco e sem relógio: tudo o que depende de dados chega pronto
// (as unidades já com a entrada do catálogo e os grupos, e os membros de cada grupo em `poolsByGroup`) e a data do contrato vem em
// `contractAt`.
//
// Contrato comum: 10 skins `SKIN` da MESMA raridade (Consumer a Classified) -> uma skin da raridade seguinte, das coleções das entradas.
// Contrato de Secretos: 5 skins `Covert` de caixa -> uma faca ou luva das caixas (com faca ou luva) das entradas.
// Variante: StatTrak nunca se mistura com normal nem com Souvenir; Souvenir entra só no contrato comum; o resultado nunca é Souvenir.
// Chance: cada entrada é um voto igual para a sua coleção (ou caixa); a chance do resultado é (votos da coleção ÷ total) ÷ nº de
// resultados possíveis nela. Float previsto: média dos floats normalizados de cada entrada projetada na faixa da saída.
const { deriveExterior } = require('../itemAttributesService');

const isNil = (v) => v === null || v === undefined;

const RARITY_LADDER = Object.freeze(['Consumer Grade', 'Industrial Grade', 'Mil-Spec Grade', 'Restricted', 'Classified', 'Covert']);
const COVERT = 'Covert';
const STANDARD_COUNT = 10;
const GOLD_COUNT = 5;
const CONTRACT_KINDS = Object.freeze({ STANDARD: 'STANDARD', COVERT_GOLD: 'COVERT_GOLD' });

const groupKey = (kind, id) => `${kind}:${id}`;

// Raridade seguinte da escada, ou nulo (a última, ou fora da escada). `Contraband`, facas e luvas não estão na escada.
function nextRarity(rarity) {
  const index = RARITY_LADDER.indexOf(rarity);
  return index < 0 || index === RARITY_LADDER.length - 1 ? null : RARITY_LADDER[index + 1];
}

const requiredCountFor = (kind) => (kind === CONTRACT_KINDS.COVERT_GOLD ? GOLD_COUNT : STANDARD_COUNT);

// Float normalizado da entrada em [0, 1]: (float - min) / (max - min) da faixa do catálogo; `max = min` conta 0. Sem float ou sem faixa: nulo.
function normalizeFloat(floatValue, minFloat, maxFloat) {
  if ([floatValue, minFloat, maxFloat].some((v) => isNil(v) || typeof v !== 'number' || !Number.isFinite(v))) return null;
  if (maxFloat <= minFloat) return 0;
  return Math.min(1, Math.max(0, (floatValue - minFloat) / (maxFloat - minFloat)));
}

// Arredonda a 12 casas para tirar o ruído de ponto flutuante (ex.: 10 × 0,15 / 10 = 0,14999999999999997 viraria MW em vez de FT).
const roundFloat = (value) => Math.round(value * 1e12) / 1e12;

// Média simples dos floats normalizados; nula se não há entradas ou se alguma não tem float ou faixa (E16-Q9).
function averageNormalizedFloat(units) {
  if (units.length === 0) return null;
  let sum = 0;
  for (const unit of units) {
    const normalized = normalizeFloat(unit.floatValue, unit.minFloat, unit.maxFloat);
    if (normalized === null) return null;
    sum += normalized;
  }
  return roundFloat(sum / units.length);
}

// Float previsto da saída: média x (max - min) + min. Sem média ou sem faixa: nulo.
function predictFloat(averageNormalized, minFloat, maxFloat) {
  if (isNil(averageNormalized) || isNil(minFloat) || isNil(maxFloat)) return null;
  return roundFloat(averageNormalized * (maxFloat - minFloat) + minFloat);
}

// Problema da própria unidade, independente das outras: { reason, ...extra } ou nulo. `unit`: { id, category, hasCatalog, rarity, variant,
// tradeUnlockAt }. O trade lock vale na data do contrato; a liberação exatamente nela é aceita (2.3: agora >= liberação é liberado).
function unitIssue(unit, { contractAt }) {
  if (unit.category !== 'SKIN') return { reason: 'CATEGORY_NOT_ALLOWED' };
  if (!unit.hasCatalog) return { reason: 'CATALOG_REQUIRED' };
  if (isNil(unit.variant)) return { reason: 'VARIANT_NOT_INFORMED' };
  if (!RARITY_LADDER.includes(unit.rarity)) return { reason: 'RARITY_NOT_ALLOWED' };
  if (!isNil(unit.tradeUnlockAt) && Date.parse(unit.tradeUnlockAt) > contractAt.getTime()) {
    return { reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: unit.tradeUnlockAt };
  }
  return null;
}

// Tipo do contrato, raridade e StatTrak a partir das entradas sem problema próprio: { kind, requiredCount, rarity, stattrak, errors }.
function shapeOf(units) {
  const errors = [];
  const rarities = [...new Set(units.map((u) => u.rarity))];
  const stattrakCount = units.filter((u) => u.variant === 'STATTRAK').length;
  if (stattrakCount > 0 && stattrakCount < units.length) errors.push({ reason: 'MIXED_STATTRAK' });
  if (rarities.length > 1) {
    errors.unshift({ reason: 'MIXED_RARITY' });
    return { kind: null, requiredCount: null, rarity: null, stattrak: stattrakCount === units.length, errors };
  }
  const rarity = rarities.length === 1 ? rarities[0] : null;
  const kind = rarity === null ? null : rarity === COVERT ? CONTRACT_KINDS.COVERT_GOLD : CONTRACT_KINDS.STANDARD;
  return { kind, requiredCount: kind === null ? null : requiredCountFor(kind), rarity, stattrak: units.length > 0 && stattrakCount === units.length, errors };
}

// Uma caixa serve ao contrato de Secretos se tem faca ou luva (os pacotes de souvenir também são `CRATE`, mas não têm).
const crateHasKnifeOrGlove = (pool) => Boolean(pool) && pool.members.some((m) => m.category === 'FACA' || m.category === 'LUVA');

// Itens do grupo que podem sair do contrato (por variante): comum = skins da raridade seguinte; Secretos = facas e luvas (só facas se StatTrak).
function possibleResults(members, { kind, rarity, stattrak }) {
  if (kind === CONTRACT_KINDS.COVERT_GOLD) {
    return members.filter((m) => (m.category === 'FACA' || (m.category === 'LUVA' && !stattrak)) && (!stattrak || m.hasStattrak));
  }
  const next = nextRarity(rarity);
  return members.filter((m) => m.category === 'SKIN' && m.rarity === next && (!stattrak || m.hasStattrak));
}

// Grupos da entrada que valem para o contrato e os resultados possíveis deles: { groups, results } (`results`: itens do catálogo, com repetição
// entre grupos). `groups`: [{ kind, id, name }] da unidade.
function poolOfUnit(unit, shape, poolsByGroup) {
  const wanted = shape.kind === CONTRACT_KINDS.COVERT_GOLD ? 'CRATE' : 'COLLECTION';
  const groups = unit.groups.filter((g) => g.kind === wanted && (wanted === 'COLLECTION' || crateHasKnifeOrGlove(poolsByGroup.get(groupKey(g.kind, g.id)))));
  const results = [];
  for (const group of groups) {
    const pool = poolsByGroup.get(groupKey(group.kind, group.id));
    if (pool) results.push(...possibleResults(pool.members, shape));
  }
  return { groups, results };
}

// Problema da entrada diante do contrato (grupos e resultados), ou nulo.
function groupIssue(unit, shape, poolsByGroup) {
  const gold = shape.kind === CONTRACT_KINDS.COVERT_GOLD;
  if (gold && unit.variant === 'SOUVENIR') return { reason: 'SOUVENIR_NOT_ALLOWED' };
  const { groups, results } = poolOfUnit(unit, shape, poolsByGroup);
  if (groups.length === 0) return { reason: gold ? 'NO_KNIFE_CRATE' : 'NO_COLLECTION' };
  if (results.length === 0) return { reason: 'NO_HIGHER_RARITY' };
  return null;
}

// Uma unidade sozinha pode entrar em algum contrato? Usado na lista de candidatas: { eligible, reason, tradeUnlockAt? }.
function unitEligibility(unit, { contractAt, poolsByGroup }) {
  const issue = unitIssue(unit, { contractAt });
  if (issue) return { eligible: false, ...issue };
  const shape = shapeOf([unit]);
  const group = groupIssue(unit, shape, poolsByGroup);
  return group ? { eligible: false, ...group } : { eligible: true, reason: null };
}

// Chave do resultado: o mesmo nome base (as fases do Doppler viram uma linha só).
const outcomeKey = (entry) => `${entry.category}|${entry.name}`;

// Simulação do contrato. `units`: as entradas (1 a N); `complete`: o registro exige a quantidade exata (a prévia aceita menos entradas).
// Devolve { contractKind, requiredCount, complete, rarity, resultRarity, stattrak, averageNormalizedFloat, outcomes, groups, errors, warnings }.
// Só há `outcomes` se não houver erro; com menos entradas que o exigido, as chances são sobre as entradas já postas (prévia).
function simulate(units, { contractAt, poolsByGroup, complete = false }) {
  const errors = [];
  const valid = [];
  for (const unit of units) {
    const issue = unitIssue(unit, { contractAt });
    if (issue) errors.push({ ...issue, itemId: unit.id });
    else valid.push(unit);
  }
  const shape = shapeOf(valid);
  errors.push(...shape.errors);

  const pools = new Map();
  if (shape.kind !== null) {
    for (const unit of valid) {
      const issue = groupIssue(unit, shape, poolsByGroup);
      if (issue) errors.push({ ...issue, itemId: unit.id });
      else pools.set(unit.id, poolOfUnit(unit, shape, poolsByGroup));
    }
  }

  const given = units.length;
  if (given === 0 && complete) errors.push({ reason: 'COUNT', required: shape.requiredCount, given });
  else if (shape.requiredCount !== null && (given > shape.requiredCount || (complete && given < shape.requiredCount))) {
    errors.push({ reason: 'COUNT', required: shape.requiredCount, given });
  }

  const average = averageNormalizedFloat(units);
  const warnings = [];
  const ambiguous = [...pools.entries()].filter(([, pool]) => pool.groups.length > 1).map(([id]) => id);
  if (ambiguous.length > 0) warnings.push({ type: 'AMBIGUOUS_GROUP', itemIds: ambiguous });
  if (average === null && given > 0) {
    warnings.push({ type: 'FLOAT_UNAVAILABLE', itemIds: units.filter((u) => normalizeFloat(u.floatValue, u.minFloat, u.maxFloat) === null).map((u) => u.id) });
  }

  const blocked = errors.length > 0;
  const outcomes = blocked ? [] : buildOutcomes(valid, pools, average);
  return {
    contractKind: shape.kind,
    requiredCount: shape.requiredCount,
    complete: shape.requiredCount !== null && given === shape.requiredCount && !blocked,
    rarity: shape.rarity,
    resultRarity: shape.kind === CONTRACT_KINDS.STANDARD ? nextRarity(shape.rarity) : null,
    stattrak: shape.stattrak,
    averageNormalizedFloat: average,
    outcomes,
    groups: blocked ? [] : buildGroups(valid, pools),
    errors,
    warnings,
  };
}

// Resultados com a chance e o float previsto. O voto de cada entrada (1 ÷ total) divide-se igualmente entre os resultados da união dos
// grupos dela; somar os pesos antes de dividir pelo total evita ruído de ponto flutuante (3 entradas de 3 saídas = exatamente 10 %).
function buildOutcomes(units, pools, average) {
  const total = units.length;
  const weight = new Map();
  const rows = new Map();
  for (const unit of units) {
    const keys = new Map();
    for (const entry of pools.get(unit.id).results) {
      const key = outcomeKey(entry);
      keys.set(key, true);
      if (!rows.has(key)) rows.set(key, new Map());
      rows.get(key).set(entry.catalogId, entry);
    }
    for (const key of keys.keys()) weight.set(key, (weight.get(key) ?? 0) + 1 / keys.size);
  }
  const outcomes = [];
  for (const [key, byId] of rows) {
    const entries = [...byId.values()].sort((a, b) => (a.catalogId < b.catalogId ? -1 : a.catalogId > b.catalogId ? 1 : 0));
    const first = entries[0];
    const predictedFloat = predictFloat(average, first.minFloat, first.maxFloat);
    outcomes.push({
      catalogIds: entries.map((e) => e.catalogId),
      name: first.name,
      category: first.category,
      rarity: first.rarity,
      phases: entries.map((e) => e.phase).filter((p) => !isNil(p)),
      probability: weight.get(key) / total,
      minFloat: first.minFloat ?? null,
      maxFloat: first.maxFloat ?? null,
      predictedFloat,
      predictedExterior: predictedFloat === null ? null : deriveExterior(Math.min(1, Math.max(0, predictedFloat))),
    });
  }
  return outcomes.sort((a, b) => b.probability - a.probability || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// Resumo por coleção (ou caixa): só as entradas com um grupo só (as ambíguas têm o aviso). { kind, id, name, inputCount, probability, outcomeCount }.
function buildGroups(units, pools) {
  const total = units.length;
  const byKey = new Map();
  for (const unit of units) {
    const pool = pools.get(unit.id);
    if (pool.groups.length !== 1) continue;
    const [group] = pool.groups;
    const key = groupKey(group.kind, group.id);
    if (!byKey.has(key)) byKey.set(key, { kind: group.kind, id: group.id, name: group.name, inputCount: 0, outcomeCount: new Set(pool.results.map(outcomeKey)).size });
    byKey.get(key).inputCount += 1;
  }
  return [...byKey.values()].map((g) => ({ ...g, probability: g.inputCount / total })).sort((a, b) => b.inputCount - a.inputCount || (a.name < b.name ? -1 : 1));
}

module.exports = {
  RARITY_LADDER, STANDARD_COUNT, GOLD_COUNT, CONTRACT_KINDS, groupKey, nextRarity, requiredCountFor, normalizeFloat, averageNormalizedFloat,
  predictFloat, unitIssue, shapeOf, unitEligibility, simulate, outcomeKey, crateHasKnifeOrGlove,
};
