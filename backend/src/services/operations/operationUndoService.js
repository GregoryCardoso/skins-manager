'use strict';

// Desfazer uma operação (D355, D362 item 6): correção de um lançamento errado, não um evento do jogo. Só a operação mais recente de
// cada unidade envolvida, enquanto o alvo continuar em estoque. A operação desfeita e seus vínculos ficam no histórico e saem de
// todos os cálculos (o índice de custo só enxerga as ativas).
const Item = require('../../models/Item');
const ItemComponent = require('../../models/ItemComponent');
const ItemOperation = require('../../models/ItemOperation');
const { runInTransaction } = require('../../models/modelHelpers');
const { NotFoundError, ConflictError } = require('../../errors/AppError');
const externalLinkService = require('../externalLinkService');
const operationContext = require('./operationContext');

const componentRowsOf = (itemId) => ItemComponent.listByItemIds([itemId]).get(itemId) ?? [];

// Exclui a unidade criada pela operação (o vínculo CREATED é RESTRICT; operações já desfeitas em que ela participou também a prendem e saem como
// na exclusão comum de item) e os vínculos externos dela. Devolve o id removido.
function removeGeneratedUnit(operation, unit, { now }) {
  ItemOperation.deleteCreatedLink(operation.id, unit.id);
  return purgeUnit(unit, { now });
}

// Exclui a unidade paga e consumida pela operação (tokens, slab vazio): o vínculo CONSUMED dela é RESTRICT. O saldo da loja Steam volta.
function removePaymentUnit(operation, unit, { now }) {
  ItemOperation.deleteLink(operation.id, unit.id);
  return purgeUnit(unit, { now });
}

function purgeUnit(unit, { now }) {
  ItemOperation.deleteUndoneForItem(unit.id);
  externalLinkService.detachOnRemove('ITEM_PURCHASE', unit.id, { now });
  externalLinkService.detachOnRemove('ITEM_SALE', unit.id, { now });
  Item.remove(unit.id);
  return unit.id;
}

// Retrato do pagamento desfeito, para o histórico.
const paymentOf = (unit) => ({
  priceCents: unit.purchasePriceCents, currency: unit.purchaseCurrency, fxRate: unit.fxRateAtPurchase ?? null, storeId: unit.purchaseStoreId ?? null,
});

