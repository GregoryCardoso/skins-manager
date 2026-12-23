'use strict';

// Craft: contrato de troca hipotético (Etapa 17, D436 a D438; 2.2.4). Carrega os dados, valida, chama as regras do contrato
// (`tradeUpRules`, sem mudança) e a conta pura (`craftMath`). SÓ LEITURA: nada aqui grava itens, operações, saldos nem preços.
const Item = require('../../models/Item');
const ItemComponent = require('../../models/ItemComponent');
const MarketPrice = require('../../models/MarketPrice');
const Integration = require('../../models/Integration');
const Store = require('../../models/Store');
const Setting = require('../../models/Setting');
const { AppError, ValidationError } = require('../../errors/AppError');
const catalogService = require('../catalogService');
const { assertFloatInCatalogRange, deriveExterior, VARIANTS } = require('../itemAttributesService');
const { MAX_NAME_LENGTH } = require('../../config/constants');
const { isOffSale } = require('../inventoryAgingService');
const { fxFromSettings, toUsdBase, approxOf } = require('../currencyService');
const operationContext = require('../operations/operationContext');
const rules = require('../operations/tradeUpRules');
const { buildUnits, loadPools, decorateOutcomes, hangingOf } = require('../operations/tradeUpData');
const marketValueService = require('../valuation/marketValueService');
const valuationService = require('../valuation/valuationService');
const { buildPriceTarget } = require('../valuation/marketHashName');
const { ACTIVE_VALUATION_SOURCE } = require('../valuation/valuationSources');
const math = require('./craftMath');

const isNil = (v) => v === null || v === undefined;
const UNAVAILABLE_BY_STATUS = Object.freeze({ VENDIDO: 'SOLD', CONSUMIDO: 'CONSUMED' });

const unprocessable = (code, message, field, params) => new AppError(422, code, message, { field, ...(params ? { params } : {}) });

// --- Carga --------------------------------------------------------------------------------------

// Toda loja citada no craft precisa existir.
function assertStoresExist(draft, storesById) {
  const check = (id, field) => {
    if (!isNil(id) && !storesById.has(id)) throw new ValidationError('Loja não encontrada.', 'STORE_NOT_FOUND', { field });
  };
  check(draft.saleStoreId, 'saleStoreId');
  draft.inputs.forEach((input, n) => check(input.price?.storeId, `inputs[${n}].price.storeId`));
  (draft.outcomePrices ?? []).forEach((entry, n) => check(entry.storeId, `outcomePrices[${n}].storeId`));
}

// Skin do catálogo: o float é obrigatório. Variante que a skin não tem ou float fora da faixa do catálogo (sem faixa: 0 a 1) não são erro:
// a entrada fica indisponível (D443), para uma atualização do catálogo não impedir de abrir nem de salvar um craft.
function catalogInputState(input, entry, n) {
  if (isNil(input.floatValue)) throw unprocessable('FLOAT_REQUIRED', 'Informe o float da skin.', `inputs[${n}].floatValue`);
  const variant = input.variant ?? 'NORMAL';
  if ((variant === 'STATTRAK' && !entry.hasStattrak) || (variant === 'SOUVENIR' && !entry.hasSouvenir)) return 'NOT_VALID_IN_CATALOG';
  try {
    assertFloatInCatalogRange(input.floatValue, { minFloat: entry.minFloat ?? 0, maxFloat: entry.maxFloat ?? 1 });
  } catch (err) {
    if (!(err instanceof ValidationError)) throw err;
    return 'NOT_VALID_IN_CATALOG';
  }
  return null;
}

