'use strict';

// Selar no Sticker Slab (D401 a D410; 2.2.3, Revisão 39). Um sticker em estoque e um slab vazio, comprado na loja Steam do app, viram
// um Sticker Slab (unidade `GERADO` "Sticker Slab | X", o mesmo formato da separação, D366). O sticker é consumido; o slab vazio vira uma
// unidade `COMPRA` na loja Steam, já consumida (como os tokens da conversão em lembrança, D393): o saldo da Steam cai o valor, o custo
// efetivo do slab é o do sticker mais o do slab vazio e o lucro real não muda. Nenhum valor convertido é gravado (2.0).
const Item = require('../../models/Item');
const ItemOperation = require('../../models/ItemOperation');
const Setting = require('../../models/Setting');
const { runInTransaction } = require('../../models/modelHelpers');
const { AppError, NotFoundError, ConflictError } = require('../../errors/AppError');
const catalogService = require('../catalogService');
const itemService = require('../itemService');
const itemComponentService = require('../itemComponentService');
const settingsService = require('../settingsService');
const { parseDate } = require('../dateUtils');
const { isOffSale } = require('../inventoryAgingService');
const { assertDate } = require('./operationDates');
const { normalizeNote, parseTradeUnlock, lowerBoundsWithLastOperation, earliestDateOf, MAX_NOTE_LENGTH } = require('./operationInput');
const operationContext = require('./operationContext');
const { steamStoreView, steamDefaultFxRate, createConsumedSteamPayment } = require('./steamPurchase');
const { EMPTY_SLAB_NAME, slabNameFor, sealEligibility, slabSealView } = require('./slabSealRules');

const isNil = (v) => v === null || v === undefined;

const unprocessable = (code, message, extra) => new AppError(422, code, message, extra);

function findOrFail(id) {
  const item = Item.findById(id);
  if (!item) throw new NotFoundError('Item não encontrado.', 'ITEM_NOT_FOUND', { params: { itemId: id, role: 'SOURCE' } });
  return item;
}

// Sticker existente e em estoque (consumido e vendido têm erros próprios).
function loadSticker(itemId) {
  const sticker = findOrFail(itemId);
  if (sticker.status === 'CONSUMIDO') throw new ConflictError('Esta unidade foi consumida: desfaça a operação antes.', 'ITEM_CONSUMED', { params: { itemId: sticker.id } });
  if (sticker.status !== 'EM_ESTOQUE') throw new ConflictError('O item não está em estoque.', 'ITEM_NOT_IN_STOCK', { params: { itemId: sticker.id, role: 'SOURCE', status: sticker.status } });
  return sticker;
}

const catalogEntryOf = (item) => (isNil(item.catalogId) ? null : catalogService.getCatalogItem(item.catalogId));

// Veredito completo (com a conferência do reconhecimento do nome pelo catálogo, igual ao "Aplicar do estoque").
function verdictOf(sticker) {
  const catalogEntry = catalogEntryOf(sticker);
  return { catalogEntry, ...sealEligibility(sticker, { catalogEntry, findExactMatch: (q) => catalogService.findExactMatch(q) }) };
}

function notAllowed(reason, sticker) {
  const message = reason === 'CATALOG_REQUIRED'
    ? 'Escolha o sticker do catálogo (edite o item) antes de selá-lo no Sticker Slab.'
    : 'Esta unidade não pode ser selada no Sticker Slab.';
  return unprocessable('SLAB_SEAL_NOT_ALLOWED', message, { params: { reason, itemId: sticker.id } });
}

// Prévia (só leitura): elegibilidade, loja Steam, cotação padrão, custo do sticker e o nome do slab (D406).
function getOptions(itemId, { now = new Date() } = {}) {
  const sticker = findOrFail(itemId);
  let verdict;
  let catalogEntry = catalogEntryOf(sticker);
  if (sticker.status === 'CONSUMIDO') verdict = { allowed: false, reason: 'CONSUMED' };
  else if (sticker.status !== 'EM_ESTOQUE') verdict = { allowed: false, reason: 'NOT_IN_STOCK' };
  else ({ catalogEntry, ...verdict } = verdictOf(sticker));
  const context = operationContext.loadOperationContext([sticker]);
  const cost = context.costIndex.effectiveOf(sticker);
  const slabName = slabNameFor(catalogEntry);
  return {
    eligible: verdict.allowed,
    reason: verdict.reason,
    steamStore: steamStoreView(),
    defaultFxRate: steamDefaultFxRate(Setting.get()),
    sticker: {
      name: sticker.name,
      localizedName: catalogEntry ? catalogEntry.localizedName ?? null : null,
      imageUrl: catalogEntry ? catalogEntry.imageUrl ?? null : null,
      effectiveCostUsdCents: cost.effectiveUsdCents,
      costEstimated: cost.estimated,
      tradeUnlockAt: sticker.tradeUnlockAt ?? null,
      saleState: sticker.status === 'EM_ESTOQUE' ? (isOffSale(sticker) ? 'OFF_SALE' : 'FOR_SALE') : null,
    },
    slab: slabName
      ? { name: slabName, localizedName: catalogEntry.localizedName ? itemComponentService.localizedSlabName(catalogEntry.localizedName) : null }
      : null,
    earliestDate: earliestDateOf(lowerBoundsWithLastOperation(sticker, context, 'BEFORE_SOURCE_ACQUIRED')),
  };
}

