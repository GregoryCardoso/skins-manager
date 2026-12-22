import { describe, expect, test } from 'vitest';
import { buildSteamPaymentPart } from './steamPayment';

const base = { priceText: '', fxText: '', fxVisible: false, steamCurrency: 'USD', locale: 'en' };

describe('buildSteamPaymentPart', () => {
  test('USD: só o valor, em centavos; sem cotação', () => {
    expect(buildSteamPaymentPart({ ...base, priceText: '2.5' })).toEqual({ paidPriceCents: 250, errors: {} });
  });
  test('BRL com cotação visível: valor e cotação; cotação vazia não vai no corpo', () => {
    expect(buildSteamPaymentPart({ ...base, steamCurrency: 'BRL', fxVisible: true, priceText: '10', fxText: '5.4' })).toEqual({ paidPriceCents: 1000, fxRateAtPurchase: 5.4, errors: {} });
    expect(buildSteamPaymentPart({ ...base, steamCurrency: 'BRL', fxVisible: true, priceText: '10' })).toEqual({ paidPriceCents: 1000, errors: {} });
  });
  test('valor vazio e cotação inválida geram erros por campo', () => {
    const part = buildSteamPaymentPart({ ...base, steamCurrency: 'BRL', fxVisible: true, fxText: 'abc' });
    expect(part.paidPriceCents).toBeUndefined();
    expect(part.errors.paidPriceCents?.key).toBeTruthy();
    expect(part.errors.fxRateAtPurchase?.key).toBe('itemForm.invalidNumber');
  });
  test('JPY: decimal é recusado', () => {
    expect(buildSteamPaymentPart({ ...base, steamCurrency: 'JPY', priceText: '12.5' }).errors.paidPriceCents).toBeDefined();
  });
});
