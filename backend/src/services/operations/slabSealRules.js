'use strict';

// Regras puras de "Selar no Sticker Slab" (D402, D403; 2.2.3, Revisão 39). Sem banco: recebem a unidade e a entrada do catálogo.
const itemComponentService = require('../itemComponentService');

const isNil = (v) => v === null || v === undefined;

// Nome fixo da unidade que representa o slab vazio pago (D402). Não começa com "Sticker Slab | ", então nunca é tomado por um slab selado.
const EMPTY_SLAB_NAME = 'Sticker Slab';
const STICKER_PREFIX = 'Sticker | ';
const { SLAB_PREFIX } = itemComponentService;

// Nome gravado do slab gerado para a entrada do catálogo ("Sticker Slab | X"), ou null se a entrada não é um sticker do catálogo.
function slabNameFor(entry) {
  if (!entry || entry.category !== 'STICKER' || typeof entry.name !== 'string' || !entry.name.startsWith(STICKER_PREFIX)) return null;
  return itemComponentService.buildName('STICKER_SLAB', entry.name);
}

// O sticker pode ser selado? Só olha categoria, catálogo e nome (o estado da unidade é conferido pelo service).
// `reason`: CATEGORY | CATALOG_REQUIRED | NAME_NOT_SUPPORTED. `findExactMatch` (opcional): confere que o nome do slab volta, pelo
// reconhecimento do "Aplicar do estoque", para a mesma entrada do catálogo; sem ele só se confere a forma do nome.
function sealEligibility(item, { catalogEntry = null, findExactMatch = null } = {}) {
  if (item.category !== 'STICKER') return { allowed: false, reason: 'CATEGORY' };
  if (isNil(item.catalogId)) return { allowed: false, reason: 'CATALOG_REQUIRED' };
  const slabName = slabNameFor(catalogEntry);
  if (!slabName || catalogEntry.id !== item.catalogId) return { allowed: false, reason: 'NAME_NOT_SUPPORTED' };
  if (typeof findExactMatch === 'function') {
    const back = findExactMatch({ name: `${STICKER_PREFIX}${slabName.slice(SLAB_PREFIX.length)}`, category: 'STICKER' });
    if (!back || back.id !== catalogEntry.id) return { allowed: false, reason: 'NAME_NOT_SUPPORTED' };
  }
  return { allowed: true, reason: null };
}

// Campo `slabSeal` da visão do item (D403): nulo fora de STICKER em estoque; senão `{ allowed: true }` ou `{ allowed: false, reason }`.
function slabSealView(item, catalogEntry, { findExactMatch = null } = {}) {
  if (item.status !== 'EM_ESTOQUE' || item.category !== 'STICKER') return null;
  const verdict = sealEligibility(item, { catalogEntry, findExactMatch });
  return verdict.allowed ? { allowed: true } : { allowed: false, reason: verdict.reason };
}

module.exports = { EMPTY_SLAB_NAME, slabNameFor, sealEligibility, slabSealView };
