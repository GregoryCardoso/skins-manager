'use strict';

// Contrato de troca (Etapa 16, Revisão 40, D411 a D421; 2.2.3). As entradas vêm só do estoque do app (unidades `SKIN` `EM_ESTOQUE`);
// o usuário informa a skin que veio e o float real. As entradas viram `CONSUMIDO`, o resultado nasce `GERADO` na data do contrato, sem
// trade lock (as entradas em trade lock não entram), com o custo efetivo igual à SOMA dos custos efetivos de todas as entradas (pelo
// `costService`, sem gravar nada). Nada é pago: o saldo das lojas e o lucro real não mudam. A regra de composição e a chance ficam em
// `tradeUpRules` (puro); aqui só se carregam os dados, se grava e se monta a resposta.
const Item = require('../../models/Item');
const ItemComponent = require('../../models/ItemComponent');
const ItemOperation = require('../../models/ItemOperation');
const CatalogItemCollection = require('../../models/CatalogItemCollection');
const { runInTransaction } = require('../../models/modelHelpers');
const { AppError, ValidationError, NotFoundError, ConflictError } = require('../../errors/AppError');
const catalogService = require('../catalogService');
const itemService = require('../itemService');
const itemComponentService = require('../itemComponentService');
const { parseDate } = require('../dateUtils');
const { isOffSale } = require('../inventoryAgingService');
const { assertDate } = require('./operationDates');
const { normalizeNote, lowerBoundsWithLastOperation } = require('./operationInput');
const operationContext = require('./operationContext');
const rules = require('./tradeUpRules');
const { operationView: itemOperationView } = require('./itemOperationService');

const isNil = (v) => v === null || v === undefined;
const RESULT_FIELDS = Object.freeze(['catalogId', 'floatValue', 'paintSeed', 'inspectLink', 'assetId']);

const unprocessable = (code, message, extra) => new AppError(422, code, message, extra);

// Contrato recusado pelas regras: `reason` e os dados do erro vão em `params` (o frontend escolhe o texto pelo motivo).
function notAllowed(error) {
  const { reason, ...rest } = error;
  return unprocessable('TRADE_UP_NOT_ALLOWED', 'Este contrato de troca não é permitido.', { params: { reason, ...rest } });
}

// --- Carga dos dados ------------------------------------------------------------------------------

// Entradas pelos ids, na ordem informada: existe, não vendida, não consumida. `duplicates`: com `DUPLICATE_INPUT` na lista, recusa.
function loadInputItems(ids) {
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) throw notAllowed({ reason: 'DUPLICATE_INPUT', itemId: id });
    seen.add(id);
  }
  const found = Item.findByIds(ids);
  return ids.map((id) => {
    const item = found.get(id);
    if (!item) throw new NotFoundError('Item não encontrado.', 'ITEM_NOT_FOUND', { params: { itemId: id, role: 'INPUT' } });
    if (item.status === 'CONSUMIDO') throw new ConflictError('Esta unidade foi consumida: desfaça a operação antes.', 'ITEM_CONSUMED', { params: { itemId: id, role: 'INPUT' } });
    if (item.status !== 'EM_ESTOQUE') throw new ConflictError('O item não está em estoque.', 'ITEM_NOT_IN_STOCK', { params: { itemId: id, role: 'INPUT', status: item.status } });
    return item;
  });
}

// Grupos de cada item do catálogo: Map catalogId -> [{ kind, id, name }].
function groupsByCatalogId(catalogIds) {
  const out = new Map();
  for (const row of CatalogItemCollection.findByCatalogIds(catalogIds)) {
    if (!out.has(row.catalogId)) out.set(row.catalogId, []);
    out.get(row.catalogId).push({ kind: row.kind, id: row.groupId, name: row.groupName });
  }
  return out;
}

