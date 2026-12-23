'use strict';

// Busca das sugestões de craft com o estoque (D440, D443). Puro e determinístico: sem banco, sem rede, sem relógio (o sorteio usa semente
// fixa). Quem chama entrega as unidades elegíveis e a função que avalia um conjunto delas; aqui só se escolhe o que avaliar e como ordenar.
// - Grupo com poucas combinações (cabem na parte dele do orçamento): todas são avaliadas, e a melhor é a melhor de verdade.
// - Senão: sementes (grupo, uma coleção, várias coleções, pares) e busca local, trocando por qualquer unidade livre do grupo.
const {
  CRAFT_SUGGESTION_MAX_SIMULATIONS, CRAFT_SUGGESTION_SEED_SHARE, CRAFT_SUGGESTION_RANDOM_SEEDS, CRAFT_SUGGESTION_MAX_COLLECTIONS,
  CRAFT_SUGGESTION_REFINE_SIMULATIONS, CRAFT_SUGGESTION_ALL_SWAPS_UNITS, CRAFT_SUGGESTION_MAX_RESULTS, CRAFT_SUGGESTION_MAX_PENDING,
  CRAFT_SUGGESTION_QUEUE_CANDIDATES, CRAFT_SUGGESTION_NEAR_MISSING,
} = require('../../config/constants');
const { RARITY_LADDER, CONTRACT_KINDS, requiredCountFor } = require('../operations/tradeUpRules');

const isNil = (v) => v === null || v === undefined;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// Nulo vai para o fim; empate, menor id.
const ascending = (pick) => (a, b) => {
  const x = pick(a);
  const y = pick(b);
  if (x !== y) {
    if (isNil(x)) return 1;
    if (isNil(y)) return -1;
    return x - y;
  }
  return a.id - b.id;
};
const cheapOrder = ascending((u) => u.value);
const floatOrder = ascending((u) => u.normalizedFloat);
const ORDERS = [cheapOrder, floatOrder];

function compareIds(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

// --- Grupos -------------------------------------------------------------------------------------

// Grupos por raridade e StatTrak, da raridade mais alta para a mais baixa, com as Ocultas por último.
// `units`: [{ id, rarity, stattrak, collectionKey, value, normalizedFloat }].
function groupUnits(units) {
  const groups = new Map();
  for (const unit of units) {
    const key = `${unit.rarity}|${unit.stattrak ? 1 : 0}`;
    if (!groups.has(key)) {
      const contractKind = unit.rarity === 'Covert' ? CONTRACT_KINDS.COVERT_GOLD : CONTRACT_KINDS.STANDARD;
      groups.set(key, { key, rarity: unit.rarity, stattrak: unit.stattrak, contractKind, required: requiredCountFor(contractKind), units: [] });
    }
    groups.get(key).units.push(unit);
  }
  const rank = (g) => (g.contractKind === CONTRACT_KINDS.COVERT_GOLD ? -1 : RARITY_LADDER.indexOf(g.rarity));
  const list = [...groups.values()].sort((a, b) => rank(b) - rank(a) || Number(a.stattrak) - Number(b.stattrak));
  for (const group of list) group.units.sort((a, b) => a.id - b.id);
  return list;
}

// Grupos a que faltam poucas skins para completar um contrato (E17-Q3), dos mais perto para os mais longe.
function nearMisses(groups) {
  return groups
    .filter((g) => g.units.length > 0 && g.units.length < g.required && g.required - g.units.length <= CRAFT_SUGGESTION_NEAR_MISSING)
    .map((g) => ({
      contractKind: g.contractKind, rarity: g.rarity, stattrak: g.stattrak, have: g.units.length, missing: g.required - g.units.length,
      itemIds: g.units.map((u) => u.id),
    }))
    .sort((a, b) => a.missing - b.missing);
}

// --- Ordens e sorteio ---------------------------------------------------------------------------

// Barata, float baixo e a mistura das duas (soma das posições).
function ordersOf(units) {
  const cheap = [...units].sort(cheapOrder);
  const float = [...units].sort(floatOrder);
  const rank = new Map(cheap.map((u, i) => [u, i]));
  float.forEach((u, i) => rank.set(u, rank.get(u) + i));
  const mixed = [...units].sort((a, b) => rank.get(a) - rank.get(b) || a.id - b.id);
  return [cheap, float, mixed];
}

// Sorteio determinístico (mulberry32), com a semente tirada do texto.
function randomFrom(text) {
  let seed = 0;
  for (const char of text) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) | 0;
  return (limit) => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * limit);
  };
}

