// Parte comum dos corpos de "pagar na loja Steam do app": valor pago (na moeda da Steam) e cotação. Usada pela conversão em lembrança,
// pela selagem no Sticker Slab e pelo "Comprar" do terminal. Só valida o formato; as regras (teto, unidade mínima, cotação) são do backend.
import { invalidMoneyKey, moneyErrorParams } from '@/lib/currencies';
import { isAmbiguousDecimal, parseDecimalInput, parseMoneyToCents } from '@/lib/numberInput';

export interface SteamPaymentInput {
  priceText: string;
  fxText: string;
  // A cotação só se informa quando a loja Steam não é em USD.
  fxVisible: boolean;
  steamCurrency: string | undefined;
  locale: string;
}

export interface SteamPaymentError {
  key: string;
  params?: Record<string, string | number>;
}

export interface SteamPaymentPart {
  paidPriceCents?: number;
  fxRateAtPurchase?: number;
  errors: Partial<Record<'paidPriceCents' | 'fxRateAtPurchase', SteamPaymentError>>;
}

export function buildSteamPaymentPart(input: SteamPaymentInput): SteamPaymentPart {
  const { locale, steamCurrency } = input;
  const part: SteamPaymentPart = { errors: {} };
  const cents = parseMoneyToCents(input.priceText, locale, steamCurrency);
  if (cents === null) part.errors.paidPriceCents = { key: invalidMoneyKey(steamCurrency), params: moneyErrorParams(locale, steamCurrency) };
  else part.paidPriceCents = cents;
  if (input.fxVisible && input.fxText.trim() !== '') {
    const rate = parseDecimalInput(input.fxText, locale);
    if (rate === null) {
      part.errors.fxRateAtPurchase = isAmbiguousDecimal(input.fxText, locale)
        ? { key: 'fx.ambiguousInput', params: moneyErrorParams(locale, undefined) }
        : { key: 'itemForm.invalidNumber' };
    } else part.fxRateAtPurchase = rate;
  }
  return part;
}
