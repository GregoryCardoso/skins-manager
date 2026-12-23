'use strict';

// Abrir caixa, cápsula, pacote e terminal (D357, D363 item 4; 2.2.3, Revisões 29 e 31). Consome o recipiente (e, na caixa, a chave de
// mesmo nome do estoque) e gera no máximo 1 unidade `GERADO` com o custo transferido; o terminal pode ser comprado (a unidade nasce
// `COMPRA` na loja Steam do app, com o preço pago) ou recusado (perda realizada). Não é venda: o lucro real e o saldo das lojas não
// mudam, salvo o preço pago no terminal e a perda do terminal recusado. O custo efetivo é calculado (nada é gravado em `purchase_price`).
const Item = require('../../models/Item');
const ItemComponent = require('../../models/ItemComponent');
const CatalogItemCollection = require('../../models/CatalogItemCollection');
const ItemOperation = require('../../models/ItemOperation');
const Setting = require('../../models/Setting');
const { runInTransaction } = require('../../models/modelHelpers');
const { AppError, NotFoundError, ConflictError } = require('../../errors/AppError');
const catalogService = require('../catalogService');
const settingsService = require('../settingsService');
const { fxFromSettings, approxOf, displayCurrencyOf } = require('../currencyService');
const { buildValuationIndex } = require('../valuation/valuationIndex');
const { steamStoreView, steamDefaultFxRate, checkSteamPaymentShape, prepareSteamPayment } = require('./steamPurchase');
const { normalizeNote, alignTradeUnlock, MAX_NOTE_LENGTH } = require('./operationInput');
const itemService = require('../itemService');
const { parseDate } = require('../dateUtils');
const { isInTradeLock, isOffSale } = require('../inventoryAgingService');
const { assertDate, invalidDate } = require('./operationDates');
const operationContext = require('./operationContext');
const { ownCostUsd } = require('./costService');
const openingRules = require('./openingRules');

const isNil = (v) => v === null || v === undefined;
const hasKey = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const DECISIONS = Object.freeze(['BUY', 'DECLINE']);
// Campos de aquisição que o item obtido nunca aceita: ele herda tudo da operação (D363 item 4).
const { GENERATED_FORBIDDEN_FIELDS } = require('../../config/constants');

const unprocessable = (code, message, extra) => new AppError(422, code, message, extra);
const invalidInput = (reason, message, field, params = {}) => unprocessable('INVALID_OPERATION_INPUT', message, { field, params: { reason, ...params } });

function findOrFail(id, role) {
  const item = Item.findById(id);
  if (!item) throw new NotFoundError('Item não encontrado.', 'ITEM_NOT_FOUND', { params: { itemId: id, role } });
  return item;
}

function notInStock(item, role) {
  return new ConflictError('O item não está em estoque.', 'ITEM_NOT_IN_STOCK', { params: { itemId: item.id, role, status: item.status } });
}

// Recipiente existente, em estoque e abrível: { container, entry, kind }.
function loadOpenable(containerId) {
  const container = findOrFail(containerId, 'CONTAINER');
  if (container.status === 'CONSUMIDO') {
    throw new ConflictError('Esta unidade foi consumida: desfaça a operação antes.', 'ITEM_CONSUMED', { params: { itemId: container.id, role: 'CONTAINER' } });
  }
  if (container.status !== 'EM_ESTOQUE') throw notInStock(container, 'CONTAINER');
  const entry = isNil(container.catalogId) ? null : catalogService.getCatalogItem(container.catalogId);
  const kind = openingRules.openingKindOf(container, entry);
  if (!kind) throw unprocessable('ITEM_NOT_OPENABLE', 'Este item não pode ser aberto.', { params: { itemId: container.id } });
  return { container, entry, kind };
}

function stockKeysFor(container) {
  return Item.findInStockByCategories(['OUTRO']).filter((unit) => unit.id !== container.id && openingRules.isKey(unit));
}

