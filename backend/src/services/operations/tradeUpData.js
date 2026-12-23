'use strict';

// Carga dos dados de um contrato de troca, usada pelo contrato real (`tradeUpService`) e pelo craft (`crafts/craftService`, D442):
// grupos do catálogo, unidades prontas para as regras, membros dos grupos, enfeite dos resultados e pendurado. Só leitura.
const CatalogItemCollection = require('../../models/CatalogItemCollection');
const catalogService = require('../catalogService');
const itemComponentService = require('../itemComponentService');
const rules = require('./tradeUpRules');

const isNil = (v) => v === null || v === undefined;

// Grupos de cada item do catálogo: Map catalogId -> [{ kind, id, name }].
function groupsByCatalogId(catalogIds) {
  const out = new Map();
  for (const row of CatalogItemCollection.findByCatalogIds(catalogIds)) {
    if (!out.has(row.catalogId)) out.set(row.catalogId, []);
    out.get(row.catalogId).push({ kind: row.kind, id: row.groupId, name: row.groupName });
  }
  return out;
}

// Unidades prontas para as regras: item + entrada do catálogo (raridade e faixa de float) + grupos.
function buildUnits(items) {
  const entries = new Map(catalogService.getCatalogItemsByIds(items.map((i) => i.catalogId).filter((id) => !isNil(id))).map((c) => [c.id, c]));
  const groups = groupsByCatalogId([...entries.keys()]);
  return items.map((item) => {
    const entry = isNil(item.catalogId) ? null : entries.get(item.catalogId) ?? null;
    return {
      id: item.id, name: item.name, catalogId: item.catalogId ?? null, category: item.category, variant: item.variant ?? null,
      floatValue: item.floatValue ?? null, exterior: item.exterior ?? null, tradeUnlockAt: item.tradeUnlockAt ?? null, acquiredAt: item.acquiredAt,
      hasCatalog: entry !== null, rarity: entry ? entry.rarity ?? null : null, minFloat: entry ? entry.minFloat : null, maxFloat: entry ? entry.maxFloat : null,
      groups: entry ? groups.get(entry.id) ?? [] : [],
      entry,
    };
  });
}

// Membros dos grupos que as regras vão consultar: as coleções de quem não é Covert e as caixas dos Covert. Map 'KIND:id' -> { name, members }.
function loadPools(units) {
  const collections = new Set();
  const crates = new Set();
  for (const unit of units) {
    const covert = unit.rarity === 'Covert';
    for (const group of unit.groups) {
      if (covert && group.kind === 'CRATE') crates.add(group.id);
      else if (!covert && group.kind === 'COLLECTION') collections.add(group.id);
    }
  }
  const pools = new Map();
  for (const [kind, ids] of [['COLLECTION', collections], ['CRATE', crates]]) {
    if (ids.size === 0) continue;
    for (const row of CatalogItemCollection.findMembers(kind, [...ids])) {
      const key = rules.groupKey(kind, row.groupId);
      if (!pools.has(key)) pools.set(key, { name: row.groupName, members: [] });
      pools.get(key).members.push(row);
    }
  }
  return pools;
}

// Pendurado da unidade (chaveiro ou Sticker Slab): { kind, name } ou nulo.
function hangingOf(rows) {
  const row = rows.find((r) => itemComponentService.isDetachable(r.kind));
  return row ? { kind: row.kind, name: row.name } : null;
}

// Enriquece os resultados com a imagem e o nome no idioma (só exibição).
function decorateOutcomes(outcomes) {
  const ids = outcomes.flatMap((o) => o.catalogIds);
  const views = new Map(catalogService.getCatalogItemsByIds(ids).map((c) => [c.id, c]));
  return outcomes.map((outcome) => {
    const withImage = outcome.catalogIds.map((id) => views.get(id)).find((v) => v && v.imageUrl) ?? views.get(outcome.catalogIds[0]) ?? null;
    return { ...outcome, localizedName: withImage ? withImage.localizedName : null, imageUrl: withImage ? withImage.imageUrl : null };
  });
}

module.exports = { groupsByCatalogId, buildUnits, loadPools, decorateOutcomes, hangingOf };
