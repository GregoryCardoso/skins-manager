'use strict';

// Entradas comuns das operações (conversão em lembrança, selagem, abertura, separação, aplicação): observação, trade lock informado e
// limite inferior da data (aquisição das unidades e operação ativa mais recente da unidade). Sem banco.
const { AppError } = require('../../errors/AppError');
const { parseDate } = require('../dateUtils');
const { invalidDate } = require('./operationDates');

const isNil = (v) => v === null || v === undefined;
const MAX_NOTE_LENGTH = 500;

// Observação (opcional): texto aparado, vazio = nulo, no máximo MAX_NOTE_LENGTH.
function normalizeNote(note) {
  if (isNil(note)) return null;
  const text = String(note).trim();
  if (text.length > MAX_NOTE_LENGTH) {
    throw new AppError(422, 'FIELD_TOO_LONG', `A observação deve ter no máximo ${MAX_NOTE_LENGTH} caracteres.`, { field: 'note', params: { maxLength: MAX_NOTE_LENGTH } });
  }
  return text === '' ? null : text;
}

// "Sem bloqueio" é a liberação na mesma data da operação. Se a data da operação foi ajustada dentro do minuto (`assertDate`, D433), uma
// liberação entre a data informada (`requestedAt`) e a efetiva (`operatedAt`) acompanha a efetiva.
function alignTradeUnlock(tradeUnlockAt, { operatedAt, requestedAt }) {
  const time = tradeUnlockAt.getTime();
  return time >= requestedAt.getTime() && time < operatedAt.getTime() ? operatedAt : tradeUnlockAt;
}

// Liberação da troca informada (opcional): data válida e não anterior à operação. `reason`/`message` identificam a operação. Devolve Date ou null.
function parseTradeUnlock(value, { operatedAt, requestedAt = operatedAt, reason, message }) {
  if (isNil(value)) return null;
  const informed = parseDate(value, 'Data de liberação da troca', { field: 'tradeUnlockAt' });
  const tradeUnlockAt = alignTradeUnlock(informed, { operatedAt, requestedAt });
  if (tradeUnlockAt.getTime() < operatedAt.getTime()) {
    throw invalidDate(message, reason, { tradeUnlockAt: tradeUnlockAt.toISOString() }, 'tradeUnlockAt');
  }
  return tradeUnlockAt;
}

// Limites inferiores da data de uma operação sobre `item`: a aquisição dele (`acquiredReason`) e a operação ativa mais recente dele
// (a ordem por id do custo e do desfazer tem de coincidir com a ordem das datas). `extra`: outros limites da operação.
function lowerBoundsWithLastOperation(item, context, acquiredReason, extra = []) {
  const bounds = [{ reason: acquiredReason, at: item.acquiredAt }, ...extra];
  const latestId = context.latestOpIdByItem.get(item.id);
  const latest = latestId === undefined ? null : context.opsById.get(latestId);
  if (latest) bounds.push({ reason: 'BEFORE_LAST_OPERATION', at: latest.occurredAt });
  return bounds;
}

// Data mais antiga permitida entre os limites (ISO).
function earliestDateOf(bounds) {
  return new Date(Math.max(...bounds.map((b) => Date.parse(b.at)))).toISOString();
}

module.exports = { MAX_NOTE_LENGTH, normalizeNote, alignTradeUnlock, parseTradeUnlock, lowerBoundsWithLastOperation, earliestDateOf };