// Unidades prontas para as regras: item + entrada do catálogo (raridade e faixa de float) + grupos.
function buildUnits(items) {
  const entries = new Map(catalogService.getCatalogItemsByIds(items.map((i) => i.catalogId).filter((id) => !isNil(id))).map((c) => [c.id, c]));
  const groups = groupsByCatalogId([...entries.keys()]);
  return items.map((item) => {
    const entry = isNil(item.catalogId) ? null : entries.get(item.catalogId) ?? null;
    return {
      id: item.id, name: item.name, catalogId: item.catalogId ?? null, category: item.category, variant: item.variant ?? null,
      floatValue: item.floatValue ?? null, exterior: item.exterior ?? null, tradeUnlockAt: item.tradeUnlockAt ?? null, acquiredAt: item.acquiredAt,
      hasCatalog: entry !== null, rarity: entry ? entry.rarity ?? null : null, minFloat: entry ? entry.minFloat : null, maxFloat: entry ? entry.maxFloat : null,
      groups: entry ? groups.get(entry.id) ?? [] : [],
      entry,
    };
  });
}

// Membros dos grupos que as regras vão consultar: as coleções de quem não é Covert e as caixas dos Covert. Map 'KIND:id' -> { name, members }.
function loadPools(units) {
  const collections = new Set();
  const crates = new Set();
  for (const unit of units) {
    const covert = unit.rarity === 'Covert';
    for (const group of unit.groups) {
      if (covert && group.kind === 'CRATE') crates.add(group.id);
      else if (!covert && group.kind === 'COLLECTION') collections.add(group.id);
    }
  }
  const pools = new Map();
  for (const [kind, ids] of [['COLLECTION', collections], ['CRATE', crates]]) {
    if (ids.size === 0) continue;
    for (const row of CatalogItemCollection.findMembers(kind, [...ids])) {
      const key = rules.groupKey(kind, row.groupId);
      if (!pools.has(key)) pools.set(key, { name: row.groupName, members: [] });
      pools.get(key).members.push(row);
    }
  }
  return pools;
}

// Pendurado da unidade (chaveiro ou Sticker Slab): { kind, name } ou nulo.
function hangingOf(rows) {
  const row = rows.find((r) => itemComponentService.isDetachable(r.kind));
  return row ? { kind: row.kind, name: row.name } : null;
}

// --- Lista de candidatas ----------------------------------------------------------------------------

// Todas as `SKIN` em estoque, com o motivo das que não entram em nenhum contrato (avaliadas hoje: o trade lock vale em `now`).
function getCandidates({ now = new Date() } = {}) {
  const items = Item.findInStockByCategories(['SKIN']);
  const units = buildUnits(items);
  const poolsByGroup = loadPools(units);
  const context = operationContext.loadOperationContext(items);
  const rowsByItem = ItemComponent.listByItemIds(items.map((i) => i.id));
  return {
    units: units.map((unit, index) => {
      const item = items[index];
      const verdict = rules.unitEligibility(unit, { contractAt: now, poolsByGroup });
      const cost = context.costIndex.effectiveOf(item);
      return {
        id: unit.id,
        name: unit.name,
        localizedName: unit.entry ? unit.entry.localizedName : null,
        catalogId: unit.catalogId,
        imageUrl: unit.entry ? unit.entry.imageUrl : null,
        rarity: unit.rarity,
        groups: unit.groups,
        variant: unit.variant,
        floatValue: unit.floatValue,
        exterior: unit.exterior,
        acquiredAt: unit.acquiredAt,
        effectiveCostUsdCents: cost.effectiveUsdCents,
        costEstimated: cost.estimated,
        tradeUnlockAt: unit.tradeUnlockAt,
        saleState: isOffSale(item) ? 'OFF_SALE' : 'FOR_SALE',
        hanging: hangingOf(rowsByItem.get(item.id) ?? []),
        eligible: verdict.eligible,
        reason: verdict.reason,
      };
    }),
    catalogHasCollections: CatalogItemCollection.countByKind().COLLECTION > 0,
  };
}

// --- Simulação ---------------------------------------------------------------------------------------

