'use strict';

// Validação de FORMA das rotas de contratos de troca (D418). As regras (composição, estado, datas) ficam nos services.
const { ValidationError } = require('../errors/AppError');
const { isPlainObject, rejectUnknownFields } = require('./validationHelpers');
const { checkBody, ACQUISITION_FIELDS } = require('./itemValidators');
const { parseDate } = require('../services/dateUtils');

const MAX_SIMULATION_IDS = 10;
const MAX_REGISTER_IDS = 50; // o service responde COUNT para mais de 10 (a forma só evita uma lista gigante)
const MAX_NOTE_SHAPE = 2000; // o limite real (500) é do service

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

const isId = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;

// Campos do item que veio do contrato: só os que o usuário informa (aquisição, variante e trade lock vêm do contrato).
const RESULT_SPEC = {
  catalogId: { ...ACQUISITION_FIELDS.catalogId, required: true },
  floatValue: ACQUISITION_FIELDS.floatValue,
  paintSeed: ACQUISITION_FIELDS.paintSeed,
  inspectLink: ACQUISITION_FIELDS.inspectLink,
  assetId: ACQUISITION_FIELDS.assetId,
};

// GET /api/trade-ups/simulation?itemIds=1,2,3&contractAt=
const validateSimulationQuery = wrap((req) => {
  const raw = req.query.itemIds;
  if (typeof raw !== 'string' || raw.trim() === '') throw fail('Informe de 1 a 10 ids em itemIds.', 'INVALID_QUERY', 'itemIds');
  const parts = raw.split(',');
  if (parts.length > MAX_SIMULATION_IDS || !parts.every((p) => /^\d+$/.test(p) && isId(Number(p)))) {
    throw fail('itemIds deve ter de 1 a 10 ids inteiros positivos separados por vírgula.', 'INVALID_QUERY', 'itemIds');
  }
  const itemIds = parts.map(Number);
  if (new Set(itemIds).size !== itemIds.length) throw fail('itemIds não pode ter ids repetidos.', 'INVALID_QUERY', 'itemIds');
  let contractAt = null;
  if (req.query.contractAt !== undefined && req.query.contractAt !== '') {
    if (typeof req.query.contractAt !== 'string') throw fail('Data inválida.', 'INVALID_QUERY', 'contractAt');
    contractAt = parseDate(req.query.contractAt, 'Data do contrato', { field: 'contractAt' });
  }
  req.validatedQuery = { itemIds, contractAt };
});

// GET /api/trade-ups?includeUndone=true|false (padrão true)
const validateListQuery = wrap((req) => {
  const raw = req.query.includeUndone;
  if (raw !== undefined && raw !== 'true' && raw !== 'false') throw fail('includeUndone deve ser true ou false.', 'INVALID_QUERY', 'includeUndone');
  req.validatedQuery = { includeUndone: raw !== 'false' };
});

// POST /api/trade-ups
const validateRegisterBody = wrap((req) => {
  const body = req.body;
  if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
  rejectUnknownFields(body, ['inputItemIds', 'contractAt', 'result', 'confirmUnexpectedResult', 'note']);
  const ids = body.inputItemIds;
  if (ids === undefined || ids === null) throw fail('O campo inputItemIds é obrigatório.', 'REQUIRED_FIELD', 'inputItemIds');
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_REGISTER_IDS || !ids.every(isId)) {
    throw fail('inputItemIds deve ser uma lista de ids inteiros positivos.', 'INVALID_FIELD', 'inputItemIds');
  }
  if (body.result === undefined || body.result === null) throw fail('O campo result é obrigatório.', 'REQUIRED_FIELD', 'result');
  if (!isPlainObject(body.result)) throw fail('O resultado deve ser um objeto.', 'INVALID_FIELD', 'result');
  checkBody(body.result, RESULT_SPEC, 'create');
  if (body.contractAt !== undefined && body.contractAt !== null && typeof body.contractAt !== 'string') throw fail('Data inválida.', 'INVALID_FIELD', 'contractAt');
  if (body.confirmUnexpectedResult !== undefined && typeof body.confirmUnexpectedResult !== 'boolean') {
    throw fail('confirmUnexpectedResult deve ser verdadeiro ou falso.', 'INVALID_FIELD', 'confirmUnexpectedResult');
  }
  if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > MAX_NOTE_SHAPE)) {
    throw fail('Observação inválida.', 'INVALID_FIELD', 'note');
  }
});

module.exports = { validateSimulationQuery, validateListQuery, validateRegisterBody };
