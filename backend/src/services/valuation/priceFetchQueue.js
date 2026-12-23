'use strict';

// Laço de chamadas de preço (extraído do `runRound`, D442), usado pela rodada de abertura e pela busca do craft. Em série; cada preço é
// gravado ao chegar. Não pega a trava nem controla o prazo (quem chama cria o `signal` e o `deadlineAt`).
const { VALUATION_CALL_DELAY_MS } = require('../../config/constants');
const { UpstreamError } = require('../../errors/AppError');
const MarketPrice = require('../../models/MarketPrice');
const priceRateMemory = require('./priceRateMemory');

// `queue`: [{ marketHashName, paintIndex, priceKey }]. `maxKeys`: teto de chaves deste bloco. `rateLimitReserve`: com `remaining` nela, para.
// `fallbackMaxKeys`: teto quando a fonte não manda os headers de limite. `initialDelayMs`: espera antes da 1.ª chamada.
// Devolve { fetched, updated, notFound, stoppedBy, retryAt, error } (`error`: o `UpstreamError` que parou o laço).
async function runPriceQueue({
  queue, source, valuationSource, apiKey, now, fetchFn, nowFn, sleepFn, signal, deadlineAt, rateLimitReserve, fallbackMaxKeys,
  maxKeys = Infinity, initialDelayMs = 0,
}) {
  const out = { fetched: 0, updated: 0, notFound: 0, stoppedBy: null, retryAt: null, error: null };
  const limit = Math.min(queue.length, maxKeys);
  for (let i = 0; i < limit; i += 1) {
    const delay = i > 0 ? VALUATION_CALL_DELAY_MS : initialDelayMs;
    if (delay > 0) {
      await sleepFn(delay, signal);
      if (nowFn() >= deadlineAt) { out.stoppedBy = 'VALUATION_DEADLINE'; break; }
    }
    const target = queue[i];
    let found;
    try {
      found = await valuationSource.fetchReference({
        marketHashName: target.marketHashName, paintIndex: target.paintIndex, apiKey, fetchFn, totalSignal: signal,
        totalDeadlineAt: deadlineAt, nowFn, sleepFn,
      });
    } catch (err) {
      priceRateMemory.markCall(nowFn());
      if (!(err instanceof UpstreamError)) throw err;
      out.error = err;
      out.stoppedBy = err.code;
      if (err.params && err.params.retryAt) out.retryAt = err.params.retryAt;
      if (err.code === 'IMPORT_RATE_LIMITED') priceRateMemory.recordLimit({ remaining: 0, resetAt: out.retryAt });
      break;
    }
    priceRateMemory.markCall(nowFn());
    const rate = found.rateLimit;
    const remaining = rate ? rate.remaining : null;
    priceRateMemory.recordLimit({ remaining, resetAt: rate ? rate.resetAt ?? null : null });
    MarketPrice.upsertResult({
      source, priceKey: target.priceKey, marketHashName: target.marketHashName, paintIndex: target.paintIndex, status: found.status,
      basePriceCents: found.basePriceCents, referenceQuantity: found.referenceQuantity, sourceUpdatedAt: found.sourceUpdatedAt,
    }, now);
    out.fetched += 1;
    if (found.status === 'OK') out.updated += 1;
    else out.notFound += 1;
    if (i + 1 >= queue.length) break;
    if (remaining !== null && remaining <= rateLimitReserve) {
      out.stoppedBy = 'IMPORT_RATE_LIMITED';
      out.retryAt = rate.resetAt ?? null;
      break;
    }
    if (remaining === null && out.fetched >= fallbackMaxKeys) {
      out.stoppedBy = 'VALUATION_FALLBACK_LIMIT';
      break;
    }
  }
  return out;
}

module.exports = { runPriceQueue };