// Enriquece os resultados com a imagem e o nome no idioma (só exibição).
function decorateOutcomes(outcomes) {
  const ids = outcomes.flatMap((o) => o.catalogIds);
  const views = new Map(catalogService.getCatalogItemsByIds(ids).map((c) => [c.id, c]));
  return outcomes.map((outcome) => {
    const withImage = outcome.catalogIds.map((id) => views.get(id)).find((v) => v && v.imageUrl) ?? views.get(outcome.catalogIds[0]) ?? null;
    return { ...outcome, localizedName: withImage ? withImage.localizedName : null, imageUrl: withImage ? withImage.imageUrl : null };
  });
}

// Chaveiros e Sticker Slabs pendurados nas entradas: perdidos para sempre com a arma (E16-Q6). [{ itemId, itemName, kind, name }].
function hangingLostOf(items, rowsByItem) {
  const lost = [];
  for (const item of items) {
    const hanging = hangingOf(rowsByItem.get(item.id) ?? []);
    if (hanging) lost.push({ itemId: item.id, itemName: item.name, kind: hanging.kind, name: hanging.name });
  }
  return lost;
}

// Avaliação comum à simulação e ao registro.
function evaluate(items, { contractAt, complete }) {
  const units = buildUnits(items);
  const poolsByGroup = loadPools(units);
  const result = rules.simulate(units, { contractAt, poolsByGroup, complete });
  const context = operationContext.loadOperationContext(items);
  let totalCostUsdCents = 0;
  let costEstimated = false;
  for (const item of items) {
    const cost = context.costIndex.effectiveOf(item);
    totalCostUsdCents = totalCostUsdCents === null || cost.effectiveUsdCents === null ? null : totalCostUsdCents + cost.effectiveUsdCents;
    if (cost.estimated) costEstimated = true;
  }
  const rowsByItem = ItemComponent.listByItemIds(items.map((i) => i.id));
  const hangingLost = hangingLostOf(items, rowsByItem);
  const warnings = [...result.warnings];
  if (hangingLost.length > 0) warnings.push({ type: 'HANGING_COMPONENT_LOST', itemIds: hangingLost.map((h) => h.itemId) });
  return { units, context, result: { ...result, outcomes: decorateOutcomes(result.outcomes), warnings }, totalCostUsdCents, costEstimated, hangingLost };
}

// Prévia (só leitura): `itemIds` de 1 a 10 unidades; com menos entradas que o exigido, `complete: false` e as chances são sobre as entradas
// já postas. `contractAt` (opcional, padrão `now`) é a data em que o trade lock das entradas é avaliado.
function simulate(itemIds, { now = new Date(), contractAt = null } = {}) {
  const items = loadInputItems(itemIds);
  const at = isNil(contractAt) ? now : parseDate(contractAt, 'Data do contrato', { field: 'contractAt' });
  const { result, totalCostUsdCents, costEstimated, hangingLost } = evaluate(items, { contractAt: at, complete: false });
  return {
    contractKind: result.contractKind,
    requiredCount: result.requiredCount,
    complete: result.complete,
    rarity: result.rarity,
    resultRarity: result.resultRarity,
    stattrak: result.stattrak,
    averageNormalizedFloat: result.averageNormalizedFloat,
    outcomes: result.outcomes,
    groups: result.groups,
    totalCostUsdCents,
    costEstimated,
    errors: result.errors,
    warnings: result.warnings,
    hangingLost,
  };
}

// --- Registro --------------------------------------------------------------------------------------

// Resultado informado: catálogo, float obrigatório, categoria compatível com o contrato. Devolve a entrada do catálogo.
function checkResultShape(result, evaluation) {
  const entry = catalogService.getCatalogItem(result.catalogId);
  if (!entry) throw new ValidationError('Item do catálogo não encontrado.', 'CATALOG_ITEM_NOT_FOUND', { field: 'result.catalogId' });
  if (isNil(result.floatValue)) throw unprocessable('FLOAT_REQUIRED', 'Informe o float da skin que veio do contrato.', { field: 'result.floatValue' });
  const gold = evaluation.contractKind === rules.CONTRACT_KINDS.COVERT_GOLD;
  const allowed = gold ? (evaluation.stattrak ? ['FACA'] : ['FACA', 'LUVA']) : ['SKIN'];
  if (!allowed.includes(entry.category)) {
    throw unprocessable('TRADE_UP_RESULT_INVALID', 'O item informado não pode sair deste contrato.', {
      field: 'result.catalogId', params: { reason: 'CATEGORY', category: entry.category, contractKind: evaluation.contractKind },
    });
  }
  return entry;
}

