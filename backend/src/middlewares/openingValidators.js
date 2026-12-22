'use strict';

// Validação de FORMA das rotas de leitura da aba de abertura de caixas (D423). As regras ficam no `openingService`.
const { ValidationError } = require('../errors/AppError');
const { CATALOG_ID_MAX_LENGTH } = require('../config/constants');
const { OPENING_TYPES } = require('../services/operations/openingService');

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const fail = (message, field) => new ValidationError(message, 'INVALID_QUERY', { field });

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

// GET /api/openings/contents?catalogId=crate-4001
const validateContentsQuery = wrap((req) => {
  const id = req.query.catalogId;
  if (typeof id !== 'string' || id.length === 0 || id.length > CATALOG_ID_MAX_LENGTH || !ID_PATTERN.test(id)) {
    throw fail('Informe catalogId com o identificador do item do catálogo.', 'catalogId');
  }
  req.validatedQuery = { catalogId: id };
});

// GET /api/openings?includeUndone=true|false&type=ALL|CASE|CAPSULE|PACKAGE|TERMINAL (padrões true e ALL)
const validateListQuery = wrap((req) => {
  const { includeUndone, type } = req.query;
  if (includeUndone !== undefined && includeUndone !== 'true' && includeUndone !== 'false') throw fail('includeUndone deve ser true ou false.', 'includeUndone');
  if (type !== undefined && (typeof type !== 'string' || !OPENING_TYPES.includes(type))) throw fail(`type deve ser um de: ${OPENING_TYPES.join(', ')}.`, 'type');
  req.validatedQuery = { includeUndone: includeUndone !== 'false', type: type === undefined ? 'ALL' : type };
});

module.exports = { validateContentsQuery, validateListQuery };
