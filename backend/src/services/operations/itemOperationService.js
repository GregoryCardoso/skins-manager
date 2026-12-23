'use strict';

// Fachada das operações de unidades (D362 item 10): aplica, remove para sempre, desfaz e lista, devolvendo as visões da API. A regra
// fica em `componentApplicationService` e `operationUndoService`; aqui só se monta a resposta (as visões de item vêm do itemService).
const Item = require('../../models/Item');
const ItemComponent = require('../../models/ItemComponent');
const ItemOperation = require('../../models/ItemOperation');
const { NotFoundError } = require('../../errors/AppError');
const itemService = require('../itemService');
const catalogService = require('../catalogService');
const applicationService = require('./componentApplicationService');
const undoService = require('./operationUndoService');
const operationContext = require('./operationContext');
const openingService = require('./openingService');
const detachService = require('./detachService');
const souvenirConversionService = require('./souvenirConversionService');
const slabSealService = require('./slabSealService');
const slabUnsealService = require('./slabUnsealService');

const componentRowsOf = (itemId) => ItemComponent.listByItemIds([itemId]).get(itemId) ?? [];

function operationView(operation) {
  return {
    id: operation.id,
    kind: operation.kind,
    outcome: operation.outcome,
    occurredAt: operation.occurredAt,
    undoneAt: operation.undoneAt ?? null,
    note: operation.note ?? null,
  };
}

function applyComponent(targetId, body, ctx = {}) {
  const { operation } = applicationService.applyFromStock({ ...body, targetId }, ctx);
  return { operation: operationView(operation), item: itemService.getItem(targetId, ctx) };
}

function scrapeComponent(targetId, componentId, body, ctx = {}) {
  const { operation } = applicationService.scrapeOff({ targetId, componentId, occurredAt: body.occurredAt ?? null }, ctx);
  return { operation: operationView(operation), item: itemService.getItem(targetId, ctx) };
}

function undo(operationId, ctx = {}) {
  const { operation, itemIds, removedItemIds = [] } = undoService.undoOperation(operationId, ctx);
  return { operation: operationView(operation), items: itemIds.map((id) => itemService.getItem(id, ctx)), removedItemIds };
}

// Abrir caixa, cápsula, pacote ou terminal (D363 item 9).
function openContainer(containerId, body, ctx = {}) {
  const { operation, generatedItem, consumedIds } = openingService.openContainer({ ...body, containerId }, ctx);
  return {
    operation: operationView(operation),
    generatedItem: generatedItem ? itemService.getItem(generatedItem.id, ctx) : null,
    consumedItemIds: consumedIds,
  };
}

function openOptions(containerId, ctx = {}) {
  return openingService.getOpenOptions(containerId, ctx);
}

// Separar o chaveiro ou o Sticker Slab da arma (D366): prévia (só leitura) e a operação.
function detachPreview(itemId, componentId, query = {}, ctx = {}) {
  return detachService.previewDetach({ itemId, componentId, hangingShareBp: query.hangingShareBp ?? null }, ctx);
}

function detachComponent(itemId, componentId, body, ctx = {}) {
  const { operation, detachedItem } = detachService.detachComponent({ ...body, itemId, componentId }, ctx);
  return { operation: operationView(operation), item: itemService.getItem(itemId, ctx), detachedItem: itemService.getItem(detachedItem.id, ctx) };
}

// Converter em lembrança (D397): prévia (só leitura) e a operação.
function souvenirOptions(itemId, ctx = {}) {
  return souvenirConversionService.getOptions(itemId, ctx);
}

function convertToSouvenir(itemId, body, ctx = {}) {
  const { operation, tokenItemId } = souvenirConversionService.convert({ ...body, itemId }, ctx);
  return { operation: operationView(operation), item: itemService.getItem(itemId, ctx), tokenItemId };
}

// Selar no Sticker Slab (D406): prévia (só leitura) e a operação.
function slabSealOptions(itemId, ctx = {}) {
  return slabSealService.getOptions(itemId, ctx);
}

function sealSlab(itemId, body, ctx = {}) {
  const { operation, slab, stickerItemId, emptySlabItemId } = slabSealService.seal({ ...body, itemId }, ctx);
  return { operation: operationView(operation), slabItem: itemService.getItem(slab.id, ctx), stickerItemId, emptySlabItemId };
}