// Prévia da abertura: chaves compatíveis, loja Steam e cotação padrão (D363 item 9). Só leitura.
function getOpenOptions(containerId, { now = new Date() } = {}) {
  const { container, kind } = loadOpenable(containerId);
  const settings = Setting.get();
  const base = {
    kind,
    containerName: container.name,
    requiredKeyName: kind === 'CASE' ? openingRules.caseKeyName(container.name) : null,
    keys: [],
    otherKeysInStock: 0,
    steamStore: steamStoreView(),
    // Cotação padrão da moeda da loja Steam (D369): a das configurações; nula se a Steam é em USD ou se falta a cotação.
    defaultFxRate: steamDefaultFxRate(settings),
  };
  if (kind !== 'CASE') return base;
  const stockKeys = stockKeysFor(container);
  const compatible = stockKeys
    .filter((key) => openingRules.keyMatchesCase(key.name, container.name))
    .sort((a, b) => Date.parse(a.acquiredAt) - Date.parse(b.acquiredAt) || a.id - b.id);
  const { costIndex } = operationContext.loadOperationContext(compatible);
  const localizedKeys = new Map(catalogService.getCatalogItemsByIds(compatible.map((k) => k.catalogId).filter(Boolean)).map((c) => [c.id, c.localizedName]));
  const keys = compatible.map((key) => {
    const cost = costIndex.effectiveOf(key);
    return {
      itemId: key.id,
      name: key.name,
      localizedName: localizedKeys.get(key.catalogId) || null,
      acquiredAt: key.acquiredAt,
      effectiveCostUsdCents: cost.effectiveUsdCents,
      costEstimated: cost.estimated,
      tradeLocked: isInTradeLock(key, now),
      offSale: isOffSale(key),
    };
  });
  return { ...base, keys, otherKeysInStock: stockKeys.length - compatible.length };
}

// Chave do estoque que abre a caixa; erros por situação (D363 item 4).
function loadKey(container, keyItemId) {
  const key = findOrFail(keyItemId, 'KEY');
  if (key.id === container.id || !openingRules.isKey(key)) {
    throw invalidInput('NOT_A_KEY', 'A unidade escolhida não é uma chave.', 'keyItemId');
  }
  if (key.status !== 'EM_ESTOQUE') throw notInStock(key, 'KEY');
  if (!openingRules.keyMatchesCase(key.name, container.name)) {
    throw unprocessable('CASE_KEY_INCOMPATIBLE', 'Esta chave não abre esta caixa.', { field: 'keyItemId', params: { keyName: key.name, caseName: container.name } });
  }
  return key;
}

function assertGeneratedShape(generated) {
  for (const field of GENERATED_FORBIDDEN_FIELDS) {
    if (hasKey(generated, field)) {
      throw invalidInput('GENERATED_FIELD_NOT_ALLOWED', 'O item obtido herda a aquisição da abertura; não informe este campo.', `generated.${field}`, { field });
    }
  }
}

