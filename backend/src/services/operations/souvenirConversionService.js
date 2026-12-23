'use strict';

// Converter em lembrança (Souvenir-O-Matic; D392 a D400; 2.2.3, Revisão 38). Uma arma `SKIN` `NORMAL` em estoque vira `SOUVENIR` na MESMA
// unidade (id, data de aquisição, float, vínculos e compra não mudam). Os stickers colados saem do registro, os stickers dourados
// informados entram como "veio junto" e o pendurado (chaveiro ou slab) fica. A conversão é paga em tokens comprados na Steam: o valor
// vira uma unidade `COMPRA` na loja Steam do app, já consumida pela operação (D393), de modo que o saldo da Steam cai o valor, o custo
// efetivo da arma sobe o valor (na cotação gravada) e o lucro real não muda. O giro recomeça na data da conversão. Nenhum valor
// convertido é gravado (2.0).
const Item = require('../../models/Item');
const ItemComponent = require('../../models/ItemComponent');
const ItemOperation = require('../../models/ItemOperation');
const Setting = require('../../models/Setting');
const { runInTransaction } = require('../../models/modelHelpers');
const { AppError, NotFoundError, ConflictError } = require('../../errors/AppError');
const catalogService = require('../catalogService');
const itemComponentService = require('../itemComponentService');
const settingsService = require('../settingsService');
const { parseDate } = require('../dateUtils');
const { isOffSale } = require('../inventoryAgingService');
const { assertDate } = require('./operationDates');
const { normalizeNote, parseTradeUnlock, lowerBoundsWithLastOperation, earliestDateOf, MAX_NOTE_LENGTH } = require('./operationInput');
const operationContext = require('./operationContext');
const { componentSnapshot } = require('./detachService');
const { steamStoreView, steamDefaultFxRate, createConsumedSteamPayment } = require('./steamPurchase');
const { SOUVENIR_TOKENS_NAME, conversionEligibility, souvenirConversionView } = require('./souvenirRules');

const isNil = (v) => v === null || v === undefined;
const hasKey = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
// Campos que cada sticker dourado aceita (`kind`, se vier, só pode ser STICKER).
const STICKER_INPUT_FIELDS = Object.freeze(['catalogId', 'slot', 'kind']);

const unprocessable = (code, message, extra) => new AppError(422, code, message, extra);
const invalidInput = (reason, message, field, params = {}) => unprocessable('INVALID_OPERATION_INPUT', message, { field, params: { reason, ...params } });

function findOrFail(id) {
  const item = Item.findById(id);
  if (!item) throw new NotFoundError('Item não encontrado.', 'ITEM_NOT_FOUND', { params: { itemId: id, role: 'TARGET' } });
  return item;
}

// Arma existente e em estoque (consumida e vendida têm erros próprios).
function loadWeapon(itemId) {
  const weapon = findOrFail(itemId);
  if (weapon.status === 'CONSUMIDO') throw new ConflictError('Esta unidade foi consumida: desfaça a operação antes.', 'ITEM_CONSUMED', { params: { itemId: weapon.id } });
  if (weapon.status !== 'EM_ESTOQUE') throw new ConflictError('O item não está em estoque.', 'ITEM_NOT_IN_STOCK', { params: { itemId: weapon.id, role: 'TARGET', status: weapon.status } });
  return weapon;
}

function notAllowed(reason, weapon) {
  const message = reason === 'VARIANT_NOT_INFORMED'
    ? 'Informe a variante "Normal" da arma (edite o item) antes de convertê-la em lembrança.'
    : 'Esta unidade não pode ser convertida em lembrança.';
  return unprocessable('SOUVENIR_CONVERSION_NOT_ALLOWED', message, { params: { reason, itemId: weapon.id } });
}