// Retirar do slab (D429): prévia (só leitura) e a operação.
function slabUnsealOptions(itemId, ctx = {}) {
  return slabUnsealService.getOptions(itemId, ctx);
}

function unsealSlab(itemId, body, ctx = {}) {
  const { operation, sticker, slabItemId } = slabUnsealService.unseal({ ...body, itemId }, ctx);
  return { operation: operationView(operation), stickerItem: itemService.getItem(sticker.id, ctx), slabItemId };
}

function candidates(targetId, ctx = {}) {
  return applicationService.listCandidates(targetId, ctx);
}

// Aplicação encerrada por uma separação: { operationId, occurredAt }.
function endedByOf(operationId) {
  const ender = ItemOperation.findById(operationId);
  return { operationId, occurredAt: ender ? ender.occurredAt : null };
}

// Detalhe da separação para o histórico: modo, componente, porcentagem e os preços usados (sem valores convertidos).
function detachView(detail) {
  const component = detail.component ?? {};
  return {
    mode: detail.mode ?? null,
    weaponItemId: detail.weaponItemId ?? null,
    component: { kind: component.kind ?? null, name: component.name ?? null, pattern: component.pattern ?? null, source: component.source ?? null },
    share: detail.share ?? null,
    applyOperationId: detail.applyOperationId ?? null,
    returnedItemId: detail.returnedItemId ?? null,
  };
}

// Detalhe da conversão em lembrança para o histórico: valor pago (da unidade de tokens, ou do `undonePayment` depois do desfazer),
// stickers removidos e adicionados (sem valores convertidos).
function souvenirView(detail, itemsById) {
  const tokens = isNilId(detail.tokenItemId) ? null : itemsById.get(detail.tokenItemId) ?? null;
  const payment = tokens
    ? { priceCents: tokens.purchasePriceCents, currency: tokens.purchaseCurrency, fxRate: tokens.fxRateAtPurchase ?? null, storeId: tokens.purchaseStoreId ?? null }
    : detail.undonePayment ?? null;
  const removed = detail.removedComponents ?? [];
  return {
    previousVariant: detail.previous ? detail.previous.variant ?? null : null,
    payment,
    paymentUndone: !tokens && Boolean(detail.undonePayment),
    removedStickers: removed.map((c) => ({ catalogId: c.catalogId ?? null, name: c.name, slot: c.slot ?? null, origin: c.origin ?? null })),
    addedStickers: (detail.addedStickers ?? []).map((c) => ({ catalogId: c.catalogId ?? null, name: c.name, slot: c.slot ?? null })),
    tokenItemId: detail.tokenItemId ?? null,
  };
}
const isNilId = (v) => v === null || v === undefined;

// Detalhe da selagem para o histórico: valor pago pelo slab vazio (da unidade, ou do `undonePayment` depois do desfazer) e os ids (D406).
function sealView(detail, itemsById) {
  const empty = isNilId(detail.emptySlabItemId) ? null : itemsById.get(detail.emptySlabItemId) ?? null;
  const payment = empty
    ? { priceCents: empty.purchasePriceCents, currency: empty.purchaseCurrency, fxRate: empty.fxRateAtPurchase ?? null, storeId: empty.purchaseStoreId ?? null }
    : detail.undonePayment ?? null;
  return {
    stickerItemId: detail.stickerItemId ?? null,
    slabItemId: detail.slabItemId ?? null,
    stickerName: detail.stickerName ?? null,
    payment,
    paymentUndone: !empty && Boolean(detail.undonePayment),
  };
}