// `input`: { containerId, keyItemId?, openedAt?, decision?, generated?, paidPriceCents?, fxRateAtPurchase?, note? }.
// Devolve { operation, generatedItem | null, consumedIds }.
function openContainer(input, ctx = {}) {
  const { now = new Date() } = ctx;
  return runInTransaction(() => {
    const { container, kind } = loadOpenable(input.containerId);

    // Chave e decisão conforme o tipo.
    let key = null;
    if (kind === 'CASE') {
      if (isNil(input.keyItemId)) {
        throw unprocessable('CASE_KEY_REQUIRED', 'Esta caixa precisa de uma chave do estoque.', {
          field: 'keyItemId', params: { keyName: openingRules.caseKeyName(container.name) },
        });
      }
      key = loadKey(container, input.keyItemId);
    } else if (!isNil(input.keyItemId)) {
      throw invalidInput('KEY_NOT_ALLOWED', 'Este item não usa chave.', 'keyItemId');
    }
    const decision = isNil(input.decision) ? null : input.decision;
    if (kind === 'TERMINAL') {
      if (decision === null) throw invalidInput('DECISION_REQUIRED', 'Escolha comprar ou não comprar o item do terminal.', 'decision');
      if (!DECISIONS.includes(decision)) throw invalidInput('DECISION_INVALID', 'Decisão inválida. Use BUY ou DECLINE.', 'decision');
    } else if (decision !== null) {
      throw invalidInput('DECISION_NOT_ALLOWED', 'Só o terminal tem decisão.', 'decision');
    }

    // Preço pago e item obtido.
    const buying = kind === 'TERMINAL' && decision === 'BUY';
    const generates = kind !== 'TERMINAL' || buying;
    const stray = checkSteamPaymentShape(input, { allowed: buying });
    if (stray) throw invalidInput('PRICE_NOT_ALLOWED', 'Preço e cotação só valem ao comprar o item do terminal.', stray.field);
    let steamStore = null;
    if (buying) {
      steamStore = settingsService.getSteamStore();
      if (!steamStore) throw new ConflictError('Escolha a sua loja Steam em Lojas para comprar o item do terminal.', 'STEAM_STORE_REQUIRED');
    }
    if (generates && isNil(input.generated)) throw unprocessable('GENERATED_ITEM_REQUIRED', 'Informe o item obtido na abertura.', { field: 'generated' });
    if (!generates && !isNil(input.generated)) throw invalidInput('GENERATED_NOT_ALLOWED', 'Não comprar o item do terminal não gera nenhum item.', 'generated');
    if (generates) assertGeneratedShape(input.generated);

    // Data.
    const requestedAt = isNil(input.openedAt) ? now : parseDate(input.openedAt, 'Data da abertura', { field: 'openedAt' });
    const lowerBounds = [{ reason: 'BEFORE_CONTAINER_ACQUIRED', at: container.acquiredAt }];
    if (key) lowerBounds.push({ reason: 'BEFORE_KEY_ACQUIRED', at: key.acquiredAt });
    const openedAt = assertDate(requestedAt, { now, lowerBounds, field: 'openedAt', errorField: 'openedAt' });
    const stamp = openedAt.toISOString();

    // Item obtido: a mesma montagem do cadastro, sem gravar ainda.
    let prepared = null;
    if (generates) {
      prepared = buying
        ? prepareSteamPayment(input.generated, { steamStore, paidPriceCents: input.paidPriceCents, fxRateAtPurchase: input.fxRateAtPurchase, acquiredAt: openedAt, now })
        : itemService.prepareItemRecord(input.generated, { acquisition: { type: 'GERADO' }, acquiredAt: openedAt, now });
      if (!isNil(prepared.record.tradeUnlockAt)) {
        prepared.record.tradeUnlockAt = alignTradeUnlock(new Date(prepared.record.tradeUnlockAt), { operatedAt: openedAt, requestedAt }).toISOString();
      }
      if (!isNil(prepared.record.tradeUnlockAt) && Date.parse(prepared.record.tradeUnlockAt) < openedAt.getTime()) {
        throw invalidDate('A liberação da troca não pode ser anterior à abertura.', 'TRADE_UNLOCK_BEFORE_OPENED', { tradeUnlockAt: prepared.record.tradeUnlockAt }, 'tradeUnlockAt');
      }
    }

    const note = normalizeNote(input.note);

    // Efeito.
    const detail = { container: openingRules.containerKindLabel(container, kind) };
    if (kind === 'TERMINAL') detail.decision = decision;
    const operation = ItemOperation.createOperation(
      {
        kind: kind === 'TERMINAL' ? 'OPEN_TERMINAL' : 'OPEN_CASE',
        outcome: generates ? 'TRANSFERRED' : 'LOST',
        occurredAt: stamp,
        note,
        detailJson: JSON.stringify(detail),
      },
      { now }
    );
    ItemOperation.createLink({ operationId: operation.id, itemId: container.id, role: 'CONSUMED', costShareBp: null });
    if (key) ItemOperation.createLink({ operationId: operation.id, itemId: key.id, role: 'CONSUMED', costShareBp: null });
    let generatedItem = null;
    if (prepared) {
      generatedItem = Item.create(prepared.record, { now });
      if (prepared.components && prepared.components.length > 0) ItemComponent.insertMany(generatedItem.id, prepared.components, { now });
      ItemOperation.createLink({ operationId: operation.id, itemId: generatedItem.id, role: 'CREATED', costShareBp: null });
    }
    // Holding e trade lock das consumidas ficam como estão: o desfazer as devolve como estavam.
    const consumedIds = [container.id, ...(key ? [key.id] : [])];
    for (const id of consumedIds) Item.update(id, { status: 'CONSUMIDO', consumedAt: stamp }, { now });
    return { operation, generatedItem, consumedIds };
  });
}

// --- Aba de abertura de caixas (Etapa 16.4, D423): só leitura -------------------------------------------------