// `input`: { itemId, sealedAt?, paidPriceCents, fxRateAtPurchase?, tradeUnlockAt?, note? }.
// Devolve { operation, slab, stickerItemId, emptySlabItemId }.
function seal(input, { now = new Date() } = {}) {
  return runInTransaction(() => {
    const sticker = loadSticker(input.itemId);
    const { catalogEntry, ...verdict } = verdictOf(sticker);
    if (!verdict.allowed) throw notAllowed(verdict.reason, sticker);
    const steamStore = settingsService.getSteamStore();
    if (!steamStore) throw new ConflictError('Escolha a sua loja Steam em Lojas para pagar o slab vazio.', 'STEAM_STORE_REQUIRED');

    // Data, trade lock e observação.
    const context = operationContext.loadOperationContext([sticker]);
    const requestedAt = isNil(input.sealedAt) ? now : parseDate(input.sealedAt, 'Data da selagem', { field: 'sealedAt' });
    const sealedAt = assertDate(requestedAt, { now, lowerBounds: lowerBoundsWithLastOperation(sticker, context, 'BEFORE_SOURCE_ACQUIRED'), field: 'sealedAt', errorField: 'sealedAt' });
    const stamp = sealedAt.toISOString();
    const tradeUnlockAt = parseTradeUnlock(input.tradeUnlockAt, {
      operatedAt: sealedAt, requestedAt, reason: 'TRADE_UNLOCK_BEFORE_SEALED', message: 'A liberação da troca não pode ser anterior à selagem.',
    });
    const note = normalizeNote(input.note);

    // Slab gerado: o mesmo formato do slab separado de uma arma (D366), para aplicar, avaliar e agrupar iguais.
    const slabInput = { category: 'OUTRO', name: slabNameFor(catalogEntry) };
    if (tradeUnlockAt) slabInput.tradeUnlockAt = tradeUnlockAt.toISOString();
    const generated = itemService.prepareItemRecord(slabInput, { acquisition: { type: 'GERADO' }, acquiredAt: sealedAt, now });

    // Efeito.
    // Pagamento: a unidade do slab vazio (mesma montagem e mesmas validações da compra do terminal na Steam).
    const emptySlab = createConsumedSteamPayment(EMPTY_SLAB_NAME, { steamStore, paidPriceCents: input.paidPriceCents, fxRateAtPurchase: input.fxRateAtPurchase, at: sealedAt, now });
    const slab = Item.create(generated.record, { now });
    Item.update(sticker.id, { status: 'CONSUMIDO', consumedAt: stamp }, { now });
    const detail = {
      stickerItemId: sticker.id, emptySlabItemId: emptySlab.id, slabItemId: slab.id, catalogId: sticker.catalogId, stickerName: sticker.name,
    };
    const operation = ItemOperation.createOperation(
      { kind: 'SEAL_SLAB', outcome: 'TRANSFERRED', occurredAt: stamp, note, detailJson: JSON.stringify(detail) }, { now }
    );
    ItemOperation.createLink({ operationId: operation.id, itemId: sticker.id, role: 'CONSUMED', costShareBp: null });
    ItemOperation.createLink({ operationId: operation.id, itemId: emptySlab.id, role: 'CONSUMED', costShareBp: null });
    ItemOperation.createLink({ operationId: operation.id, itemId: slab.id, role: 'CREATED', costShareBp: null });
    return { operation, slab: Item.findById(slab.id), stickerItemId: sticker.id, emptySlabItemId: emptySlab.id };
  });
}

module.exports = { MAX_NOTE_LENGTH, EMPTY_SLAB_NAME, sealEligibility, slabSealView, getOptions, seal };
