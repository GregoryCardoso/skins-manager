'use strict';

// Validação de FORMA das rotas de operações (D362 item 10). As regras (estado, limites, datas) ficam nos services.
const { AppError, ValidationError } = require('../errors/AppError');
const { isPlainObject, rejectUnknownFields } = require('./validationHelpers');
const { checkBody, ACQUISITION_FIELDS } = require('./itemValidators');
const { MAX_ANY_AMOUNT_CENTS, GENERATED_FORBIDDEN_FIELDS } = require('../config/constants');

const fail = (message, code, field) => new ValidationError(message, code, { field });

function wrap(fn) {
  return (req, res, next) => {
    try {
      fn(req);
      next();
    } catch (err) {
      next(err);
    }
  };
}

const isInt = (v) => typeof v === 'number' && Number.isSafeInteger(v);

// Campos de uma aplicação do estoque: `sourceItemId` obrigatório; `slot`, `wear`, `pattern` e `appliedAt` opcionais (nulo = ausente).
function checkApplyFields(body) {
  if (body.sourceItemId === undefined || body.sourceItemId === null) throw fail('Informe a unidade a aplicar (sourceItemId).', 'REQUIRED_FIELD', 'sourceItemId');
  if (!isInt(body.sourceItemId) || body.sourceItemId < 1) throw fail('A unidade a aplicar deve ser um identificador inteiro.', 'INVALID_FIELD', 'sourceItemId');
  if (body.slot !== undefined && body.slot !== null && !isInt(body.slot)) throw fail('O slot deve ser um número inteiro.', 'INVALID_FIELD', 'slot');
  if (body.pattern !== undefined && body.pattern !== null && !isInt(body.pattern)) throw fail('O pattern deve ser um número inteiro.', 'INVALID_FIELD', 'pattern');
  if (body.wear !== undefined && body.wear !== null && (typeof body.wear !== 'number' || !Number.isFinite(body.wear))) {
    throw fail('O desgaste deve ser um número.', 'INVALID_FIELD', 'wear');
  }
  if (body.appliedAt !== undefined && body.appliedAt !== null && typeof body.appliedAt !== 'string') throw fail('Data inválida.', 'INVALID_FIELD', 'appliedAt');
}

// POST /api/items/:id/apply-component
const validateApplyBody = wrap((req) => {
  const body = req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, ['sourceItemId', 'slot', 'wear', 'pattern', 'appliedAt']);
  checkApplyFields(body);
});

// POST /api/items/:id/components/:componentId/scrape-off
const validateScrapeBody = wrap((req) => {
  const body = req.body === undefined ? {} : req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, ['occurredAt']);
  if (body.occurredAt !== undefined && body.occurredAt !== null && typeof body.occurredAt !== 'string') throw fail('Data inválida.', 'INVALID_FIELD', 'occurredAt');
  req.body = body;
});

// POST /api/operations/:id/undo: corpo vazio `{}`.
const validateUndoBody = wrap((req) => {
  const body = req.body === undefined ? {} : req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, []);
});

// `:componentId` inteiro seguro >= 1.
function validateComponentIdParam(req, res, next) {
  const raw = req.params.componentId;
  const id = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(id) || id < 1) return next(new ValidationError('Identificador inválido.', 'INVALID_ID'));
  req.params.componentId = id;
  return next();
}

// Campos do item obtido na abertura (D363 item 4): os do cadastro, menos os de aquisição (que a operação define). Os de aquisição enviados
// são recusados com `INVALID_OPERATION_INPUT`, antes da validação de forma do resto.
const GENERATED_FIELDS = Object.fromEntries(Object.entries(ACQUISITION_FIELDS).filter(([key]) => !GENERATED_FORBIDDEN_FIELDS.includes(key)));
const MAX_NOTE_SHAPE = 2000; // o limite real (500) é do service; aqui só se evita texto gigante