const OPENING_TYPES = Object.freeze(['ALL', 'CASE', 'CAPSULE', 'PACKAGE', 'TERMINAL']);
const OPENING_KINDS = Object.freeze(['OPEN_CASE', 'OPEN_TERMINAL']);
const componentRowsOf = (itemId) => ItemComponent.listByItemIds([itemId]).get(itemId) ?? [];

// Recipientes em estoque que a abertura aceita (caixa, cápsula, pacote e terminal), inclusive em trade lock e no holding. Só unidades com
// `catalogId` entram (a regra é `openingKindOf`). `compatibleKeyCount`: chaves em estoque que abrem a caixa (0 nos demais).
function listOpenables({ now = new Date() } = {}) {
  const stock = Item.findInStockByCategories(['CAIXA', 'CAPSULA', 'OUTRO']);
  const withCatalog = stock.filter((item) => !isNil(item.catalogId));
  const entries = new Map(catalogService.getCatalogItemsByIds(withCatalog.map((item) => item.catalogId)).map((entry) => [entry.id, entry]));
  const candidates = [];
  for (const item of withCatalog) {
    const entry = entries.get(item.catalogId) ?? null;
    const kind = openingRules.openingKindOf(item, entry);
    if (kind) candidates.push({ item, entry, kind });
  }
  const stockKeys = stock.filter((item) => openingRules.isKey(item));
  const { costIndex } = operationContext.loadOperationContext(candidates.map((c) => c.item));
  const contentCounts = CatalogItemCollection.countByGroups('CRATE', candidates.map((c) => c.item.catalogId));
  const containers = candidates.map(({ item, entry, kind }) => {
    const label = openingRules.containerKindLabel(item, kind);
    const cost = costIndex.effectiveOf(item);
    return {
      itemId: item.id,
      name: item.name,
      localizedName: entry.localizedName,
      catalogId: item.catalogId,
      imageUrl: entry.imageUrl,
      kind: label,
      acquiredAt: item.acquiredAt,
      effectiveCostUsdCents: cost.effectiveUsdCents,
      costEstimated: cost.estimated,
      tradeLocked: isInTradeLock(item, now),
      tradeUnlockAt: item.tradeUnlockAt ?? null,
      offSale: isOffSale(item),
      requiredKeyName: kind === 'CASE' ? openingRules.caseKeyName(item.name) : null,
      compatibleKeyCount: kind === 'CASE' ? stockKeys.filter((key) => openingRules.keyMatchesCase(key.name, item.name)).length : 0,
      hasContents: label !== 'CAPSULE' && (contentCounts.get(item.catalogId) ?? 0) > 0,
    };
  });
  containers.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || Date.parse(a.acquiredAt) - Date.parse(b.acquiredAt) || a.itemId - b.itemId);
  return { containers, steamStore: steamStoreView() };
}

// "O que pode sair" de um recipiente do catálogo (existe mesmo que o usuário ainda não o tenha). Cápsulas não têm conteúdo no catálogo.
function getContents(catalogId) {
  const entry = catalogService.getCatalogItem(catalogId);
  if (!entry) throw new NotFoundError('Item do catálogo não encontrado.', 'CATALOG_ITEM_NOT_FOUND');
  const probe = { status: 'EM_ESTOQUE', catalogId: entry.id, name: entry.name, category: entry.category };
  const kind = openingRules.openingKindOf(probe, entry);
  if (!kind) throw unprocessable('ITEM_NOT_OPENABLE', 'Este item do catálogo não é uma caixa, cápsula, pacote ou terminal.', { params: { catalogId: entry.id } });
  const label = openingRules.containerKindLabel(probe, kind);
  const base = {
    catalogId: entry.id, name: entry.name, localizedName: entry.localizedName, imageUrl: entry.imageUrl, kind: label,
    officialOdds: label === 'CASE' ? openingRules.OFFICIAL_CASE_ODDS.map((row) => ({ ...row })) : null,
  };
  if (label === 'CAPSULE') return { ...base, available: false, unavailableReason: 'NO_CONTENTS', groups: [] };
  const members = CatalogItemCollection.findMembers('CRATE', [entry.id]);
  if (members.length === 0) {
    return { ...base, available: false, unavailableReason: CatalogItemCollection.countByKind().CRATE === 0 ? 'CATALOG_WITHOUT_COLLECTIONS' : 'NO_CONTENTS', groups: [] };
  }
  const groups = openingRules.groupContents(members);
  const views = new Map(catalogService.getCatalogItemsByIds(groups.flatMap((g) => g.items.flatMap((i) => i.catalogIds))).map((c) => [c.id, c]));
  return {
    ...base,
    available: true,
    unavailableReason: null,
    groups: groups.map((group) => ({
      ...group,
      items: group.items.map((item) => {
        const view = item.catalogIds.map((id) => views.get(id)).find((v) => v && v.imageUrl) ?? views.get(item.catalogIds[0]) ?? null;
        return { ...item, localizedName: view ? view.localizedName : null, imageUrl: view ? view.imageUrl : null };
      }),
    })),
  };
}

