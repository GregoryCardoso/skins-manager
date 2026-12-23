'use strict';

// Busca de preços sob demanda do craft (D439): só quando o usuário pede, em blocos pequenos, com as chaves calculadas aqui (o cliente nunca
// envia nomes de mercado). Não toca no `attempted`, no intervalo nem nas colunas `price_refresh_*` da rodada de abertura.
const {
  VALUATION_CALL_DELAY_MS, CRAFT_PRICE_BLOCK_KEYS, CRAFT_PRICE_BLOCK_TIMEOUT_MS, CRAFT_RATE_LIMIT_RESERVE,
} = require('../../config/constants');
const { ConflictError } = require('../../errors/AppError');
const integrationService = require('../integrationService');
const backupService = require('../backupService');
const importLock = require('../imports/importLock');
const valuationLock = require('../valuation/valuationLock');
const priceRateMemory = require('../valuation/priceRateMemory');
const { runPriceQueue } = require('../valuation/priceFetchQueue');
const { getSource, ACTIVE_VALUATION_SOURCE } = require('../valuation/valuationSources');
const craftService = require('./craftService');
const craftSuggestionService = require('./craftSuggestionService');

const isNil = (v) => v === null || v === undefined;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Pré-condições, nesta ordem e antes de qualquer rede. Devolve a chave da API.
function assertCanFetch(valuationSource) {
  const apiKey = integrationService.getApiKeyForCall(valuationSource.adapterSource);
  if (!apiKey) throw new ConflictError('Salve a chave do CSFloat primeiro.', 'CSFLOAT_API_KEY_REQUIRED');
  importLock.assertIdle();
  if (backupService.isExportInProgress()) {
    throw new ConflictError('Há uma exportação de backup em andamento. Aguarde terminar e tente de novo.', 'BACKUP_BUSY');
  }
  valuationLock.assertIdle();
  return apiKey;
}

// Um bloco: { requested, fetched, updated, notFound, remaining, stoppedBy, retryAt }. `requested` = fila no início do bloco.
// `queueOf()` calcula a fila do bloco (o cliente nunca envia nomes de mercado).
async function fetchBlock(queueOf, { now = new Date(), fetchFn, nowFn = Date.now, sleepFn = defaultSleep, source = ACTIVE_VALUATION_SOURCE } = {}) {
  const valuationSource = getSource(source);
  const queue = queueOf();
  const apiKey = assertCanFetch(valuationSource);
  const result = { requested: queue.length, fetched: 0, updated: 0, notFound: 0, remaining: queue.length, stoppedBy: null, retryAt: null };
  if (queue.length === 0) return result;

  // Limite lembrado já na reserva e reinício no futuro: nem chama a rede.
  const memory = priceRateMemory.get();
  if (!isNil(memory.remaining) && memory.remaining <= CRAFT_RATE_LIMIT_RESERVE && memory.resetAt && Date.parse(memory.resetAt) > now.getTime()) {
    return { ...result, stoppedBy: 'IMPORT_RATE_LIMITED', retryAt: memory.resetAt };
  }

  const release = valuationLock.acquire();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CRAFT_PRICE_BLOCK_TIMEOUT_MS);
  const deadlineAt = nowFn() + CRAFT_PRICE_BLOCK_TIMEOUT_MS;
  let run;
  try {
    // 1 s também entre a última chamada de um bloco e a primeira do seguinte.
    const initialDelayMs = isNil(memory.lastCallAt)
      ? 0
      : Math.min(VALUATION_CALL_DELAY_MS, Math.max(0, VALUATION_CALL_DELAY_MS - (nowFn() - memory.lastCallAt)));
    run = await runPriceQueue({
      queue, source, valuationSource, apiKey, now, fetchFn, nowFn, sleepFn, signal: controller.signal, deadlineAt, initialDelayMs,
      maxKeys: CRAFT_PRICE_BLOCK_KEYS, rateLimitReserve: CRAFT_RATE_LIMIT_RESERVE, fallbackMaxKeys: 1,
    });
  } finally {
    clearTimeout(timer);
    release();
  }

  let { stoppedBy, retryAt } = run;
  if (run.error) {
    if (controller.signal.aborted || nowFn() >= deadlineAt) {
      stoppedBy = 'VALUATION_DEADLINE';
      retryAt = null;
    } else if (run.error.code !== 'IMPORT_RATE_LIMITED' && run.fetched === 0) {
      throw run.error; // nada gravado no bloco: o erro da fonte sobe (502)
    }
  }
  return {
    ...result, fetched: run.fetched, updated: run.updated, notFound: run.notFound, remaining: queue.length - run.fetched, stoppedBy, retryAt,
  };
}

const fetchCraftPrices = (draft, options = {}) => fetchBlock(() => craftService.analyze(draft, { now: options.now }).queue, options);

// Preços que faltam nas sugestões (D440): o cálculo é refeito a cada bloco.
const fetchSuggestionPrices = ({ includeHolding }, options = {}) =>
  fetchBlock(() => craftSuggestionService.analyze({ includeHolding, now: options.now }).queue, options);

module.exports = { fetchCraftPrices, fetchSuggestionPrices };