// Entradas na ordem enviada: { inputKey, source, input, item, entry, unavailable, duplicate }.
function loadSlots(draft) {
  const items = Item.findByIds(draft.inputs.filter((i) => i.source === 'STOCK' && !isNil(i.itemId)).map((i) => i.itemId));
  const catalogIds = [
    ...draft.inputs.filter((i) => i.source === 'CATALOG').map((i) => i.catalogId),
    ...[...items.values()].map((i) => i.catalogId).filter((id) => !isNil(id)),
  ];
  const entries = new Map(catalogService.getCatalogItemsByIds(catalogIds).map((c) => [c.id, c]));
  const seen = new Set();
  return draft.inputs.map((input, n) => {
    const slot = { inputKey: `i${n}`, source: input.source, input, item: null, entry: null, unavailable: null, duplicate: false };
    if (input.source === 'STOCK') {
      slot.item = isNil(input.itemId) ? null : items.get(input.itemId) ?? null;
      slot.unavailable = slot.item ? UNAVAILABLE_BY_STATUS[slot.item.status] ?? null : 'DELETED';
      slot.entry = slot.item && !isNil(slot.item.catalogId) ? entries.get(slot.item.catalogId) ?? null : null;
      if (!isNil(input.itemId)) {
        slot.duplicate = seen.has(input.itemId);
        seen.add(input.itemId);
      }
    } else {
      slot.entry = entries.get(input.catalogId) ?? null;
      if (!slot.entry) slot.unavailable = 'NOT_IN_CATALOG';
      else slot.unavailable = catalogInputState(input, slot.entry, n);
    }
    return slot;
  });
}

// Loja de venda padrão (E17-Q7): a escolhida; a da integração; a principal. As duas últimas só se ativas e de venda.
function resolveSaleStore(chosenId, storesById) {
  const usable = (store) => Boolean(store) && store.isActive && store.sellsHere !== false;
  if (!isNil(chosenId)) return { store: storesById.get(chosenId), source: 'CHOSEN' };
  const integration = Integration.get('CSFLOAT');
  const linked = integration && !isNil(integration.storeId) ? storesById.get(integration.storeId) : null;
  if (usable(linked)) return { store: linked, source: 'CSFLOAT' };
  const primary = Store.findPrimary();
  if (usable(primary)) return { store: storesById.get(primary.id), source: 'PRIMARY' };
  return { store: null, source: null };
}

// --- Entradas -----------------------------------------------------------------------------------

// A unidade como as regras esperam (`id` = inputKey).
function ruleSubject(slot) {
  const { item, entry, input, inputKey } = slot;
  if (slot.source === 'STOCK') {
    return {
      id: inputKey, name: item.name, catalogId: item.catalogId, category: item.category, variant: item.variant, floatValue: item.floatValue,
      exterior: item.exterior, tradeUnlockAt: item.tradeUnlockAt, acquiredAt: item.acquiredAt,
    };
  }
  return {
    id: inputKey, name: entry.name, catalogId: entry.id, category: entry.category, variant: input.variant ?? 'NORMAL',
    floatValue: input.floatValue, exterior: deriveExterior(input.floatValue), tradeUnlockAt: null, acquiredAt: null,
  };
}

const nativePrice = (price) => ({ cents: price.cents, currency: price.currency, storeId: price.storeId ?? null });

// Retrato enviado de uma unidade que já não existe.
function sentSnapshot(input) {
  return {
    name: typeof input.name === 'string' && input.name.trim() !== '' && input.name.length <= MAX_NAME_LENGTH ? input.name : null,
    variant: VARIANTS.includes(input.variant) ? input.variant : null,
    floatValue: Number.isFinite(input.floatValue) ? input.floatValue : null,
  };
}

const emptyCost = () => ({
  usdCents: null, approxCents: null, estimated: false, origin: null, native: null, pricedAt: null, isStale: false, missingReason: 'COST_UNAVAILABLE',
});

// Custo de uma unidade do estoque: o custo efetivo atual.
function stockCost(slot, env) {
  const cost = env.costIndex.effectiveOf(slot.item);
  const usdCents = cost.effectiveUsdCents ?? null;
  return {
    ...emptyCost(), usdCents, approxCents: approxOf(usdCents, env.fx), estimated: Boolean(cost.estimated), origin: 'EFFECTIVE',
    missingReason: usdCents === null ? 'COST_UNAVAILABLE' : null,
  };
}