function parseDetail(operation) {
  try {
    return operation.detailJson ? JSON.parse(operation.detailJson) : {};
  } catch (err) {
    return {};
  }
}

// Valor de mercado já salvo (cache da 2.13, sem rede) dos itens obtidos que ainda estão em estoque: { cents | null, missing }. Só informativo.
function obtainedMarketValue(obtainedInStock, context, now) {
  if (obtainedInStock.length === 0) return { cents: null, missing: 0 };
  const componentsByItemId = ItemComponent.listByItemIds(obtainedInStock.map((item) => item.id));
  const catalogIds = new Set(obtainedInStock.map((item) => item.catalogId).filter((id) => !isNil(id)));
  for (const rows of componentsByItemId.values()) for (const row of rows) if (!isNil(row.catalogId)) catalogIds.add(row.catalogId);
  const catalogById = new Map(catalogService.getCatalogItemsByIds([...catalogIds]).map((c) => [c.id, c]));
  const index = buildValuationIndex({
    items: obtainedInStock, componentsByItemId, catalogById, costIndex: context.costIndex, fx: fxFromSettings(Setting.get()), now,
  });
  let cents = 0;
  let valued = 0;
  for (const item of obtainedInStock) {
    const valuation = index.get(item.id);
    if (valuation && valuation.status === 'OK') {
      cents += valuation.marketValueUsdCents;
      valued += 1;
    }
  }
  return { cents: valued > 0 ? cents : null, missing: obtainedInStock.length - valued };
}