// Stickers dourados: lista de `{ catalogId, slot? }`, só stickers do catálogo, gravados como `CAME_WITH` / `MANUAL`. `keptRows`: os
// componentes que continuam na arma (contam nos limites).
function normalizeStickers(stickers, keptRows) {
  if (isNil(stickers)) return [];
  if (!Array.isArray(stickers)) throw invalidInput('FIELD_NOT_ALLOWED', 'stickers deve ser uma lista.', 'stickers');
  const entries = stickers.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw invalidInput('FIELD_NOT_ALLOWED', 'Cada sticker deve ser um objeto.', 'stickers', { index });
    for (const key of Object.keys(entry)) {
      if (!STICKER_INPUT_FIELDS.includes(key)) throw invalidInput('FIELD_NOT_ALLOWED', 'Campo não permitido no sticker.', 'stickers', { index, field: key });
    }
    if (hasKey(entry, 'kind') && entry.kind !== 'STICKER') {
      throw invalidInput('COMPONENT_KIND_NOT_ALLOWED', 'A conversão só aceita stickers.', 'stickers', { index, kind: entry.kind });
    }
    return { kind: 'STICKER', catalogId: entry.catalogId, slot: hasKey(entry, 'slot') ? entry.slot : null };
  });
  try {
    return itemComponentService.normalizeComponents(entries, {
      category: 'SKIN', source: 'MANUAL', existingRows: keptRows, findCatalogById: (id) => catalogService.getCatalogItem(id),
    });
  } catch (err) {
    // Os erros de componente usam o campo `components`; na conversão a lista chama-se `stickers`.
    if (err instanceof AppError && err.field === 'components') err.field = 'stickers';
    throw err;
  }
}

// Prévia (só leitura): elegibilidade, loja Steam, cotação padrão, custo da arma, o que sai e o que fica (D397).
function getOptions(itemId, { now = new Date() } = {}) {
  const weapon = findOrFail(itemId);
  let verdict;
  if (weapon.status === 'CONSUMIDO') verdict = { allowed: false, reason: 'CONSUMED' };
  else if (weapon.status !== 'EM_ESTOQUE') verdict = { allowed: false, reason: 'NOT_IN_STOCK' };
  else verdict = conversionEligibility(weapon);
  const context = operationContext.loadOperationContext([weapon]);
  const cost = context.costIndex.effectiveOf(weapon);
  const rows = ItemComponent.listByItemIds([weapon.id]).get(weapon.id) ?? [];
  const catalogById = new Map(catalogService.getCatalogItemsByIds(rows.map((r) => r.catalogId).filter(Boolean)).map((c) => [c.id, c]));
  const stickers = rows.filter((row) => row.kind === 'STICKER');
  const hanging = rows.find((row) => itemComponentService.isDetachable(row.kind)) ?? null;
  return {
    eligible: verdict.allowed,
    reason: verdict.reason,
    steamStore: steamStoreView(),
    defaultFxRate: steamDefaultFxRate(Setting.get()),
    weapon: {
      effectiveCostUsdCents: cost.effectiveUsdCents,
      costEstimated: cost.estimated,
      tradeUnlockAt: weapon.tradeUnlockAt ?? null,
      saleState: weapon.status === 'EM_ESTOQUE' ? (isOffSale(weapon) ? 'OFF_SALE' : 'FOR_SALE') : null,
    },
    removedStickers: stickers.map((row) => {
      const entry = isNil(row.catalogId) ? null : catalogById.get(row.catalogId);
      return { id: row.id, name: row.name, catalogId: row.catalogId ?? null, imageUrl: entry ? entry.imageUrl ?? null : null, origin: row.origin };
    }),
    keptHanging: hanging ? { kind: hanging.kind, name: hanging.name } : null,
    earliestDate: earliestDateOf(lowerBoundsWithLastOperation(weapon, context, 'BEFORE_TARGET_ACQUIRED')),
  };
}