// POST /api/items/:id/open
const validateOpenBody = wrap((req) => {
  const body = req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, ['keyItemId', 'openedAt', 'decision', 'generated', 'paidPriceCents', 'fxRateAtPurchase', 'note']);
  if (body.keyItemId !== undefined && body.keyItemId !== null && (!isInt(body.keyItemId) || body.keyItemId < 1)) {
    throw fail('A chave deve ser um identificador inteiro.', 'INVALID_FIELD', 'keyItemId');
  }
  if (body.openedAt !== undefined && body.openedAt !== null && typeof body.openedAt !== 'string') throw fail('Data inválida.', 'INVALID_FIELD', 'openedAt');
  if (body.decision !== undefined && body.decision !== null && typeof body.decision !== 'string') throw fail('Decisão inválida.', 'INVALID_FIELD', 'decision');
  if (body.paidPriceCents !== undefined && body.paidPriceCents !== null) {
    if (!isInt(body.paidPriceCents)) throw fail('O preço deve ser um número inteiro de centavos.', 'INVALID_FIELD', 'paidPriceCents');
    if (body.paidPriceCents > MAX_ANY_AMOUNT_CENTS) {
      throw new ValidationError('O valor excede o máximo permitido.', 'INVALID_AMOUNT', { field: 'paidPriceCents', params: { maxCents: MAX_ANY_AMOUNT_CENTS } });
    }
  }
  if (body.fxRateAtPurchase !== undefined && body.fxRateAtPurchase !== null && (typeof body.fxRateAtPurchase !== 'number' || !Number.isFinite(body.fxRateAtPurchase))) {
    throw fail('A cotação deve ser um número.', 'INVALID_FIELD', 'fxRateAtPurchase');
  }
  if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > MAX_NOTE_SHAPE)) {
    throw fail('Observação inválida.', 'INVALID_FIELD', 'note');
  }
  if (body.generated !== undefined && body.generated !== null) {
    if (!isPlainObject(body.generated)) throw fail('O item obtido deve ser um objeto.', 'INVALID_FIELD', 'generated');
    for (const field of GENERATED_FORBIDDEN_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body.generated, field)) {
        throw new AppError(422, 'INVALID_OPERATION_INPUT', 'O item obtido herda a aquisição da abertura; não informe este campo.', {
          field: `generated.${field}`, params: { reason: 'GENERATED_FIELD_NOT_ALLOWED', field },
        });
      }
    }
    checkBody(body.generated, GENERATED_FIELDS, 'create');
  }
});

// Porcentagem do pendurado: inteiro (forma); o intervalo 0..10000 é do service.
const checkShare = (value, field) => {
  if (value !== undefined && value !== null && !isInt(value)) throw fail('A porcentagem deve ser um número inteiro de pontos-base.', 'INVALID_FIELD', field);
};

// GET /api/items/:id/components/:componentId/detach-preview?hangingShareBp=
const validateDetachPreviewQuery = wrap((req) => {
  const raw = req.query.hangingShareBp;
  if (raw === undefined || raw === '') {
    req.validatedQuery = { hangingShareBp: null };
    return;
  }
  if (typeof raw !== 'string' || !/^-?\d+$/.test(raw)) throw fail('A porcentagem deve ser um número inteiro de pontos-base.', 'INVALID_FIELD', 'hangingShareBp');
  req.validatedQuery = { hangingShareBp: Number(raw) };
});

// POST /api/items/:id/components/:componentId/detach
const validateDetachBody = wrap((req) => {
  const body = req.body === undefined ? {} : req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, ['detachedAt', 'hangingShareBp', 'tradeUnlockAt', 'note']);
  checkShare(body.hangingShareBp, 'hangingShareBp');
  for (const field of ['detachedAt', 'tradeUnlockAt']) {
    if (body[field] !== undefined && body[field] !== null && typeof body[field] !== 'string') throw fail('Data inválida.', 'INVALID_FIELD', field);
  }
  if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > MAX_NOTE_SHAPE)) {
    throw fail('Observação inválida.', 'INVALID_FIELD', 'note');
  }
  req.body = body;
});

