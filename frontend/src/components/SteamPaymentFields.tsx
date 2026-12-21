'use client';

import { useLocale, useT } from '@/i18n/I18nProvider';
import { formatDecimalInput } from '@/lib/numberInput';
import type { Currency } from '@/types/api';
import itemStyles from './item/item.module.css';
import NumberField from './ui/NumberField';

interface Props {
  // Loja Steam do app (vem da prévia do backend); a moeda do valor pago é a dela.
  steamStore: { name: string; currency: Currency };
  priceText: string;
  priceError?: string;
  onPriceChange: (text: string) => void;
  // Cotação USD→moeda da Steam: só aparece quando a Steam não é em USD (`fxVisible`); o padrão vem do backend.
  fxVisible: boolean;
  fxText: string;
  fxError?: string;
  fxDefault: number | null;
  onFxChange: (text: string) => void;
  disabled?: boolean;
}

// Valor pago na loja Steam do app, na moeda dela, com a cotação quando não é USD. Compartilhado pelo "Comprar" do terminal
// (OpenContainerModal, 10.4) e pela conversão em lembrança (ConvertSouvenirModal, 15.2). Mesmos textos nos dois (`openForm.*`).
export default function SteamPaymentFields({ steamStore, priceText, priceError, onPriceChange, fxVisible, fxText, fxError, fxDefault, onFxChange, disabled = false }: Props) {
  const t = useT();
  const locale = useLocale();
  return (
    <>
      <p className={itemStyles.muted}>{t('openForm.steamStore', { store: steamStore.name, currency: steamStore.currency })}</p>
      <div className={itemStyles.grid}>
        <NumberField
          kind="money"
          currency={steamStore.currency}
          label={t('openForm.price', { currency: steamStore.currency })}
          name="paidPriceCents"
          value={priceText}
          error={priceError}
          required
          disabled={disabled}
          onValueChange={onPriceChange}
        />
        {fxVisible && (
          <NumberField
            kind="decimal"
            label={t('openForm.fx', { currency: steamStore.currency })}
            name="fxRateAtPurchase"
            value={fxText}
            error={fxError}
            disabled={disabled}
            hint={fxDefault !== null ? t('openForm.fxDefault', { rate: formatDecimalInput(fxDefault, locale) }) : null}
            onValueChange={onFxChange}
          />
        )}
      </div>
    </>
  );
}