// Detalhe do contrato de troca para o histórico (D418): entradas, resultado, chance e float previsto x real (sem valores convertidos).
function tradeUpView(detail, links, itemsById) {
  const itemOf = (id) => itemsById.get(id) ?? null;
  const inputs = links.filter((link) => link.role === 'CONSUMED').map((link) => {
    const item = itemOf(link.itemId);
    return { id: link.itemId, name: item ? item.name : null, floatValue: item ? item.floatValue ?? null : null, variant: item ? item.variant ?? null : null };
  });
  const createdLink = links.find((link) => link.role === 'CREATED');
  const created = createdLink ? itemOf(createdLink.itemId) : null;
  const undone = detail.undoneGenerated ?? null;
  return {
    contractKind: detail.contractKind ?? null,
    rarity: detail.rarity ?? null,
    resultRarity: detail.resultRarity ?? null,
    stattrak: Boolean(detail.stattrak),
    inputCount: inputs.length,
    inputs,
    result: created
      ? { id: created.id, name: created.name, floatValue: created.floatValue ?? null }
      : { id: null, name: undone ? undone.name : null, floatValue: undone ? undone.floatValue ?? null : null },
    averageNormalizedFloat: detail.averageNormalizedFloat ?? null,
    predictedFloat: detail.predictedFloat ?? null,
    resultProbability: detail.resultProbability ?? null,
    resultExpected: detail.resultExpected ?? null,
    outcomeCount: Array.isArray(detail.outcomes) ? detail.outcomes.length : 0,
  };
}

// Histórico das operações do item (D362 item 10): da mais nova para a mais antiga, as desfeitas inclusive.
function listForItem(itemId) {
  if (!Item.findById(itemId)) throw new NotFoundError('Item não encontrado.', 'ITEM_NOT_FOUND');
  const operations = ItemOperation.listByItem(itemId);
  if (operations.length === 0) return [];
  const links = ItemOperation.listLinksByOperationIds(operations.map((op) => op.id));
  const linksByOperation = new Map();
  for (const link of links) {
    if (!linksByOperation.has(link.operationId)) linksByOperation.set(link.operationId, []);
    linksByOperation.get(link.operationId).push(link);
  }
  const itemsById = Item.findByIds(links.map((link) => link.itemId));
  const context = operationContext.loadOperationContext([...itemsById.values()]);
  const localizedByCatalogId = new Map(
    catalogService.getCatalogItemsByIds([...itemsById.values()].map((i) => i.catalogId).filter(Boolean)).map((c) => [c.id, c.localizedName])
  );
  return operations.map((operation) => {
    const own = (linksByOperation.get(operation.id) ?? []).find((link) => link.itemId === itemId);
    const verdict = operationContext.assessUndo(operation, { ...context, componentRowsOf });
    let detail = {};
    try {
      detail = operation.detailJson ? JSON.parse(operation.detailJson) : {};
    } catch (err) {
      detail = {};
    }
    // Perda (terminal recusado, D363): o custo efetivo da unidade consumida, enquanto a operação estiver ativa.
    const lossUsdCents = operation.outcome === 'LOST' && !operation.undoneAt ? context.costIndex.poolOf(operation.id).usdCents : null;
    return {
      ...operationView(operation),
      lossUsdCents,
      endedBy: operation.endedByOperationId ? endedByOf(operation.endedByOperationId) : null,
      detail: operation.kind === 'APPLY_COMPONENT' || operation.kind === 'SCRAPE_OFF' ? null : {
        container: detail.container ?? null, decision: detail.decision ?? null, undoneGenerated: detail.undoneGenerated ?? null,
        detach: operation.kind === 'DETACH_COMPONENT' ? detachView(detail) : null,
        souvenir: operation.kind === 'SOUVENIR_CONVERSION' ? souvenirView(detail, itemsById) : null,
        seal: operation.kind === 'SEAL_SLAB' ? sealView(detail, itemsById) : null,
        tradeUp: operation.kind === 'TRADE_UP' ? tradeUpView(detail, linksByOperation.get(operation.id) ?? [], itemsById) : null,
      },
      role: own ? own.role : null,
      counterparts: (linksByOperation.get(operation.id) ?? [])
        .filter((link) => link.itemId !== itemId)
        .map((link) => {
          const other = itemsById.get(link.itemId);
          return { itemId: link.itemId, name: other ? other.name : null, localizedName: (other && localizedByCatalogId.get(other.catalogId)) || null, role: link.role, status: other ? other.status : null };
        }),
      undoable: verdict.undoable,
      undoBlockedReason: verdict.reason,
    };
  });
}

module.exports = {
  operationView, applyComponent, scrapeComponent, undo, openContainer, openOptions, souvenirOptions, convertToSouvenir, slabSealOptions, sealSlab, slabUnsealOptions, unsealSlab, candidates, listForItem, detachPreview, detachComponent,
};