// Custo de uma skin do catálogo: o preço digitado (vence) ou o do CSFloat.
function catalogCost(slot, env) {
  const { price } = slot.input;
  if (price) {
    const base = toUsdBase(price.cents, price.currency, env.fx);
    const usdCents = Number.isSafeInteger(base.usdCents) ? base.usdCents : null;
    return {
      ...emptyCost(), usdCents, approxCents: usdCents === null ? null : base.approxCents, estimated: base.estimated, origin: 'MANUAL',
      native: nativePrice(price), missingReason: usdCents === null ? 'FX_NOT_CONFIGURED' : null,
    };
  }
  const suggested = math.suggestSingle(env.lookup(ruleSubject(slot)), env.now);
  return {
    ...emptyCost(),
    usdCents: suggested.cents,
    approxCents: approxOf(suggested.cents, env.fx),
    origin: suggested.cents === null ? null : 'CSFLOAT',
    native: suggested.cents === null ? null : { cents: suggested.cents, currency: 'USD', storeId: null },
    pricedAt: suggested.pricedAt,
    isStale: suggested.isStale,
    missingReason: suggested.reason,
  };
}

// Venda alternativa de uma unidade do estoque: o preço digitado ou o valor de mercado da unidade (inclui o chaveiro), na loja do craft.
// { view, converted }.
function stockSale(slot, env) {
  const { price } = slot.input;
  if (price) {
    const net = math.netUsd(price.cents, price.currency, env.saleStore, env.fx);
    return {
      converted: net.converted,
      view: {
        priceCents: price.cents, currency: price.currency, origin: 'MANUAL', netUsdCents: net.netUsdCents, pricedAt: null, isStale: false,
        missingReason: net.reason,
      },
    };
  }
  const valuation = valuationService.valueUnit({
    item: slot.item, components: env.componentsByItemId.get(slot.item.id) ?? [], priceOf: env.priceOf, catalogById: env.catalogById,
    costIndex: env.costIndex, now: env.now,
  });
  const view = {
    priceCents: valuation.marketValueUsdCents, currency: 'USD', origin: 'CSFLOAT', netUsdCents: null, pricedAt: valuation.pricedAt,
    isStale: valuation.isStale, missingReason: valuation.reason,
  };
  if (valuation.status !== 'OK') return { converted: false, view };
  const net = math.netUsd(valuation.marketValueUsdCents, 'USD', env.saleStore, env.fx);
  const reason = net.reason ?? (valuation.isComplete ? null : 'HANGING_PRICE_MISSING');
  return {
    converted: reason === null && net.converted,
    view: { ...view, netUsdCents: reason === null ? net.netUsdCents : null, missingReason: reason },
  };
}

function inputView(slot, cost, sale) {
  const { item, entry, input } = slot;
  const stock = slot.source === 'STOCK';
  // STOCK sem unidade (excluída): vale o retrato enviado. Com `itemId` preenchido os campos não passam pelo validador (só o que for válido).
  const snapshot = stock && !item ? sentSnapshot(input) : {};
  const floatValue = stock ? (item ? item.floatValue : snapshot.floatValue) ?? null : input.floatValue ?? null;
  return {
    inputKey: slot.inputKey,
    source: slot.source,
    itemId: stock ? input.itemId : null,
    catalogId: stock ? item?.catalogId ?? null : input.catalogId,
    name: (stock ? item?.name ?? snapshot.name : entry?.name) ?? null,
    localizedName: entry?.localizedName ?? null,
    imageUrl: entry?.imageUrl ?? null,
    rarity: entry?.rarity ?? null,
    // Faixa de float da skin, para editar o float de um craft salvo sem nova consulta ao catálogo.
    minFloat: entry?.minFloat ?? null,
    maxFloat: entry?.maxFloat ?? null,
    variant: (stock ? (item ? item.variant : snapshot.variant) : input.variant ?? 'NORMAL') ?? null,
    floatValue,
    exterior: item ? item.exterior ?? null : floatValue === null ? null : deriveExterior(floatValue),
    tradeUnlockAt: item?.tradeUnlockAt ?? null,
    saleState: item && !slot.unavailable ? (isOffSale(item) ? 'OFF_SALE' : 'FOR_SALE') : null,
    unavailable: slot.unavailable,
    cost,
    sale,
  };
}

// --- Resultados ---------------------------------------------------------------------------------

