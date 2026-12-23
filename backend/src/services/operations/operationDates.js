'use strict';

// Validação comum das datas das operações (D362 item 4, D363 item 4): não futura (dia de São Paulo), não anterior à aquisição das
// unidades envolvidas e, na aplicação retroativa, não posterior à venda. Erro `OPERATION_DATE_INVALID` com `params.reason`.
// O campo do formulário só tem precisão de minuto (D433): data informada no mesmo minuto do limite inferior mais recente, e antes dele, vale
// como esse limite (diferença sempre menor que 1 minuto, nunca no futuro). Quem chama grava a data DEVOLVIDA, não a informada.
const { AppError, ValidationError } = require('../../errors/AppError');
const { assertNotFutureDay } = require('../inventoryAgingService');

const MINUTE_MS = 60000;
const minuteOf = (ms) => Math.floor(ms / MINUTE_MS);

const invalidDate = (message, reason, extra = {}, field = 'appliedAt') =>
  new AppError(422, 'OPERATION_DATE_INVALID', message, { field, params: { reason, ...extra } });

// `field`: campo do `assertNotFutureDay` (como era na 10.3); `errorField`: o campo informado no erro da operação.
function assertDate(date, { now, lowerBounds = [], soldAt = null, field = 'appliedAt', errorField = 'appliedAt' }) {
  try {
    assertNotFutureDay(date, now, { code: 'OPERATION_DATE_INVALID', message: 'A data não pode ser futura.', field });
  } catch (err) {
    if (err instanceof ValidationError) throw invalidDate('A data não pode ser futura.', 'FUTURE', {}, errorField);
    throw err;
  }
  const latest = Math.max(...lowerBounds.map(({ at }) => Date.parse(at))); // -Infinity sem limites
  const roundsUp = date.getTime() < latest && latest <= now.getTime() && minuteOf(date.getTime()) === minuteOf(latest);
  const effective = roundsUp ? new Date(latest) : date;
  for (const { reason, at } of lowerBounds) {
    if (effective.getTime() >= Date.parse(at)) continue;
    // Operação ativa mais recente da unidade: o limite vem como `occurredAt`; os demais são datas de aquisição (`acquiredAt`).
    if (reason === 'BEFORE_LAST_OPERATION') throw invalidDate('A data não pode ser anterior à última operação da unidade.', reason, { occurredAt: at }, errorField);
    throw invalidDate('A data não pode ser anterior à aquisição das unidades.', reason, { acquiredAt: at }, errorField);
  }
  if (soldAt !== null && effective.getTime() > Date.parse(soldAt)) {
    throw invalidDate('A data não pode ser posterior à venda da arma.', 'AFTER_SALE', { soldAt }, errorField);
  }
  return effective;
}

module.exports = { invalidDate, assertDate };
