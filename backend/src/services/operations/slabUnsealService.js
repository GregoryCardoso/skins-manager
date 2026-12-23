'use strict';

// Retirar do slab (D428 a D430; 2.2.3). O Sticker Slab em estoque é quebrado e o sticker de dentro dele volta: o slab é consumido e nasce
// uma unidade `GERADO` "Sticker | X" do catálogo, à venda, com o custo efetivo inteiro do slab. Nada é pago: saldos e lucro real não mudam
// e nenhum valor é gravado. O desfazer é o genérico (`operationUndoService`).
const Item = require('../../models/Item');
const ItemOperation = require('../../models/ItemOperation');
const { runInTransaction } = require('../../models/modelHelpers');
const { AppError, NotFoundError, ConflictError } = require('../../errors/AppError');
const { UNSEAL_TRADE_LOCK_DAYS } = require('../../config/constants');
const catalogService = require('../catalogService');
const itemService = require('../itemService');
const itemComponentService = require('../itemComponentService');
const { parseDate } = require('../dateUtils');
const { isOffSale } = require('../inventoryAgingService');
const { assertDate } = require('./operationDates');
const { normalizeNote, parseTradeUnlock, lowerBoundsWithLastOperation, earliestDateOf } = require('./operationInput');
const operationContext = require('./operationContext');
const { stickerNameFromSlab, unsealEligibility } = require('./slabSealRules');

const isNil = (v) => v === null || v === undefined;
const DAY_MS = 86400000;

function findOrFail(id) {
  const item = Item.findById(id);
  if (!item) throw new NotFoundError('Item não encontrado.', 'ITEM_NOT_FOUND', { params: { itemId: id, role: 'SOURCE' } });
  return item;
}

// Slab existente e em estoque (consumido e vendido têm erros próprios).
function loadSlab(itemId) {
  const slab = findOrFail(itemId);
  if (slab.status === 'CONSUMIDO') throw new ConflictError('Esta unidade foi consumida: desfaça a operação antes.', 'ITEM_CONSUMED', { params: { itemId: slab.id } });
  if (slab.status !== 'EM_ESTOQUE') throw new ConflictError('O item não está em estoque.', 'ITEM_NOT_IN_STOCK', { params: { itemId: slab.id, role: 'SOURCE', status: slab.status } });
  return slab;
}

// Entrada do sticker no catálogo pelo nome atual do slab (a mesma busca do "Aplicar do estoque").
function stickerEntryOf(slab) {
  const name = slab.category === 'OUTRO' ? stickerNameFromSlab(slab.name) : null;
  return name ? catalogService.findExactMatch({ name, category: 'STICKER' }) : null;
}

const boundsOf = (slab, context) => lowerBoundsWithLastOperation(slab, context, 'BEFORE_SLAB_ACQUIRED');

// Prévia (só leitura): elegibilidade, o slab, o sticker que volta e os limites do formulário.
function getOptions(itemId) {
  const slab = findOrFail(itemId);
  const stickerEntry = stickerEntryOf(slab);
  let verdict;
  if (slab.status === 'CONSUMIDO') verdict = { allowed: false, reason: 'CONSUMED' };
  else if (slab.status !== 'EM_ESTOQUE') verdict = { allowed: false, reason: 'NOT_IN_STOCK' };
  else verdict = unsealEligibility(slab, { stickerEntry });
  const context = operationContext.loadOperationContext([slab]);
  const cost = context.costIndex.effectiveOf(slab);
  const localized = stickerEntry ? stickerEntry.localizedName ?? null : null;
  return {
    eligible: verdict.allowed,
    reason: verdict.reason,
    slab: {
      name: slab.name,
      localizedName: localized ? itemComponentService.localizedSlabName(localized) : null,
      effectiveCostUsdCents: cost.effectiveUsdCents,
      costEstimated: cost.estimated,
      tradeUnlockAt: slab.tradeUnlockAt ?? null,
      saleState: slab.status === 'EM_ESTOQUE' ? (isOffSale(slab) ? 'OFF_SALE' : 'FOR_SALE') : null,
    },
    sticker: stickerEntry
      ? { catalogId: stickerEntry.id, name: stickerEntry.name, localizedName: localized, imageUrl: stickerEntry.imageUrl ?? null }
      : null,
    earliestDate: earliestDateOf(boundsOf(slab, context)),
    defaultTradeLockDays: UNSEAL_TRADE_LOCK_DAYS,
  };
}

// `input`: { itemId, unsealedAt?, tradeUnlockAt?, note? }. Devolve { operation, sticker, slabItemId }.
function unseal(input, { now = new Date() } = {}) {
  return runInTransaction(() => {
    const slab = loadSlab(input.itemId);
    const stickerEntry = stickerEntryOf(slab);
    const verdict = unsealEligibility(slab, { stickerEntry });
    if (!verdict.allowed) {
      throw new AppError(422, 'SLAB_UNSEAL_NOT_ALLOWED', 'O sticker não pode ser retirado desta unidade.', { params: { reason: verdict.reason, itemId: slab.id } });
    }

    // Data, trade lock e observação. Sem trade lock informado, vale o padrão do jogo (data + 7 dias).
    const context = operationContext.loadOperationContext([slab]);
    const requestedAt = isNil(input.unsealedAt) ? now : parseDate(input.unsealedAt, 'Data da retirada', { field: 'unsealedAt' });
    const unsealedAt = assertDate(requestedAt, { now, lowerBounds: boundsOf(slab, context), field: 'unsealedAt', errorField: 'unsealedAt' });
    const stamp = unsealedAt.toISOString();
    const tradeUnlockAt = isNil(input.tradeUnlockAt)
      ? new Date(unsealedAt.getTime() + UNSEAL_TRADE_LOCK_DAYS * DAY_MS)
      : parseTradeUnlock(input.tradeUnlockAt, {
        operatedAt: unsealedAt, requestedAt, reason: 'TRADE_UNLOCK_BEFORE_UNSEALED', message: 'A liberação da troca não pode ser anterior à retirada.',
      });
    const note = normalizeNote(input.note);

    const generated = itemService.prepareItemRecord(
      { catalogId: stickerEntry.id, tradeUnlockAt: tradeUnlockAt.toISOString() }, { acquisition: { type: 'GERADO' }, acquiredAt: unsealedAt, now }
    );

    // Efeito.
    const sticker = Item.create(generated.record, { now });
    Item.update(slab.id, { status: 'CONSUMIDO', consumedAt: stamp }, { now });
    const detail = { slabItemId: slab.id, stickerItemId: sticker.id, catalogId: stickerEntry.id, slabName: slab.name };
    const operation = ItemOperation.createOperation(
      { kind: 'UNSEAL_SLAB', outcome: 'TRANSFERRED', occurredAt: stamp, note, detailJson: JSON.stringify(detail) }, { now }
    );
    ItemOperation.createLink({ operationId: operation.id, itemId: slab.id, role: 'CONSUMED', costShareBp: null });
    ItemOperation.createLink({ operationId: operation.id, itemId: sticker.id, role: 'CREATED', costShareBp: null });
    return { operation, sticker: Item.findById(sticker.id), slabItemId: slab.id };
  });
}

module.exports = { getOptions, unseal };