// `input`: { inputItemIds, contractAt?, result: { catalogId, floatValue, paintSeed?, inspectLink?, assetId? }, confirmUnexpectedResult?, note? }.
// Devolve { operation, resultItem, consumedIds, warnings, hangingLost }.
function register(input, { now = new Date() } = {}) {
  const created = runInTransaction(() => {
    const result = input.result;
    for (const key of Object.keys(result)) {
      if (!RESULT_FIELDS.includes(key)) throw new ValidationError(`Campo desconhecido: ${key}`, 'UNKNOWN_FIELD', { field: key });
    }
    if (isNil(result.catalogId)) throw new ValidationError('Informe a skin que veio do contrato.', 'REQUIRED_FIELD', { field: 'result.catalogId' });
    const note = normalizeNote(input.note);
    const items = loadInputItems(input.inputItemIds);
    const context = operationContext.loadOperationContext(items);

    // Data do contrato: não futura e não anterior à aquisição nem à operação mais recente de cada entrada.
    const requestedAt = isNil(input.contractAt) ? now : parseDate(input.contractAt, 'Data do contrato', { field: 'contractAt' });
    const lowerBounds = items.flatMap((item) => lowerBoundsWithLastOperation(item, context, 'BEFORE_INPUT_ACQUIRED'));
    const contractAt = assertDate(requestedAt, { now, lowerBounds, field: 'contractAt', errorField: 'contractAt' });
    const stamp = contractAt.toISOString();

    // Composição: as regras bloqueiam o que o jogo não aceita (a primeira falha vence).
    const evaluation = evaluate(items, { contractAt, complete: true });
    if (evaluation.result.errors.length > 0) throw notAllowed(evaluation.result.errors[0]);
    const { result: simulation } = evaluation;

    // Resultado: fora da lista simulada só com confirmação (o catálogo pode estar desatualizado).
    const entry = checkResultShape(result, simulation);
    const outcome = simulation.outcomes.find((o) => o.catalogIds.includes(entry.id)) ?? null;
    if (!outcome && input.confirmUnexpectedResult !== true) {
      throw new ConflictError('Esta skin não está entre os resultados possíveis deste contrato. Confirme se foi mesmo ela que veio.', 'TRADE_UP_RESULT_UNEXPECTED', {
        field: 'result.catalogId', params: { catalogId: entry.id },
      });
    }

    // Item novo: variante derivada (StatTrak só se todas as entradas são; nunca Souvenir), sem trade lock e com a aquisição da operação.
    const record = { ...result, variant: simulation.stattrak ? 'STATTRAK' : 'NORMAL' };
    const prepared = itemService.prepareItemRecord(record, { acquisition: { type: 'GERADO' }, acquiredAt: contractAt, now });
    const predictedFloat = rules.predictFloat(simulation.averageNormalizedFloat, entry.minFloat, entry.maxFloat);
    const detail = {
      contractKind: simulation.contractKind,
      rarity: simulation.rarity,
      resultRarity: simulation.resultRarity,
      stattrak: simulation.stattrak,
      inputIds: items.map((i) => i.id),
      averageNormalizedFloat: simulation.averageNormalizedFloat,
      predictedFloat: outcome ? outcome.predictedFloat : predictedFloat,
      outcomes: simulation.outcomes.map((o) => ({ catalogIds: o.catalogIds, name: o.name, probability: o.probability, predictedFloat: o.predictedFloat })),
      resultCatalogId: entry.id,
      resultExpected: Boolean(outcome),
      resultProbability: outcome ? outcome.probability : null,
    };
    const operation = ItemOperation.createOperation(
      { kind: 'TRADE_UP', outcome: 'TRANSFERRED', occurredAt: stamp, note, detailJson: JSON.stringify(detail) }, { now }
    );
    const resultItem = Item.create(prepared.record, { now });
    ItemOperation.createLink({ operationId: operation.id, itemId: resultItem.id, role: 'CREATED', costShareBp: null });
    for (const item of items) ItemOperation.createLink({ operationId: operation.id, itemId: item.id, role: 'CONSUMED', costShareBp: null });
    // Holding, trade lock e componentes das entradas ficam como estão: o desfazer as devolve iguais.
    for (const item of items) Item.update(item.id, { status: 'CONSUMIDO', consumedAt: stamp }, { now });
    return { operation, resultId: resultItem.id, consumedIds: items.map((i) => i.id), warnings: simulation.warnings, hangingLost: evaluation.hangingLost };
  });
  return {
    operation: itemOperationView(created.operation),
    resultItem: itemService.getItem(created.resultId, { now }),
    consumedIds: created.consumedIds,
    warnings: created.warnings,
    hangingLost: created.hangingLost,
  };
}

