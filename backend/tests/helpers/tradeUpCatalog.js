'use strict';

// Catálogo de teste do contrato de troca (Etapa 16): skins com raridade, coleções e caixas (não é arquivo de teste).
const CatalogItem = require('../../src/models/CatalogItem');
const CatalogItemCollection = require('../../src/models/CatalogItemCollection');
const { normalizeSearchText } = require('../../src/services/catalog/csgoApiAdapter');

const NOW = new Date('2026-11-01T00:00:00.000Z');

// `collections` e `crates`: [[id, nome]]. Grava o item e os grupos dele.
function addSkin(id, name, {
  rarity, category = 'SKIN', collections = [], crates = [], minFloat = 0, maxFloat = 1, stattrak = true, souvenir = false, phase = null,
} = {}) {
  CatalogItem.upsertMany([{
    id, source: 'SKINS', category, name, nameKey: normalizeSearchText(name), searchText: normalizeSearchText(name), minFloat, maxFloat,
    hasStattrak: stattrak, hasSouvenir: souvenir, phase, rarity,
  }], { now: NOW });
  const entries = [
    ...collections.map(([groupId, groupName]) => ({ catalogId: id, kind: 'COLLECTION', groupId, groupName })),
    ...crates.map(([groupId, groupName]) => ({ catalogId: id, kind: 'CRATE', groupId, groupName })),
  ];
  if (entries.length > 0) CatalogItemCollection.replaceForCatalogIds([id], entries);
}

const COL_A = ['collection-a', 'The A Collection'];
const COL_B = ['collection-b', 'The B Collection'];
const COL_MAP = ['collection-map', 'The Map Collection'];
const CRATE_A = ['crate-a', 'A Case'];
const CRATE_B = ['crate-b', 'B Case'];
const CRATE_PKG = ['crate-pkg', 'Map Souvenir Package'];

const TU = Object.freeze({
  // Coleção A: 1 Consumer, 2 Mil-Spec (entradas), 3 Restricted, 1 Classified, 1 Covert (caixa A)
  A_CG: 'tu-a-cg', A_MS1: 'tu-a-ms1', A_MS2: 'tu-a-ms2', A_R1: 'tu-a-r1', A_R2: 'tu-a-r2', A_R3: 'tu-a-r3', A_CL: 'tu-a-cl', A_CV: 'tu-a-cv',
  // Coleção B: 1 Mil-Spec, 1 Restricted (e mais, por teste), 1 Classified, 1 Covert (caixa B)
  B_MS: 'tu-b-ms', B_R1: 'tu-b-r1', B_CL: 'tu-b-cl', B_CV: 'tu-b-cv',
  // Coleção de mapa (Souvenir): Mil-Spec e Restricted (o grau máximo)
  M_MS: 'tu-m-ms', M_R: 'tu-m-r',
  // Covert que só sai de um pacote de souvenir (sem faca nem luva)
  PKG_CV: 'tu-pkg-cv',
  // Facas e luvas das caixas
  KNIFE_A1: 'tu-knife-a1', KNIFE_A2: 'tu-knife-a2', GLOVE_A: 'tu-glove-a', KNIFE_B: 'tu-knife-b', DOP_P1: 'tu-dop-p1', DOP_P2: 'tu-dop-p2',
  CONTRABAND: 'tu-contraband',
});

function seedTradeUpCatalog() {
  const A = { collections: [COL_A] };
  addSkin(TU.A_CG, 'AAA | Consumer', { ...A, rarity: 'Consumer Grade' });
  addSkin(TU.A_MS1, 'AAA | Mil-Spec One', { ...A, rarity: 'Mil-Spec Grade', maxFloat: 0.5 });
  addSkin(TU.A_MS2, 'AAA | Mil-Spec Two', { ...A, rarity: 'Mil-Spec Grade', maxFloat: 0.5 });
  addSkin(TU.A_R1, 'AAA | Restricted One', { ...A, rarity: 'Restricted', maxFloat: 0.08 });
  addSkin(TU.A_R2, 'AAA | Restricted Two', { ...A, rarity: 'Restricted', maxFloat: 1 });
  addSkin(TU.A_R3, 'AAA | Restricted Three', { ...A, rarity: 'Restricted', maxFloat: 0.7, stattrak: false });
  addSkin(TU.A_CL, 'AAA | Classified', { ...A, rarity: 'Classified' });
  addSkin(TU.A_CV, 'AAA | Covert', { ...A, rarity: 'Covert', crates: [CRATE_A] });
  const B = { collections: [COL_B] };
  addSkin(TU.B_MS, 'BBB | Mil-Spec', { ...B, rarity: 'Mil-Spec Grade', maxFloat: 0.5 });
  addSkin(TU.B_R1, 'BBB | Restricted One', { ...B, rarity: 'Restricted' });
  addSkin(TU.B_CL, 'BBB | Classified', { ...B, rarity: 'Classified' });
  addSkin(TU.B_CV, 'BBB | Covert', { ...B, rarity: 'Covert', crates: [CRATE_B] });
  addSkin(TU.M_MS, 'MAP | Mil-Spec', { collections: [COL_MAP], rarity: 'Mil-Spec Grade', souvenir: true });
  addSkin(TU.M_R, 'MAP | Restricted', { collections: [COL_MAP], rarity: 'Restricted', souvenir: true });
  addSkin(TU.PKG_CV, 'PKG | Covert', { collections: [COL_MAP], rarity: 'Covert', crates: [CRATE_PKG], souvenir: true });
  addSkin(TU.KNIFE_A1, '★ Karambit | Fade', { category: 'FACA', rarity: 'Covert', crates: [CRATE_A], minFloat: 0, maxFloat: 0.08 });
  addSkin(TU.KNIFE_A2, '★ Bayonet | Fade', { category: 'FACA', rarity: 'Covert', crates: [CRATE_A], minFloat: 0, maxFloat: 0.08 });
  addSkin(TU.GLOVE_A, '★ Sport Gloves | Pandora', { category: 'LUVA', rarity: 'Extraordinary', crates: [CRATE_A], stattrak: false, minFloat: 0.06, maxFloat: 0.8 });
  addSkin(TU.KNIFE_B, '★ Falchion Knife | Fade', { category: 'FACA', rarity: 'Covert', crates: [CRATE_B], minFloat: 0, maxFloat: 0.08 });
  addSkin(TU.DOP_P1, '★ Karambit | Doppler', { category: 'FACA', rarity: 'Covert', crates: [CRATE_B], phase: 'Phase 1', minFloat: 0, maxFloat: 0.08 });
  addSkin(TU.DOP_P2, '★ Karambit | Doppler', { category: 'FACA', rarity: 'Covert', crates: [CRATE_B], phase: 'Phase 2', minFloat: 0, maxFloat: 0.08 });
  addSkin(TU.CONTRABAND, 'CCC | Howl', { rarity: 'Contraband', collections: [['collection-c', 'The C Collection']] });
}

module.exports = { TU, COL_A, COL_B, COL_MAP, CRATE_A, CRATE_B, CRATE_PKG, addSkin, seedTradeUpCatalog };
