import { errorMessageFor } from '@/i18n/errorMessage';
import { formatDate, formatMoney } from '@/lib/format';
import { ApiRequestError } from '@/services/api';
import type { Currency } from '@/types/api';

type Loose = (key: string, params?: Record<string, string | number>) => string;

// Motivo de um valor que falta (`missingReason`). Desconhecido: o texto genérico.
export function missingText(tLoose: Loose, reason: string | null): string {
  const key = `crafts.missing.reasons.${reason ?? 'NOT_PRICEABLE'}`;
  const text = tLoose(key);
  return text === key ? tLoose('crafts.missing.reasons.NOT_PRICEABLE') : text;
}

// Erros da avaliação: o texto geral, menos o do float obrigatório, que no contrato fala da "skin que veio".
export function craftErrorMessage(error: unknown, tLoose: Loose, locale: string): string {
  if (error instanceof ApiRequestError && error.code === 'FLOAT_REQUIRED') return tLoose('crafts.add.floatRequired');
  return errorMessageFor(error, tLoose, locale);
}

// "US$ 10,00" e, com moeda de conversão, "(≈ R$ 55,00)". Nulo = "indisponível", nunca zero.
export function usdText(tLoose: Loose, locale: string, cents: number | null, approxCents: number | null = null, currency: Currency | null = null): string {
  if (cents === null) return tLoose('crafts.unavailableValue');
  const main = formatMoney(cents, 'USD', locale);
  return approxCents === null || currency === null ? main : `${main} (${tLoose('common.approx', { value: formatMoney(approxCents, currency, locale) })})`;
}

// Origem e data de um preço: "digitado" ou "CSFloat, 20/12 10:00", com o aviso de preço velho.
export function priceSourceText(tLoose: Loose, locale: string, price: { origin: 'MANUAL' | 'CSFLOAT'; pricedAt: string | null; isStale: boolean }): string {
  if (price.origin === 'MANUAL') return tLoose('crafts.price.typed');
  const base = price.pricedAt ? tLoose('crafts.price.csfloatAt', { date: formatDate(price.pricedAt, locale) }) : tLoose('crafts.price.csfloat');
  return price.isStale ? `${base} · ${tLoose('crafts.price.stale')}` : base;
}