// POST /api/items/:id/convert-souvenir (D397): só a FORMA; `paidPriceCents` ausente vira PURCHASE_PRICE_REQUIRED no service; os stickers
// (campos, tipos e limites) são conferidos no service.
const validateConvertSouvenirBody = wrap((req) => {
  const body = req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, ['convertedAt', 'paidPriceCents', 'fxRateAtPurchase', 'stickers', 'tradeUnlockAt', 'note']);
  for (const field of ['convertedAt', 'tradeUnlockAt']) {
    if (body[field] !== undefined && body[field] !== null && typeof body[field] !== 'string') throw fail('Data inválida.', 'INVALID_FIELD', field);
  }
  if (body.paidPriceCents !== undefined && body.paidPriceCents !== null) {
    if (!isInt(body.paidPriceCents)) throw fail('O valor pago deve ser um número inteiro de centavos.', 'INVALID_FIELD', 'paidPriceCents');
    if (body.paidPriceCents > MAX_ANY_AMOUNT_CENTS) {
      throw new ValidationError('O valor excede o máximo permitido.', 'INVALID_AMOUNT', { field: 'paidPriceCents', params: { maxCents: MAX_ANY_AMOUNT_CENTS } });
    }
  }
  if (body.fxRateAtPurchase !== undefined && body.fxRateAtPurchase !== null && (typeof body.fxRateAtPurchase !== 'number' || !Number.isFinite(body.fxRateAtPurchase))) {
    throw fail('A cotação deve ser um número.', 'INVALID_FIELD', 'fxRateAtPurchase');
  }
  if (body.stickers !== undefined && body.stickers !== null && !Array.isArray(body.stickers)) throw fail('stickers deve ser uma lista.', 'INVALID_FIELD', 'stickers');
  if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > MAX_NOTE_SHAPE)) {
    throw fail('Observação inválida.', 'INVALID_FIELD', 'note');
  }
});

// POST /api/items/:id/seal-slab (D406): só a FORMA; `paidPriceCents` ausente vira PURCHASE_PRICE_REQUIRED no service.
const validateSealSlabBody = wrap((req) => {
  const body = req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, ['sealedAt', 'paidPriceCents', 'fxRateAtPurchase', 'tradeUnlockAt', 'note']);
  for (const field of ['sealedAt', 'tradeUnlockAt']) {
    if (body[field] !== undefined && body[field] !== null && typeof body[field] !== 'string') throw fail('Data inválida.', 'INVALID_FIELD', field);
  }
  if (body.paidPriceCents !== undefined && body.paidPriceCents !== null) {
    if (!isInt(body.paidPriceCents)) throw fail('O valor pago deve ser um número inteiro de centavos.', 'INVALID_FIELD', 'paidPriceCents');
    if (body.paidPriceCents > MAX_ANY_AMOUNT_CENTS) {
      throw new ValidationError('O valor excede o máximo permitido.', 'INVALID_AMOUNT', { field: 'paidPriceCents', params: { maxCents: MAX_ANY_AMOUNT_CENTS } });
    }
  }
  if (body.fxRateAtPurchase !== undefined && body.fxRateAtPurchase !== null && (typeof body.fxRateAtPurchase !== 'number' || !Number.isFinite(body.fxRateAtPurchase))) {
    throw fail('A cotação deve ser um número.', 'INVALID_FIELD', 'fxRateAtPurchase');
  }
  if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > MAX_NOTE_SHAPE)) {
    throw fail('Observação inválida.', 'INVALID_FIELD', 'note');
  }
});

// POST /api/items/:id/unseal-slab (D429): só a FORMA; corpo `{}` aceito (data = agora, trade lock = padrão).
const validateUnsealSlabBody = wrap((req) => {
  const body = req.body === undefined ? {} : req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, ['unsealedAt', 'tradeUnlockAt', 'note']);
  for (const field of ['unsealedAt', 'tradeUnlockAt']) {
    if (body[field] !== undefined && body[field] !== null && typeof body[field] !== 'string') throw fail('Data inválida.', 'INVALID_FIELD', field);
  }
  if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > MAX_NOTE_SHAPE)) {
    throw fail('Observação inválida.', 'INVALID_FIELD', 'note');
  }
  req.body = body;
});

module.exports = { validateUnsealSlabBody, validateSealSlabBody, validateConvertSouvenirBody, validateDetachPreviewQuery, validateDetachBody, validateOpenBody, validateApplyBody, validateScrapeBody, validateUndoBody, validateComponentIdParam, checkApplyFields };