// Alvos de preço de um resultado, um por item do catálogo (as fases do Doppler), com a linha do cache.
function outcomeCandidates(outcome, stattrak, env) {
  return outcome.catalogIds.map((catalogId) => {
    const entry = env.catalogById.get(catalogId);
    return {
      phase: entry.phase ?? null,
      ...env.lookup({
        category: entry.category, name: entry.name, variant: stattrak ? 'STATTRAK' : 'NORMAL', exterior: outcome.predictedExterior,
        phase: entry.phase, catalogId,
      }),
    };
  });
}

function outcomeView(outcome, stattrak, draft, env) {
  const typed = math.findOutcomePrice(draft.outcomePrices, outcome, stattrak);
  const candidates = outcomeCandidates(outcome, stattrak, env);
  const suggested = math.suggestPrice(candidates);
  const manual = typed?.price ?? null;
  let price = null;
  if (manual) {
    price = { cents: manual.cents, currency: manual.currency, origin: 'MANUAL', pricedAt: null, isStale: false, phase: null };
  } else if (suggested.row) {
    price = {
      cents: suggested.row.basePriceCents, currency: 'USD', origin: 'CSFLOAT', pricedAt: suggested.row.pricedAt,
      isStale: valuationService.isStaleRow(suggested.row, env.now), phase: suggested.phase,
    };
  }
  const storeId = typed?.storeId ?? null;
  const store = storeId === null ? env.saleStore : env.storesById.get(storeId);
  const net = price ? math.netUsd(price.cents, price.currency, store, env.fx) : { netUsdCents: null, reason: suggested.reason, converted: false };
  return {
    candidates,
    converted: net.converted,
    view: {
      outcomeKey: math.outcomeKey(outcome, stattrak),
      catalogIds: outcome.catalogIds,
      name: outcome.name,
      localizedName: outcome.localizedName,
      imageUrl: outcome.imageUrl,
      category: outcome.category,
      rarity: outcome.rarity,
      phases: outcome.phases,
      probability: outcome.probability,
      minFloat: outcome.minFloat,
      maxFloat: outcome.maxFloat,
      predictedFloat: outcome.predictedFloat,
      predictedExterior: outcome.predictedExterior,
      nearExteriorBoundary: math.isNearExteriorBoundary(outcome.predictedFloat),
      price,
      suggestedUsdCents: suggested.row ? suggested.row.basePriceCents : null,
      phasesWithoutPrice: suggested.phasesWithoutPrice,
      storeId,
      netUsdCents: net.netUsdCents,
      approxNetCents: approxOf(net.netUsdCents, env.fx),
      missingReason: net.reason,
    },
  };
}

// --- Chaves de preço (D439) ---------------------------------------------------------------------

// Chaves do craft sem repetição, com o menor nível: 1) skins do catálogo sem preço digitado; 2) resultados sem preço digitado (todas as
// fases; nenhum em PARTIAL ou BLOCKED); 3) unidades do estoque sem valor de venda digitado (a arma e o chaveiro pendurado).
function collectCraftTargets({ slots, outcomes, status, env }) {
  const byKey = new Map();
  const add = (subject, level) => {
    const target = buildPriceTarget(subject, { catalogById: env.catalogById });
    if (target.notPriceable) return;
    const current = byKey.get(target.priceKey);
    if (!current || level < current.level) byKey.set(target.priceKey, { ...target, level });
  };
  const open = slots.filter((s) => !s.unavailable && !s.input.price);
  for (const slot of open.filter((s) => s.source === 'CATALOG')) add(ruleSubject(slot), 1);
  if (status === 'INCOMPLETE' || status === 'COMPLETE') {
    for (const { candidates, view } of outcomes) {
      if (view.price?.origin === 'MANUAL') continue;
      for (const candidate of candidates) if (candidate.target) add(candidate.subject, 2);
    }
  }
  for (const slot of open.filter((s) => s.source === 'STOCK')) {
    add(slot.item, 3);
    for (const component of env.componentsByItemId.get(slot.item.id) ?? []) if (component.kind === 'CHARM') add(component, 3);
  }
  return [...byKey.values()];
}