// `input`: { itemId, convertedAt?, paidPriceCents, fxRateAtPurchase?, stickers?, tradeUnlockAt?, note? }.
// Devolve { operation, weapon, tokenItemId }.
function convert(input, { now = new Date() } = {}) {
  return runInTransaction(() => {
    const weapon = loadWeapon(input.itemId);
    const verdict = conversionEligibility(weapon);
    if (!verdict.allowed) throw notAllowed(verdict.reason, weapon);
    const steamStore = settingsService.getSteamStore();
    if (!steamStore) throw new ConflictError('Escolha a sua loja Steam em Lojas para pagar os tokens da conversão.', 'STEAM_STORE_REQUIRED');

    // Data, trade lock e observação.
    const context = operationContext.loadOperationContext([weapon]);
    const requestedAt = isNil(input.convertedAt) ? now : parseDate(input.convertedAt, 'Data da conversão', { field: 'convertedAt' });
    const convertedAt = assertDate(requestedAt, { now, lowerBounds: lowerBoundsWithLastOperation(weapon, context, 'BEFORE_TARGET_ACQUIRED'), field: 'convertedAt', errorField: 'convertedAt' });
    const stamp = convertedAt.toISOString();
    const tradeUnlockAt = parseTradeUnlock(input.tradeUnlockAt, {
      operatedAt: convertedAt, requestedAt, reason: 'TRADE_UNLOCK_BEFORE_CONVERTED', message: 'A liberação da troca não pode ser anterior à conversão.',
    });
    const note = normalizeNote(input.note);

    // Componentes: todos os stickers saem; o pendurado fica; os dourados entram.
    const rows = ItemComponent.listByItemIds([weapon.id]).get(weapon.id) ?? [];
    const removed = rows.filter((row) => row.kind === 'STICKER');
    const kept = rows.filter((row) => row.kind !== 'STICKER');
    const added = normalizeStickers(input.stickers, kept);

    // Efeito.
    const patch = { variant: 'SOUVENIR', forSaleSince: stamp };
    if (tradeUnlockAt && (isNil(weapon.tradeUnlockAt) || tradeUnlockAt.getTime() > Date.parse(weapon.tradeUnlockAt))) patch.tradeUnlockAt = tradeUnlockAt.toISOString();
    // Pagamento: a unidade de tokens (mesma montagem e mesmas validações da compra do terminal na Steam).
    const tokens = createConsumedSteamPayment(SOUVENIR_TOKENS_NAME, { steamStore, paidPriceCents: input.paidPriceCents, fxRateAtPurchase: input.fxRateAtPurchase, at: convertedAt, now });
    const detail = {
      previous: {
        variant: weapon.variant, forSaleSince: weapon.forSaleSince ?? null, tradeUnlockAt: weapon.tradeUnlockAt ?? null,
        componentsImportedAt: weapon.componentsImportedAt ?? null,
      },
      // O que a conversão gravou: o desfazer só restaura o giro e o trade lock se o usuário não os editou depois (D396).
      applied: { forSaleSince: stamp, tradeUnlockAt: patch.tradeUnlockAt ?? weapon.tradeUnlockAt ?? null },
      removedComponents: removed.map(componentSnapshot),
      addedStickers: added.map((row) => ({ catalogId: row.catalogId, name: row.name, slot: row.slot })),
      tokenItemId: tokens.id,
    };
    const operation = ItemOperation.createOperation(
      { kind: 'SOUVENIR_CONVERSION', outcome: 'TRANSFERRED', occurredAt: stamp, note, detailJson: JSON.stringify(detail) }, { now }
    );
    ItemOperation.createLink({ operationId: operation.id, itemId: weapon.id, role: 'TARGET', costShareBp: null });
    ItemOperation.createLink({ operationId: operation.id, itemId: tokens.id, role: 'CONSUMED', costShareBp: null });
    for (const row of removed) ItemComponent.remove(row.id);
    if (added.length > 0) ItemComponent.insertMany(weapon.id, added, { now });
    // A "Varredura completa" do CSFloat não pode recolocar os stickers antigos vindos do trade da compra (D394).
    Item.markComponentsImported(weapon.id, stamp);
    Item.update(weapon.id, patch, { now });
    return { operation, weapon: Item.findById(weapon.id), tokenItemId: tokens.id };
  });
}

module.exports = { MAX_NOTE_LENGTH, SOUVENIR_TOKENS_NAME, conversionEligibility, souvenirConversionView, getOptions, convert };
