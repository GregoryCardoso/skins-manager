'use strict';

// Validação de FORMA do `CraftDraft` (D442). Catálogo, variante, float, lojas e estado das unidades ficam no `craftService`.
const {
  CRAFT_MAX_INPUTS, CRAFT_MAX_OUTCOME_PRICES, CURRENCIES, CATALOG_ID_MAX_LENGTH, MAX_NAME_LENGTH, maxAmountCents,
} = require('../config/constants');
const { ValidationError } = require('../errors/AppError');
const { assertAmountPrecision } = require('../services/currencyService');
const { VARIANTS, EXTERIORS } = require('../services/itemAttributesService');
const { isNil, isPlainObject, rejectUnknownFields } = require('./validationHelpers');

const fail = (message, code, field) => new ValidationError(message, code, { field });
const invalid = (field) => fail(`Campo inválido: ${field}`, 'INVALID_FIELD', field);
const required = (field) => fail(`O campo ${field} é obrigatório.`, 'REQUIRED_FIELD', field);

const isId = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;
const isText = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max;

function checkKeys(value, allowed, path) {
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown) throw fail(`Campo desconhecido: ${path}${unknown}`, 'UNKNOWN_FIELD', `${path}${unknown}`);
}

function checkStoreId(value, field) {
  if (!isNil(value) && !isId(value)) throw invalid(field);
}

// Price = { cents, currency, storeId? } (`storeId` só nas entradas). `min`: 0 no preço de compra, 1 no de venda.
function checkPrice(price, path, { min, withStore }) {
  if (isNil(price)) return;
  if (!isPlainObject(price)) throw invalid(path);
  checkKeys(price, withStore ? ['cents', 'currency', 'storeId'] : ['cents', 'currency'], `${path}.`);
  if (isNil(price.cents)) throw required(`${path}.cents`);
  if (isNil(price.currency)) throw required(`${path}.currency`);
  if (!CURRENCIES.includes(price.currency)) throw fail('Moeda inválida.', 'INVALID_CURRENCY', `${path}.currency`);
  if (!Number.isSafeInteger(price.cents) || price.cents < min || price.cents > maxAmountCents(price.currency)) {
    throw fail('Valor inválido.', 'INVALID_AMOUNT', `${path}.cents`);
  }
  assertAmountPrecision(price.cents, price.currency, `${path}.cents`);
  checkStoreId(price.storeId, `${path}.storeId`);
}

function checkVariant(value, field) {
  if (!isNil(value) && !VARIANTS.includes(value)) throw fail('Variante inválida.', 'INVALID_VARIANT', field);
}

function checkFloat(value, field) {
  if (!isNil(value) && (typeof value !== 'number' || !Number.isFinite(value))) throw invalid(field);
}

function checkInput(input, n) {
  const path = `inputs[${n}]`;
  if (!isPlainObject(input)) throw invalid(path);
  if (input.source === 'STOCK') {
    checkKeys(input, ['source', 'itemId', 'name', 'variant', 'floatValue', 'price'], `${path}.`);
    if (input.itemId === undefined) throw required(`${path}.itemId`);
    if (input.itemId === null) {
      // Retrato da unidade que já não existe: só é lido neste caso.
      if (isNil(input.name)) throw required(`${path}.name`);
      if (!isText(input.name, MAX_NAME_LENGTH)) throw invalid(`${path}.name`);
      checkVariant(input.variant, `${path}.variant`);
      checkFloat(input.floatValue, `${path}.floatValue`);
    } else if (!isId(input.itemId)) throw invalid(`${path}.itemId`);
    checkPrice(input.price, `${path}.price`, { min: 1, withStore: true });
    return;
  }
  if (input.source === 'CATALOG') {
    checkKeys(input, ['source', 'catalogId', 'floatValue', 'variant', 'price'], `${path}.`);
    if (isNil(input.catalogId)) throw required(`${path}.catalogId`);
    if (!isText(input.catalogId, CATALOG_ID_MAX_LENGTH)) throw invalid(`${path}.catalogId`);
    checkVariant(input.variant, `${path}.variant`);
    checkFloat(input.floatValue, `${path}.floatValue`);
    checkPrice(input.price, `${path}.price`, { min: 0, withStore: true });
    return;
  }
  if (isNil(input.source)) throw required(`${path}.source`);
  throw invalid(`${path}.source`);
}

function checkOutcomePrice(entry, n) {
  const path = `outcomePrices[${n}]`;
  if (!isPlainObject(entry)) throw invalid(path);
  checkKeys(entry, ['catalogId', 'exterior', 'stattrak', 'price', 'storeId'], `${path}.`);
  if (isNil(entry.catalogId)) throw required(`${path}.catalogId`);
  if (!isText(entry.catalogId, CATALOG_ID_MAX_LENGTH)) throw invalid(`${path}.catalogId`);
  if (!isNil(entry.exterior) && !EXTERIORS.includes(entry.exterior)) throw invalid(`${path}.exterior`);
  if (typeof entry.stattrak !== 'boolean') throw invalid(`${path}.stattrak`);
  checkPrice(entry.price, `${path}.price`, { min: 1, withStore: false });
  checkStoreId(entry.storeId, `${path}.storeId`);
}

function checkDraft(craft) {
  if (!isPlainObject(craft)) throw invalid('craft');
  rejectUnknownFields(craft, ['saleStoreId', 'inputs', 'outcomePrices']);
  checkStoreId(craft.saleStoreId, 'saleStoreId');
  if (isNil(craft.inputs)) throw required('inputs');
  if (!Array.isArray(craft.inputs) || craft.inputs.length < 1 || craft.inputs.length > CRAFT_MAX_INPUTS) throw invalid('inputs');
  craft.inputs.forEach(checkInput);
  if (isNil(craft.outcomePrices)) return;
  if (!Array.isArray(craft.outcomePrices) || craft.outcomePrices.length > CRAFT_MAX_OUTCOME_PRICES) throw invalid('outcomePrices');
  craft.outcomePrices.forEach(checkOutcomePrice);
}

// Corpo `{ craft }`. `missingCode`: o código quando `craft` não vem.
const validateCraftBody = (missingCode) => (req, res, next) => {
  try {
    const body = req.body;
    if (!isPlainObject(body)) throw fail('O corpo da requisição deve ser um objeto JSON.', 'INVALID_BODY');
    rejectUnknownFields(body, ['craft']);
    if (isNil(body.craft)) throw fail('O campo craft é obrigatório.', missingCode, 'craft');
    checkDraft(body.craft);
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = {
  validateEvaluateBody: validateCraftBody('REQUIRED_FIELD'),
  // Na 17.4 o corpo passa a aceitar `suggestions` no lugar de `craft` (exatamente um, senão INVALID_FIELD).
  validateFetchBody: validateCraftBody('INVALID_FIELD'),
  checkDraft,
};