// --- Lista de contratos -----------------------------------------------------------------------------

const componentRowsOf = (itemId) => ItemComponent.listByItemIds([itemId]).get(itemId) ?? [];

function parseDetail(operation) {
  try {
    return operation.detailJson ? JSON.parse(operation.detailJson) : {};
  } catch (err) {
    return {};
  }
}

// Contratos registrados, do mais recente ao mais antigo (os desfeitos só com `includeUndone`).
function listContracts({ includeUndone = true } = {}) {
  const operations = ItemOperation.listByKind('TRADE_UP', { includeUndone });
  if (operations.length === 0) return { contracts: [] };
  const links = ItemOperation.listLinksByOperationIds(operations.map((op) => op.id));
  const itemsById = Item.findByIds(links.map((link) => link.itemId));
  const context = operationContext.loadOperationContext([...itemsById.values()]);
  const linksByOperation = new Map();
  for (const link of links) {
    if (!linksByOperation.has(link.operationId)) linksByOperation.set(link.operationId, []);
    linksByOperation.get(link.operationId).push(link);
  }
  return {
    contracts: operations.map((operation) => {
      const detail = parseDetail(operation);
      const own = linksByOperation.get(operation.id) ?? [];
      const verdict = operationContext.assessUndo(operation, { ...context, componentRowsOf });
      const active = !operation.undoneAt;
      const pool = active ? context.costIndex.poolOf(operation.id) : null;
      const createdLink = own.find((link) => link.role === 'CREATED');
      const created = createdLink ? itemsById.get(createdLink.itemId) ?? null : null;
      const undone = detail.undoneGenerated ?? null;
      return {
        operationId: operation.id,
        occurredAt: operation.occurredAt,
        undoneAt: operation.undoneAt ?? null,
        note: operation.note ?? null,
        contractKind: detail.contractKind ?? null,
        stattrak: Boolean(detail.stattrak),
        inputs: own.filter((link) => link.role === 'CONSUMED').map((link) => {
          const item = itemsById.get(link.itemId);
          return { id: link.itemId, name: item ? item.name : null, floatValue: item ? item.floatValue ?? null : null, variant: item ? item.variant ?? null : null };
        }),
        result: created
          ? { id: created.id, name: created.name, floatValue: created.floatValue ?? null, exterior: created.exterior ?? null, status: created.status }
          : { id: null, name: undone ? undone.name : null, floatValue: undone ? undone.floatValue ?? null : null, exterior: null, status: null },
        predictedFloat: detail.predictedFloat ?? null,
        resultProbability: detail.resultProbability ?? null,
        resultExpected: detail.resultExpected ?? null,
        costUsdCents: pool ? pool.usdCents : null,
        costEstimated: pool ? pool.estimated : false,
        canUndo: verdict.undoable,
        undoBlockedReason: verdict.reason,
      };
    }),
  };
}

module.exports = { RESULT_FIELDS, getCandidates, simulate, register, listContracts };