// --- Avaliação ----------------------------------------------------------------------------------

// O que não depende do craft (lojas, preços em cache e cotações); a lista de crafts salvos carrega uma vez só.
function loadShared() {
  return {
    storesById: new Map(Store.findAll().map((s) => [s.id, s])),
    rows: new Map(MarketPrice.listBySource(ACTIVE_VALUATION_SOURCE).map((r) => [r.priceKey, r])),
    fx: fxFromSettings(Setting.get()),
  };
}

// Dados das unidades do estoque usados na conta (custo, pendurado, catálogo e preços). `catalogIds`: os demais ids a carregar.
// Usado pela avaliação do craft e pelas sugestões (D440), para as duas darem o mesmo número.
function makeEnv({ now, shared = loadShared(), stockItems, catalogIds = [] }) {
  const { storesById, rows, fx } = shared;
  const componentsByItemId = ItemComponent.listByItemIds(stockItems.map((i) => i.id));
  const ids = new Set([...catalogIds, ...stockItems.map((i) => i.catalogId)].filter((id) => !isNil(id)));
  for (const list of componentsByItemId.values()) for (const row of list) if (!isNil(row.catalogId)) ids.add(row.catalogId);
  const catalogById = new Map(catalogService.getCatalogItemsByIds([...ids]).map((c) => [c.id, c]));
  // Preço 0 no cache conta como NOT_FOUND.
  const priceOf = (key) => {
    const row = rows.get(key) ?? null;
    return row && row.basePriceCents === 0 ? { ...row, status: 'NOT_FOUND', basePriceCents: null, pricedAt: null } : row;
  };
  const env = {
    now, storesById, stockItems, componentsByItemId, catalogById, rows, priceOf, fx,
    costIndex: operationContext.loadCostIndex(stockItems),
  };
  // Alvo e linha do cache de um nome de mercado.
  env.lookup = (subject) => {
    const target = buildPriceTarget(subject, { catalogById: env.catalogById });
    if (target.notPriceable) return { subject, target: null, notPriceable: target.notPriceable, row: null };
    return { subject, target, notPriceable: null, row: priceOf(target.priceKey) };
  };
  return env;
}

function loadEnv(draft, { now, shared = loadShared() }) {
  assertStoresExist(draft, shared.storesById);
  const slots = loadSlots(draft);
  const stockItems = slots.filter((s) => s.source === 'STOCK' && !s.unavailable).map((s) => s.item);
  const env = makeEnv({ now, shared, stockItems, catalogIds: slots.map((s) => s.entry?.id) });
  return Object.assign(env, { slots });
}