function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = random(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Quantas combinações de `k` em `n`, parando em `cap + 1`.
function combinations(n, k, cap) {
  let total = 1;
  for (let i = 1; i <= k; i += 1) {
    total = (total * (n - k + i)) / i;
    if (total > cap) return cap + 1;
  }
  return Math.round(total);
}

function* everySet(list, size, from = 0, picked = []) {
  if (picked.length === size) {
    yield picked;
    return;
  }
  for (let i = from; i <= list.length - (size - picked.length); i += 1) yield* everySet(list, size, i + 1, [...picked, list[i]]);
}

// --- Sementes -----------------------------------------------------------------------------------

// Coleções do grupo com as ordens de cada uma, das que têm mais unidades para as que têm menos (empate: menor id).
function collectionsOf(group) {
  const map = new Map();
  for (const unit of group.units) {
    if (!map.has(unit.collectionKey)) map.set(unit.collectionKey, []);
    map.get(unit.collectionKey).push(unit);
  }
  return [...map.entries()].sort((a, b) => b[1].length - a[1].length || byText(a[0], b[0])).map(([, units]) => ordersOf(units));
}

// Conjuntos de partida, nesta ordem: o grupo inteiro; uma coleção só; várias coleções sorteadas (3 ou mais); pares em todas as divisões.
function* seedsOf(group, groupOrders, collections, random) {
  const { required } = group;
  for (const order of groupOrders) yield order.slice(0, required);
  for (const orders of collections) {
    for (const list of orders) if (list.length >= required) yield list.slice(0, required);
  }
  for (let n = 0; n < CRAFT_SUGGESTION_RANDOM_SEEDS && collections.length > 2; n += 1) {
    // Algumas coleções (3 a todas), na mesma ordem (barata, float ou mistura); completa com elas em rodízio.
    const count = 3 + random(Math.min(collections.length, required) - 2);
    const chosen = shuffle(collections.map((_, i) => i), random).slice(0, count);
    const o = random(3);
    const set = [];
    for (let round = 0; set.length < required; round += 1) {
      let added = false;
      for (const index of chosen) {
        const unit = collections[index][o][round];
        if (!unit || set.length >= required) continue;
        // Pula algumas, para a divisão entre as coleções variar.
        if (random(3) === 0) continue;
        set.push(unit);
        added = true;
      }
      if (!added && chosen.every((index) => round >= collections[index][o].length)) break;
    }
    if (set.length === required) yield set;
  }
  const main = collections.slice(0, CRAFT_SUGGESTION_MAX_COLLECTIONS);
  for (let a = 0; a < main.length; a += 1) {
    for (let b = a + 1; b < main.length; b += 1) {
      for (let k = 1; k < required; k += 1) {
        for (let o = 0; o < 3; o += 1) {
          const first = main[a][o];
          const second = main[b][o];
          if (first.length >= k && second.length >= required - k) yield [...first.slice(0, k), ...second.slice(0, required - k)];
        }
      }
    }
  }
}

// --- Ordem dos candidatos -----------------------------------------------------------------------

const byAdvantage = (a, b) => b.totals.advantageUsdCents - a.totals.advantageUsdCents
  || b.totals.profitChance - a.totals.profitChance || compareIds(a.ids, b.ids);
const byPending = (a, b) => a.missingKeys.length - b.missingKeys.length || a.totals.costUsdCents - b.totals.costUsdCents || compareIds(a.ids, b.ids);

// Só o primeiro (o melhor) de cada grupo + conjunto de coleções (D443).
function bestPerMix(candidates) {
  const seen = new Set();
  return candidates.filter((c) => {
    if (seen.has(c.mix)) return false;
    seen.add(c.mix);
    return true;
  });
}

// Chaves que faltam nos primeiros pendentes, das que servem a mais candidatos para as que servem a menos (empate: a chave).
function priceQueueOf(pending) {
  const byKey = new Map();
  for (const candidate of pending.slice(0, CRAFT_SUGGESTION_QUEUE_CANDIDATES)) {
    for (const target of candidate.missingKeys) {
      if (!byKey.has(target.priceKey)) byKey.set(target.priceKey, { ...target, count: 0 });
      byKey.get(target.priceKey).count += 1;
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || byText(a.priceKey, b.priceKey)).map(({ count, ...target }) => target);
}

// --- Busca --------------------------------------------------------------------------------------

const scoreOf = (candidate) => (candidate.kind === 'PRICED' ? candidate.totals.advantageUsdCents : -Infinity);

// Busca de um grupo grande demais para testar tudo. `run(units)` avalia (e conta); `left()` diz quanto resta da parte do grupo.
function explore(group, run, left) {
  const { required, units } = group;
  const random = randomFrom(`${group.key}#${units.length}`);
  const groupOrders = ordersOf(units);
  const collections = collectionsOf(group);
  const budget = left();
  const seeds = [];
  // Para sem gastar tudo quando o sorteio só repete conjuntos já vistos.
  let repeated = 0;
  for (const seed of seedsOf(group, groupOrders, collections, random)) {
    if (budget - left() >= Math.floor(budget * CRAFT_SUGGESTION_SEED_SHARE)) break;
    seeds.push(run(seed));
  }

  // Quem pode entrar no lugar de uma unidade: num grupo pequeno, qualquer livre; num grande, as primeiras livres de cada ordem, em cada
  // coleção (e no grupo todo).
  const incomingFor = (current) => {
    const used = new Set(current);
    if (units.length <= CRAFT_SUGGESTION_ALL_SWAPS_UNITS) return units.filter((u) => !used.has(u));
    const out = new Set();
    for (const orders of [groupOrders, ...collections]) {
      for (const order of orders) {
        let taken = 0;
        for (const unit of order) {
          if (used.has(unit)) continue;
          out.add(unit);
          taken += 1;
          if (taken === 2) break;
        }
      }
    }
    return [...out];
  };

  // Melhora por troca de uma unidade, aceitando a primeira que aumenta a vantagem; para sem melhora ou no limite por partida.
  const climb = (start) => {
    let current = start;
    const from = left();
    for (let improved = true; improved;) {
      improved = false;
      const set = current.units;
      const moves = [];
      for (const incoming of incomingFor(set)) for (let i = 0; i < set.length; i += 1) moves.push([i, incoming]);
      for (const [i, incoming] of shuffle(moves, random)) {
        if (left() <= 0 || from - left() >= CRAFT_SUGGESTION_REFINE_SIMULATIONS) return current;
        const next = run(set.map((u, n) => (n === i ? incoming : u)));
        if (scoreOf(next) > scoreOf(current)) {
          current = next;
          improved = true;
          break;
        }
      }
    }
    return current;
  };

  // Partidas: a melhor semente de cada conjunto de coleções.
  const starts = bestPerMix(seeds.filter((c) => c.kind === 'PRICED').sort(byAdvantage));
  if (starts.length === 0) return;
  let best = null;
  const keep = (candidate) => {
    if (best === null || scoreOf(candidate) > scoreOf(best)) best = candidate;
  };
  for (const start of starts.slice(0, 4)) {
    if (left() <= 0) return;
    keep(climb(start));
  }
  // O que sobra: mexe em 2 ou 3 unidades da melhor (ou parte de outra semente) e melhora de novo.
  for (let turn = 0; left() > 0 && repeated < 50; turn += 1) {
    const before = left();
    let start;
    if (turn % 4 === 3 && turn / 4 + 4 < starts.length) start = starts[Math.floor(turn / 4) + 4];
    else {
      const set = [...best.units];
      for (let n = 2 + random(2); n > 0; n -= 1) {
        const free = units.filter((u) => !set.includes(u));
        if (free.length === 0) break;
        set[random(set.length)] = free[random(free.length)];
      }
      start = run(set);
    }
    if (left() > 0) keep(climb(start));
    repeated = before === left() ? repeated + 1 : 0;
  }
}

// `evaluate(units, group)` -> { kind: 'PRICED'|'PENDING'|'UNPRICEABLE', totals, missingKeys, ... } (os demais campos voltam junto).
// Devolve { suggestions, pending, queue, unpriceableCount, truncated, simulations }.
function search(groups, evaluate) {
  const byIds = new Map();
  let simulations = 0;
  // Verdadeiro se algum grupo não teve todas as combinações avaliadas.
  let truncated = false;

  // Candidato do conjunto (avaliado uma vez só; o repetido não gasta simulação).
  const candidateOf = (units, group) => {
    const sorted = [...units].sort((a, b) => a.id - b.id);
    const ids = sorted.map((u) => u.id);
    const key = ids.join('-');
    let found = byIds.get(key);
    if (found) return found;
    simulations += 1;
    const mix = `${group.key}#${[...new Set(sorted.map((u) => u.collectionKey))].sort().join(',')}`;
    found = { ...evaluate(sorted, group), ids, units: sorted, group, mix };
    byIds.set(key, found);
    return found;
  };

  // Os grupos com menos combinações primeiro: o que eles não usam passa para os maiores.
  const playable = groups
    .filter((g) => g.units.length >= g.required)
    .map((group) => ({ group, sets: combinations(group.units.length, group.required, CRAFT_SUGGESTION_MAX_SIMULATIONS) }))
    .sort((a, b) => a.sets - b.sets);
  playable.forEach(({ group, sets }, index) => {
    const share = Math.floor((CRAFT_SUGGESTION_MAX_SIMULATIONS - simulations) / (playable.length - index));
    if (sets <= share) {
      for (const set of everySet(group.units, group.required)) candidateOf(set, group);
      return;
    }
    truncated = true;
    const limit = simulations + share;
    explore(group, (set) => candidateOf(set, group), () => limit - simulations);
  });

  // Empates entre grupos não dependem da ordem em que foram explorados (o desempate final são os ids).
  const all = [...byIds.values()];
  const suggestions = bestPerMix(all.filter((c) => c.kind === 'PRICED').sort(byAdvantage))
    .filter((c) => c.totals.advantageUsdCents > 0)
    .slice(0, CRAFT_SUGGESTION_MAX_RESULTS);
  const pending = bestPerMix(all.filter((c) => c.kind === 'PENDING').sort(byPending));
  return {
    suggestions,
    pending: pending.slice(0, CRAFT_SUGGESTION_MAX_PENDING),
    queue: priceQueueOf(pending),
    unpriceableCount: all.filter((c) => c.kind === 'UNPRICEABLE').length,
    truncated,
    simulations,
  };
}

module.exports = { groupUnits, nearMisses, search };