function undoOperation(operationId, { now = new Date() } = {}) {
  return runInTransaction(() => {
    const operation = ItemOperation.findById(operationId);
    if (!operation) throw new NotFoundError('Operação não encontrada.', 'OPERATION_NOT_FOUND');
    const context = operationContext.loadOperationContext([]);
    const verdict = operationContext.assessUndo(operation, { ...context, componentRowsOf });
    if (!verdict.undoable) {
      if (verdict.reason === 'ALREADY_UNDONE') throw new ConflictError('Esta operação já foi desfeita.', 'OPERATION_ALREADY_UNDONE');
      throw new ConflictError('Esta operação não pode ser desfeita agora.', 'OPERATION_UNDO_BLOCKED', { params: { reason: verdict.reason, ...verdict.params } });
    }
    const links = context.linksByOperation.get(operation.id) ?? [];
    let itemIds = [...new Set(links.map((link) => link.itemId))];
    const removedItemIds = [];
    if (operation.kind === 'APPLY_COMPONENT') {
      ItemComponent.removeByOperation(operation.id);
      // A unidade volta como estava: holding, trade lock e giro não foram tocados na aplicação.
      for (const link of links) if (link.role === 'CONSUMED') Item.update(link.itemId, { status: 'EM_ESTOQUE', consumedAt: null }, { now });
    } else if (operation.kind === 'SCRAPE_OFF') {
      const { component } = JSON.parse(operation.detailJson);
      const target = links.find((link) => link.role === 'TARGET');
      ItemComponent.insertOne(target.itemId, component, { now });
    } else if (operation.kind === 'OPEN_CASE' || operation.kind === 'OPEN_TERMINAL' || operation.kind === 'TRADE_UP' || operation.kind === 'UNSEAL_SLAB') {
      // Abertura (D363 item 6) e contrato de troca (D417): a unidade gerada é excluída (com os componentes, em cascata; no terminal comprado,
      // a compra some e o saldo da loja Steam volta) e as consumidas voltam como estavam. Um retrato da gerada fica no histórico.
      // Retirada do slab (D430): o mesmo caminho, sem pagamento; o sticker gerado é excluído e o slab volta como estava.
      const created = links.find((link) => link.role === 'CREATED');
      let snapshot = null;
      if (created) {
        const generated = Item.findById(created.itemId);
        if (generated) {
          snapshot = {
            name: generated.name, catalogId: generated.catalogId, category: generated.category, acquisitionType: generated.acquisitionType,
            purchasePriceCents: generated.purchasePriceCents, purchaseCurrency: generated.purchaseCurrency,
            ...(operation.kind === 'TRADE_UP' ? { floatValue: generated.floatValue ?? null, variant: generated.variant ?? null } : {}),
            ...(operation.kind === 'UNSEAL_SLAB' ? { tradeUnlockAt: generated.tradeUnlockAt, acquiredAt: generated.acquiredAt } : {}),
          };
          removedItemIds.push(removeGeneratedUnit(operation, generated, { now }));
        }
      }
      const detail = operation.detailJson ? JSON.parse(operation.detailJson) : {};
      ItemOperation.updateDetail(operation.id, JSON.stringify({ ...detail, undoneGenerated: snapshot }));
      for (const link of links) if (link.role === 'CONSUMED') Item.update(link.itemId, { status: 'EM_ESTOQUE', consumedAt: null }, { now });
      itemIds = itemIds.filter((id) => !removedItemIds.includes(id));
    } else if (operation.kind === 'SOUVENIR_CONVERSION') {
      // Conversão em lembrança (D396): a arma volta a ser Normal com os stickers de antes; os tokens pagos são excluídos (o saldo da Steam volta).
      const detail = operation.detailJson ? JSON.parse(operation.detailJson) : {};
      const target = operationContext.weaponLinkOf(links, detail);
      const previous = detail.previous ?? {};
      for (const row of componentRowsOf(target.itemId)) {
        if (row.kind === 'STICKER' && row.origin === 'CAME_WITH') ItemComponent.remove(row.id); // os dourados, mesmo editados depois
      }
      for (const component of detail.removedComponents ?? []) ItemComponent.insertOne(target.itemId, component, { now });
      // O giro e o trade lock voltam como estavam só se o usuário não os mudou depois da conversão (o valor atual ainda é o que ela gravou).
      const current = Item.findById(target.itemId);
      const applied = detail.applied ?? null;
      const untouched = (key) => applied === null || (current[key] ?? null) === (applied[key] ?? null);
      const restore = { variant: previous.variant ?? null, componentsImportedAt: previous.componentsImportedAt ?? null };
      if (untouched('forSaleSince')) restore.forSaleSince = previous.forSaleSince ?? null;
      if (untouched('tradeUnlockAt')) restore.tradeUnlockAt = previous.tradeUnlockAt ?? null;
      Item.update(target.itemId, restore, { now });
      const consumed = links.find((link) => link.role === 'CONSUMED');
      const tokens = consumed ? Item.findById(consumed.itemId) : null;
      let undonePayment = null;
      if (tokens) {
        undonePayment = paymentOf(tokens);
        removedItemIds.push(removePaymentUnit(operation, tokens, { now }));
      }
      ItemOperation.updateDetail(operation.id, JSON.stringify({ ...detail, undonePayment }));
      itemIds = itemIds.filter((id) => !removedItemIds.includes(id));
    } else if (operation.kind === 'SEAL_SLAB') {
      // Selagem (D405): o slab gerado e o slab vazio pago são excluídos (o saldo da Steam volta) e o sticker volta como estava (holding, trade
      // lock e giro não foram tocados). Um retrato do slab e o pagamento ficam no histórico.
      const detail = operation.detailJson ? JSON.parse(operation.detailJson) : {};
      const created = links.find((link) => link.role === 'CREATED');
      const slab = created ? Item.findById(created.itemId) : null;
      let undoneGenerated = null;
      if (slab) {
        undoneGenerated = {
          name: slab.name, catalogId: slab.catalogId, category: slab.category, acquisitionType: slab.acquisitionType,
          tradeUnlockAt: slab.tradeUnlockAt, acquiredAt: slab.acquiredAt,
        };
        removedItemIds.push(removeGeneratedUnit(operation, slab, { now }));
      }
      const emptyLink = links.find((link) => link.role === 'CONSUMED' && link.itemId === detail.emptySlabItemId);
      const empty = emptyLink ? Item.findById(emptyLink.itemId) : null;
      let undonePayment = null;
      if (empty) {
        undonePayment = paymentOf(empty);
        removedItemIds.push(removePaymentUnit(operation, empty, { now }));
      }
      ItemOperation.updateDetail(operation.id, JSON.stringify({ ...detail, undoneGenerated, undonePayment }));
      for (const link of links) if (link.role === 'CONSUMED' && link.itemId !== detail.emptySlabItemId) Item.update(link.itemId, { status: 'EM_ESTOQUE', consumedAt: null }, { now });
      itemIds = itemIds.filter((id) => !removedItemIds.includes(id));
    } else if (operation.kind === 'DETACH_COMPONENT') {
      // Separação (D366 item 6): o pendurado volta para a arma, que não pode ter outro (colocado à mão depois).
      const detail = operation.detailJson ? JSON.parse(operation.detailJson) : {};
      const target = operationContext.weaponLinkOf(links, detail); // a conferência HANGING_OCCUPIED já passou em `assessUndo`
      if (detail.mode === 'RETURN') {
        const returnedId = detail.returnedItemId;
        const previous = detail.previous ?? {};
        Item.update(returnedId, {
          status: 'CONSUMIDO', consumedAt: ItemOperation.findById(detail.applyOperationId).occurredAt,
          forSaleSince: previous.forSaleSince ?? null, offSaleAt: previous.offSaleAt ?? null, tradeUnlockAt: previous.tradeUnlockAt ?? null,
        }, { now });
        ItemOperation.clearEnded(detail.applyOperationId);
      } else {
        const created = links.find((link) => link.role === 'CREATED');
        const generated = created ? Item.findById(created.itemId) : null;
        let snapshot = null;
        if (generated) {
          snapshot = {
            name: generated.name, catalogId: generated.catalogId, category: generated.category, acquisitionType: generated.acquisitionType,
            tradeUnlockAt: generated.tradeUnlockAt, acquiredAt: generated.acquiredAt,
          };
          removedItemIds.push(removeGeneratedUnit(operation, generated, { now }));
        }
        ItemOperation.updateDetail(operation.id, JSON.stringify({ ...detail, undoneGenerated: snapshot }));
        itemIds = itemIds.filter((id) => !removedItemIds.includes(id));
      }
      ItemComponent.insertOne(target.itemId, detail.component, { now });
    } else {
      throw new ConflictError('Este tipo de operação não pode ser desfeito.', 'OPERATION_UNDO_BLOCKED', { params: { reason: 'KIND_NOT_SUPPORTED' } });
    }
    for (const id of itemIds) Item.update(id, {}, { now });
    ItemOperation.markUndone(operation.id, now.toISOString());
    return { operation: ItemOperation.findById(operation.id), itemIds, removedItemIds };
  });
}

module.exports = { undoOperation };
