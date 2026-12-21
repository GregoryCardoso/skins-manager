'use strict';

// Loja Steam do app e cotação padrão da moeda dela (D369, E-P2-Q45): usado pelo "Comprar" do terminal (openingService) e pelo pagamento
// dos tokens da conversão em lembrança (souvenirConversionService). Só leitura.
const settingsService = require('../settingsService');
const { isValidFxRate, fxFromSettings, rateOf } = require('../currencyService');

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

module.exports = { steamStoreView, steamDefaultFxRate };
