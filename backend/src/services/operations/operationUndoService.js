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
    } else if (operation.kind === 'OPEN_CASE' || operation.kind === 'OPEN_TERMINAL') {
      // Abertura (D363 item 6): a unidade gerada é excluída (com os componentes, em cascata; no terminal comprado, a compra some e o saldo da
      // loja Steam volta) e as consumidas voltam como estavam. Um retrato da gerada fica no histórico.
      const created = links.find((link) => link.role === 'CREATED');
      let snapshot = null;
      if (created) {
        const generated = Item.findById(created.itemId);
        if (generated) {
          snapshot = {
            name: generated.name, catalogId: generated.catalogId, category: generated.category, acquisitionType: generated.acquisitionType,
            purchasePriceCents: generated.purchasePriceCents, purchaseCurrency: generated.purchaseCurrency,
          };
          ItemOperation.deleteCreatedLink(operation.id, generated.id); // o vínculo é RESTRICT
          // Operações já desfeitas em que a gerada participou (ex.: aplicada e desfeita, ou aberta e desfeita) também a prendem pelo RESTRICT;
          // saem como na exclusão comum de item (itemService). A operação atual não entra: o vínculo CREATED dela já saiu acima.
          ItemOperation.deleteUndoneForItem(generated.id);
          externalLinkService.detachOnRemove('ITEM_PURCHASE', generated.id, { now });
          externalLinkService.detachOnRemove('ITEM_SALE', generated.id, { now });
          Item.remove(generated.id);
          removedItemIds.push(generated.id);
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
      Item.update(target.itemId, {
        variant: previous.variant ?? null, forSaleSince: previous.forSaleSince ?? null, tradeUnlockAt: previous.tradeUnlockAt ?? null,
        componentsImportedAt: previous.componentsImportedAt ?? null,
      }, { now });
      const consumed = links.find((link) => link.role === 'CONSUMED');
      const tokens = consumed ? Item.findById(consumed.itemId) : null;
      let undonePayment = null;
      if (tokens) {
        undonePayment = {
          priceCents: tokens.purchasePriceCents, currency: tokens.purchaseCurrency, fxRate: tokens.fxRateAtPurchase ?? null, storeId: tokens.purchaseStoreId ?? null,
        };
        ItemOperation.deleteLink(operation.id, tokens.id); // o vínculo é RESTRICT
        ItemOperation.deleteUndoneForItem(tokens.id);
        externalLinkService.detachOnRemove('ITEM_PURCHASE', tokens.id, { now });
        externalLinkService.detachOnRemove('ITEM_SALE', tokens.id, { now });
        Item.remove(tokens.id);
        removedItemIds.push(tokens.id);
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
        ItemOperation.deleteCreatedLink(operation.id, slab.id); // o vínculo é RESTRICT
        ItemOperation.deleteUndoneForItem(slab.id);
        externalLinkService.detachOnRemove('ITEM_PURCHASE', slab.id, { now });
        externalLinkService.detachOnRemove('ITEM_SALE', slab.id, { now });
        Item.remove(slab.id);
        removedItemIds.push(slab.id);
      }
      const emptyLink = links.find((link) => link.role === 'CONSUMED' && link.itemId === detail.emptySlabItemId);
      const empty = emptyLink ? Item.findById(emptyLink.itemId) : null;
      let undonePayment = null;
      if (empty) {
        undonePayment = {
          priceCents: empty.purchasePriceCents, currency: empty.purchaseCurrency, fxRate: empty.fxRateAtPurchase ?? null, storeId: empty.purchaseStoreId ?? null,
        };
        ItemOperation.deleteLink(operation.id, empty.id); // o vínculo é RESTRICT
        ItemOperation.deleteUndoneForItem(empty.id);
        externalLinkService.detachOnRemove('ITEM_PURCHASE', empty.id, { now });
        externalLinkService.detachOnRemove('ITEM_SALE', empty.id, { now });
        Item.remove(empty.id);
        removedItemIds.push(empty.id);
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
          ItemOperation.deleteCreatedLink(operation.id, generated.id); // o vínculo é RESTRICT
          ItemOperation.deleteUndoneForItem(generated.id);
          externalLinkService.detachOnRemove('ITEM_PURCHASE', generated.id, { now });
          externalLinkService.detachOnRemove('ITEM_SALE', generated.id, { now });
          Item.remove(generated.id);
          removedItemIds.push(generated.id);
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
