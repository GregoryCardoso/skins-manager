'use strict';

// Loja Steam do app e cotação padrão da moeda dela (D369, E-P2-Q45): usado pelo "Comprar" do terminal (openingService), pelo pagamento
// dos tokens da conversão em lembrança (souvenirConversionService) e pelo slab vazio da selagem (slabSealService).
const Item = require('../../models/Item');
const settingsService = require('../settingsService');
const itemService = require('../itemService');
const { isValidFxRate, fxFromSettings, rateOf } = require('../currencyService');
const { AppError } = require('../../errors/AppError');

const isNil = (v) => v === null || v === undefined;

function steamStoreView() {
  const store = settingsService.getSteamStore();
  return store ? { id: store.id, name: store.name, currency: store.currency } : null;
}

// Cotação padrão da moeda da loja Steam (D369): a das configurações; nula se a Steam é em USD ou se falta a cotação.
function steamDefaultFxRate(settings) {
  const store = settingsService.getSteamStore();
  if (!store || store.currency === 'USD') return null;
  const rate = rateOf(fxFromSettings(settings), store.currency);
  return isValidFxRate(rate) ? rate : null;
}

// Campos que a montagem da compra devolve e os nomes que o corpo da operação usa para eles (as telas mostram o erro no campo certo).
const PAYMENT_FIELD_MAP = Object.freeze({ purchasePriceCents: 'paidPriceCents' });

// Preço e cotação só valem junto com a compra: confere a forma (`allowed`: a operação paga alguma coisa) e devolve o campo que sobrou.
function checkSteamPaymentShape(input, { allowed }) {
  const hasPrice = !isNil(input.paidPriceCents) || !isNil(input.fxRateAtPurchase);
  if (hasPrice && !allowed) {
    return { field: isNil(input.paidPriceCents) ? 'fxRateAtPurchase' : 'paidPriceCents' };
  }
  return null;
}

// Monta (sem gravar) a unidade comprada na loja Steam, com as mesmas validações do cadastro, e remapeia o campo do erro de preço
// (`purchasePriceCents`) para o do corpo da operação (`paidPriceCents`).
function prepareSteamPayment(itemInput, { steamStore, paidPriceCents, fxRateAtPurchase = null, acquiredAt, now = new Date() }) {
  try {
    return itemService.prepareItemRecord(itemInput, {
      acquisition: { type: 'COMPRA', store: steamStore, priceCents: paidPriceCents, fxRate: isNil(fxRateAtPurchase) ? null : fxRateAtPurchase },
      acquiredAt, now,
    });
  } catch (err) {
    if (err instanceof AppError && typeof err.field === 'string' && PAYMENT_FIELD_MAP[err.field]) err.field = PAYMENT_FIELD_MAP[err.field];
    throw err;
  }
}

// Grava a unidade paga (tokens, slab vazio) já consumida pela operação: o saldo da Steam cai o valor e o custo vai para a arma/slab.
function createConsumedSteamPayment(name, { steamStore, paidPriceCents, fxRateAtPurchase = null, at, now = new Date() }) {
  const prepared = prepareSteamPayment({ category: 'OUTRO', name }, { steamStore, paidPriceCents, fxRateAtPurchase, acquiredAt: at, now });
  const unit = Item.create(prepared.record, { now });
  Item.update(unit.id, { status: 'CONSUMIDO', consumedAt: at.toISOString() }, { now });
  return unit;
}

module.exports = { steamStoreView, steamDefaultFxRate, checkSteamPaymentShape, prepareSteamPayment, createConsumedSteamPayment };
