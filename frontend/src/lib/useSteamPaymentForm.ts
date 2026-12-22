'use client';

import { useState } from 'react';
import { useLocale } from '@/i18n/I18nProvider';
import { formatDecimalInput } from '@/lib/numberInput';
import type { Currency } from '@/types/api';

type PaymentField = 'paidPriceCents' | 'fxRateAtPurchase';

// Estado do valor pago e da cotação na loja Steam do app, comum aos modais de conversão em lembrança, selagem no slab e abertura de
// terminal. A cotação padrão vem da prévia do backend; o que o usuário digitar vale. `active`: só mostra a cotação quando o pagamento vale
// (no terminal, só ao comprar). `fieldProps` devolve as props do `SteamPaymentFields`.
export function useSteamPaymentForm(steamStore: { name: string; currency: Currency } | null, defaultFxRate: number | null, { active = true } = {}) {
  const locale = useLocale();
  const [priceText, setPriceText] = useState('');
  const [fxTyped, setFxTyped] = useState<string | null>(null);
  const fxText = fxTyped ?? (defaultFxRate !== null ? formatDecimalInput(defaultFxRate, locale) : '');
  const fxVisible = active && steamStore !== null && steamStore.currency !== 'USD';

  const fieldProps = (errors: Partial<Record<PaymentField, string>>, clearError: (field: PaymentField) => void, disabled: boolean) => ({
    steamStore: steamStore as { name: string; currency: Currency },
    priceText,
    priceError: errors.paidPriceCents,
    onPriceChange: (text: string) => {
      setPriceText(text);
      clearError('paidPriceCents');
    },
    fxVisible,
    fxText,
    fxError: errors.fxRateAtPurchase,
    fxDefault: defaultFxRate,
    onFxChange: (text: string) => {
      setFxTyped(text);
      clearError('fxRateAtPurchase');
    },
    disabled,
  });

  return { priceText, fxText, fxVisible, steamCurrency: steamStore?.currency, fieldProps };
}