// Avalia o craft (forma já validada). Devolve { evaluation, queue } (`queue`: as chaves que o botão de preços buscaria agora).
function analyze(draft, { now = new Date(), shared } = {}) {
  const env = loadEnv(draft, { now, shared });
  const { slots, storesById } = env;
  const sale = resolveSaleStore(draft.saleStoreId, storesById);
  env.saleStore = sale.store;

  const errors = [];
  for (const slot of slots) {
    if (slot.unavailable) errors.push({ reason: 'INPUT_UNAVAILABLE', inputKey: slot.inputKey, unavailable: slot.unavailable });
    else if (slot.duplicate) errors.push({ reason: 'DUPLICATE_INPUT', inputKey: slot.inputKey });
  }

  // Trade lock (E17-Q4): o contrato é avaliado na primeira data em que todas as unidades estariam liberadas.
  const possibleAt = new Date(Math.max(now.getTime(), ...env.stockItems.map((i) => (isNil(i.tradeUnlockAt) ? 0 : Date.parse(i.tradeUnlockAt)))));

  let simulation = {
    contractKind: null, requiredCount: null, rarity: null, resultRarity: null, stattrak: null, averageNormalizedFloat: null, groups: [], outcomes: [],
  };
  const warnings = [];
  if (errors.length === 0) {
    const units = buildUnits(slots.map(ruleSubject));
    const result = rules.simulate(units, { contractAt: possibleAt, poolsByGroup: loadPools(units), complete: false });
    simulation = { ...result, outcomes: decorateOutcomes(result.outcomes) };
    errors.push(...result.errors.map(({ itemId, ...rest }) => (itemId === undefined ? rest : { ...rest, inputKey: itemId })));
    warnings.push(...result.warnings.map(({ type, itemIds }) => ({ type, inputKeys: itemIds })));
    for (const entry of catalogService.getCatalogItemsByIds(simulation.outcomes.flatMap((o) => o.catalogIds))) env.catalogById.set(entry.id, entry);
  }

  const hangingLost = [];
  const lostKeys = [];
  for (const slot of slots) {
    if (slot.source !== 'STOCK' || slot.unavailable || slot.duplicate) continue;
    const hanging = hangingOf(env.componentsByItemId.get(slot.item.id) ?? []);
    if (!hanging) continue;
    hangingLost.push({ itemId: slot.item.id, itemName: slot.item.name, kind: hanging.kind, name: hanging.name });
    lostKeys.push(slot.inputKey);
  }
  if (lostKeys.length > 0) warnings.push({ type: 'HANGING_COMPONENT_LOST', inputKeys: lostKeys });

  const inputs = slots.map((slot) => {
    if (slot.unavailable) return { slot, cost: emptyCost(), sale: { view: null, converted: false } };
    if (slot.source === 'STOCK') return { slot, cost: stockCost(slot, env), sale: stockSale(slot, env) };
    return { slot, cost: catalogCost(slot, env), sale: { view: null, converted: false } };
  });
  const outcomes = simulation.outcomes.map((outcome) => outcomeView(outcome, simulation.stattrak, draft, env));

  const { status, totals, missing } = math.computeResult({
    blocked: errors.length > 0,
    requiredCount: simulation.requiredCount,
    inputs: inputs.map(({ slot, cost, sale: alternative }) => {
      const stock = slot.source === 'STOCK';
      return {
        inputKey: slot.inputKey,
        source: slot.source,
        costUsdCents: cost.usdCents,
        costEstimated: cost.estimated,
        costReason: cost.missingReason,
        // Skin do catálogo: a venda alternativa é o próprio custo (dinheiro que não seria gasto).
        saleUsdCents: stock ? alternative.view?.netUsdCents ?? null : cost.usdCents,
        saleReason: alternative.view?.missingReason ?? null,
        saleConverted: alternative.converted,
      };
    }),
    outcomes: outcomes.map(({ view, converted }) => ({ ...view, converted })),
  });

  const notForSale = [
    sale.source === 'CHOSEN' ? sale.store : null,
    ...outcomes.map(({ view }) => (view.storeId === null ? null : storesById.get(view.storeId))),
  ].filter((store) => store && (!store.isActive || store.sellsHere === false));
  for (const id of new Set(notForSale.map((s) => s.id))) warnings.push({ type: 'STORE_NOT_FOR_SALE', storeId: id });

  const queue = marketValueService.pickStale(collectCraftTargets({ slots, outcomes, status, env }), env.rows, now);
  const evaluation = {
    status,
    contractKind: simulation.contractKind,
    requiredCount: simulation.requiredCount,
    rarity: simulation.rarity,
    resultRarity: simulation.resultRarity,
    stattrak: simulation.stattrak,
    averageNormalizedFloat: simulation.averageNormalizedFloat,
    groups: simulation.groups,
    possibleFrom: possibleAt.getTime() > now.getTime() ? possibleAt.toISOString() : null,
    saleStore: sale.store ? { id: sale.store.id, name: sale.store.name, currency: sale.store.currency, source: sale.source } : null,
    inputs: inputs.map(({ slot, cost, sale: alternative }) => inputView(slot, cost, alternative.view)),
    outcomes: status === 'BLOCKED' ? [] : outcomes.map((o) => o.view),
    totals: math.withApproxTotals(totals, env.fx),
    missing,
    missingPriceCount: queue.length,
    errors,
    warnings,
    hangingLost,
  };
  return { evaluation, queue };
}

const evaluate = (draft, options) => analyze(draft, options).evaluation;

module.exports = { analyze, evaluate, loadShared, makeEnv, stockCost, stockSale, outcomeView, resolveSaleStore, sentSnapshot };