// Histórico das aberturas (caixa, cápsula, pacote e terminal), da mais recente para a mais antiga, e o resumo das ATIVAS do mesmo filtro.
function listOpenings({ includeUndone = true, type = 'ALL' } = {}, { now = new Date() } = {}) {
  const emptySummary = {
    count: 0, spentUsdCents: 0, obtainedCount: 0, lostCount: 0, lossUsdCents: 0, estimated: false, obtainedInStockMarketValueUsdCents: null, marketValueMissingCount: 0,
    approxCurrency: null, approx: { spent: null, loss: null, marketValue: null },
  };
  const all = ItemOperation.listByKinds(OPENING_KINDS, { includeUndone }).map((operation) => {
    const detail = parseDetail(operation);
    return { operation, detail, containerKind: operation.kind === 'OPEN_TERMINAL' ? 'TERMINAL' : detail.container ?? 'CASE' };
  });
  const rows = all
    .filter((row) => type === 'ALL' || row.containerKind === type)
    .sort((a, b) => Date.parse(b.operation.occurredAt) - Date.parse(a.operation.occurredAt) || b.operation.id - a.operation.id);
  if (rows.length === 0) {
    const fx = fxFromSettings(Setting.get());
    return { openings: [], summary: { ...emptySummary, approxCurrency: displayCurrencyOf(fx), approx: { spent: approxOf(0, fx), loss: approxOf(0, fx), marketValue: null } } };
  }

  const links = ItemOperation.listLinksByOperationIds(rows.map((row) => row.operation.id));
  const linksByOperation = new Map();
  for (const link of links) {
    if (!linksByOperation.has(link.operationId)) linksByOperation.set(link.operationId, []);
    linksByOperation.get(link.operationId).push(link);
  }
  const itemsById = Item.findByIds(links.map((link) => link.itemId));
  const context = operationContext.loadOperationContext([...itemsById.values()]);
  const catalogById = new Map(catalogService.getCatalogItemsByIds([...itemsById.values()].map((i) => i.catalogId).filter((id) => !isNil(id))).map((c) => [c.id, c]));

  const summary = { ...emptySummary };
  const obtainedInStock = [];
  const openings = rows.map(({ operation, detail, containerKind }) => {
    const own = linksByOperation.get(operation.id) ?? [];
    const active = !operation.undoneAt;
    const consumed = own.filter((link) => link.role === 'CONSUMED').map((link) => itemsById.get(link.itemId) ?? null);
    const keyItem = containerKind === 'CASE' ? consumed.find((item) => item && openingRules.isKey(item)) ?? null : null;
    const containerItem = consumed.find((item) => item && item !== keyItem) ?? null;
    const createdLink = own.find((link) => link.role === 'CREATED');
    const created = createdLink ? itemsById.get(createdLink.itemId) ?? null : null;
    const undone = detail.undoneGenerated ?? null;
    const pool = active ? context.costIndex.poolOf(operation.id) : null;
    const bought = detail.decision === 'BUY';

    let paidPrice = null;
    if (bought && created && created.acquisitionType === 'COMPRA') {
      const cost = context.costIndex.effectiveOf(created);
      paidPrice = { cents: created.purchasePriceCents, currency: created.purchaseCurrency, usdCents: cost.ownUsdCents, estimated: ownCostUsd(created).estimated };
    } else if (bought && undone && undone.acquisitionType === 'COMPRA') {
      paidPrice = { cents: undone.purchasePriceCents, currency: undone.purchaseCurrency, usdCents: null, estimated: false };
    }
    const lost = operation.outcome === 'LOST';
    const totalSpentUsdCents = pool ? pool.usdCents + (paidPrice && paidPrice.usdCents !== null ? paidPrice.usdCents : 0) : null;
    const costEstimated = (pool ? pool.estimated : false) || (paidPrice ? paidPrice.estimated : false);

    if (active) {
      summary.count += 1;
      summary.spentUsdCents += totalSpentUsdCents;
      if (costEstimated) summary.estimated = true;
      if (created) {
        summary.obtainedCount += 1;
        if (created.status === 'EM_ESTOQUE') obtainedInStock.push(created);
      }
      if (lost) {
        summary.lostCount += 1;
        summary.lossUsdCents += pool.usdCents;
      }
    }

    const verdict = operationContext.assessUndo(operation, { ...context, componentRowsOf });
    const containerCatalog = containerItem && !isNil(containerItem.catalogId) ? catalogById.get(containerItem.catalogId) ?? null : null;
    return {
      operationId: operation.id,
      occurredAt: operation.occurredAt,
      undoneAt: operation.undoneAt ?? null,
      note: operation.note ?? null,
      containerKind,
      decision: detail.decision ?? null,
      container: { id: containerItem ? containerItem.id : null, name: containerItem ? containerItem.name : null, catalogId: containerItem ? containerItem.catalogId ?? null : null, imageUrl: containerCatalog ? containerCatalog.imageUrl : null },
      key: keyItem ? { id: keyItem.id, name: keyItem.name } : null,
      result: created
        ? { id: created.id, name: created.name, status: created.status, floatValue: created.floatValue ?? null, exterior: created.exterior ?? null, variant: created.variant ?? null }
        : undone ? { id: null, name: undone.name } : null,
      outcome: operation.outcome,
      consumedCostUsdCents: pool ? pool.usdCents : null,
      paidPrice,
      totalSpentUsdCents,
      lossUsdCents: lost && pool ? pool.usdCents : null,
      costEstimated,
      canUndo: verdict.undoable,
      undoBlockedReason: verdict.reason,
    };
  });
  const market = obtainedMarketValue(obtainedInStock, context, now);
  summary.obtainedInStockMarketValueUsdCents = market.cents;
  summary.marketValueMissingCount = market.missing;
  // "≈" na moeda de conversão (D225, D369 4.2): calculado aqui, o frontend não converte (D74).
  const fx = fxFromSettings(Setting.get());
  summary.approxCurrency = displayCurrencyOf(fx);
  summary.approx = {
    spent: approxOf(summary.spentUsdCents, fx), loss: approxOf(summary.lossUsdCents, fx),
    marketValue: market.cents === null ? null : approxOf(market.cents, fx),
  };
  return { openings, summary };
}

module.exports = { OPENING_TYPES, listOpenables, getContents, listOpenings, DECISIONS, MAX_NOTE_LENGTH, GENERATED_FORBIDDEN_FIELDS, getOpenOptions, openContainer };
