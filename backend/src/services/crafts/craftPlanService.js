'use strict';

// Crafts salvos (D441, D442; 2.2.4). Guarda as escolhas e recalcula tudo com os valores de hoje ao abrir ou listar. Craft salvo não é
// lançamento: nada aqui altera itens, operações, saldos nem preços.
const CraftPlan = require('../../models/CraftPlan');
const Item = require('../../models/Item');
const Store = require('../../models/Store');
const { runInTransaction } = require('../../models/modelHelpers');
const { NotFoundError } = require('../../errors/AppError');
const catalogService = require('../catalogService');
const craftService = require('./craftService');

const isNil = (v) => v === null || v === undefined;

function loadPlan(id) {
  const plan = CraftPlan.findById(id);
  if (!plan) throw new NotFoundError('Craft não encontrado.', 'CRAFT_NOT_FOUND');
  return plan;
}

// --- Gravação -----------------------------------------------------------------------------------

const priceColumns = (price) => ({ priceCents: price ? price.cents : null, priceCurrency: price ? price.currency : null });

// Linhas das entradas: `STOCK` guarda o retrato da unidade no momento (usado só quando ela não existe mais).
function inputRows(draft) {
  const items = Item.findByIds(draft.inputs.filter((i) => i.source === 'STOCK' && !isNil(i.itemId)).map((i) => i.itemId));
  const entries = new Map(
    catalogService.getCatalogItemsByIds(draft.inputs.filter((i) => i.source === 'CATALOG').map((i) => i.catalogId)).map((c) => [c.id, c])
  );
  const stores = new Map(Store.findAll().map((s) => [s.id, s]));
  return draft.inputs.map((input, position) => {
    const storeId = input.price?.storeId ?? null;
    const common = {
      position, source: input.source, ...priceColumns(input.price), storeId, storeName: storeId === null ? null : stores.get(storeId).name,
    };
    if (input.source === 'CATALOG') {
      return {
        ...common, itemId: null, catalogId: input.catalogId, name: entries.get(input.catalogId)?.name ?? input.catalogId,
        variant: input.variant ?? 'NORMAL', floatValue: input.floatValue ?? null,
      };
    }
    const item = isNil(input.itemId) ? null : items.get(input.itemId) ?? null;
    const snapshot = item ? { name: item.name, variant: item.variant ?? null, floatValue: item.floatValue ?? null } : craftService.sentSnapshot(input);
    snapshot.name ??= `#${input.itemId}`;
    return { ...common, itemId: item ? item.id : null, catalogId: item?.catalogId ?? null, ...snapshot };
  });
}

// Preços e lojas por resultado. Repetidas (mesma skin, exterior e StatTrak): só a primeira, que é a que a conta usa.
function outcomeRows(draft) {
  const stores = new Map(Store.findAll().map((s) => [s.id, s]));
  const rows = new Map();
  for (const entry of draft.outcomePrices ?? []) {
    const exterior = entry.exterior ?? '';
    const key = JSON.stringify([entry.catalogId, exterior, entry.stattrak]);
    if (rows.has(key)) continue;
    const storeId = entry.storeId ?? null;
    rows.set(key, {
      catalogId: entry.catalogId, exterior, stattrak: entry.stattrak, ...priceColumns(entry.price), storeId,
      storeName: storeId === null ? null : stores.get(storeId).name,
    });
  }
  return [...rows.values()];
}

// --- Leitura ------------------------------------------------------------------------------------

const priceOfRow = (row) => (row.priceCents === null ? null : { cents: row.priceCents, currency: row.priceCurrency });

function draftInput(row) {
  const price = priceOfRow(row);
  const withStore = price && { price: { ...price, storeId: row.storeId } };
  if (row.source === 'CATALOG') {
    return { source: 'CATALOG', catalogId: row.catalogId, floatValue: row.floatValue, variant: row.variant, ...withStore };
  }
  const snapshot = row.itemId === null ? { name: row.name, variant: row.variant, floatValue: row.floatValue } : null;
  return { source: 'STOCK', itemId: row.itemId, ...snapshot, ...withStore };
}

// O `CraftDraft` como foi salvo.
function draftOf(plan) {
  return {
    saleStoreId: plan.saleStoreId,
    inputs: CraftPlan.listInputs(plan.id).map(draftInput),
    outcomePrices: CraftPlan.listOutcomes(plan.id).map((row) => ({
      catalogId: row.catalogId, exterior: row.exterior === '' ? null : row.exterior, stattrak: row.stattrak, price: priceOfRow(row),
      storeId: row.storeId,
    })),
  };
}

function view(plan, { now }) {
  const craft = draftOf(plan);
  // Lojas excluídas depois de salvar (a de venda, a de "onde achou" e a de um resultado): o id vira nulo e o nome fica na linha.
  const lost = [
    ...(plan.saleStoreId === null && plan.saleStoreName !== null ? [plan.saleStoreName] : []),
    ...[...CraftPlan.listInputs(plan.id), ...CraftPlan.listOutcomes(plan.id)]
      .filter((row) => row.storeId === null && row.storeName !== null)
      .map((row) => row.storeName),
  ];
  return {
    id: plan.id, name: plan.name, createdAt: plan.createdAt, updatedAt: plan.updatedAt, craft, lostStoreNames: [...new Set(lost)],
    evaluation: craftService.evaluate(craft, { now }),
  };
}

// --- Operações ----------------------------------------------------------------------------------

function list({ now = new Date() } = {}) {
  const shared = craftService.loadShared();
  return {
    crafts: CraftPlan.findAll().map((plan) => {
      const craft = draftOf(plan);
      const evaluation = craftService.evaluate(craft, { now, shared });
      return {
        id: plan.id, name: plan.name, createdAt: plan.createdAt, updatedAt: plan.updatedAt, inputCount: craft.inputs.length,
        unavailableCount: evaluation.inputs.filter((i) => i.unavailable !== null).length, status: evaluation.status, totals: evaluation.totals,
      };
    }),
  };
}

const get = (id, { now = new Date() } = {}) => view(loadPlan(id), { now });

// Avaliar antes de gravar recusa o que o `evaluate` recusa (loja, float que falta); craft bloqueado ou incompleto é salvo.
function save(id, { name, craft }, { now }) {
  return runInTransaction(() => {
    craftService.evaluate(craft, { now });
    const saleStoreId = craft.saleStoreId ?? null;
    const data = { name: name.trim(), saleStoreId, saleStoreName: saleStoreId === null ? null : Store.findById(saleStoreId).name };
    let planId = id;
    if (planId === null) planId = CraftPlan.create(data, { now });
    else CraftPlan.update(planId, data, { now });
    CraftPlan.replaceChildren(planId, { inputs: inputRows(craft), outcomes: outcomeRows(craft) });
    return view(CraftPlan.findById(planId), { now });
  });
}

const create = (input, { now = new Date() } = {}) => save(null, input, { now });

const replace = (id, input, { now = new Date() } = {}) => save(loadPlan(id).id, input, { now });

function remove(id) {
  loadPlan(id);
  CraftPlan.remove(id);
  return { id };
}

module.exports = { list, get, create, replace, remove };
