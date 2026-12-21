'use client';

import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { dateToLocalInput, nowLocalInput } from '@/lib/dateInput';
import { formatDate, formatMoney } from '@/lib/format';
import { formatDecimalInput } from '@/lib/numberInput';
import { itemDisplayName } from '@/lib/itemName';
import { queryKeys } from '@/lib/queryKeys';
import { buildSealSlabBody, formFieldFor, type SealSlabFormError } from '@/lib/slabSeal';
import { useInvalidate } from '@/lib/useInvalidate';
import { ApiRequestError, getSlabSealOptions, sealSlab } from '@/services/api';
import type { ItemView } from '@/types/api';
import itemStyles from './item/item.module.css';
import ItemImage from './ItemImage';
import SteamPaymentFields from './SteamPaymentFields';
import Banner from './ui/Banner';
import Button from './ui/Button';
import Dialog from './ui/Dialog';
import FormErrorSummary, { type FormErrorItem } from './ui/FormErrorSummary';
import Spinner from './ui/Spinner';
import TextField from './ui/TextField';

interface Props {
  // O sticker em estoque que será selado.
  item: ItemView;
  onClose: () => void;
  onDone: (message: string) => void;
  onGone: () => void;
}

type FieldName = 'paidPriceCents' | 'fxRateAtPurchase' | 'sealedAt' | 'tradeUnlockAt' | 'note';
const OWN_FIELDS: FieldName[] = ['paidPriceCents', 'fxRateAtPurchase', 'sealedAt', 'tradeUnlockAt', 'note'];
const MAX_NOTE = 500;

// Selar no Sticker Slab (15.3, D407): o sticker entra num slab vazio comprado no jogo (valor pago na loja Steam do app) e vira um
// "Sticker Slab | X" no estoque. Toda a regra (elegibilidade, datas, custo, saldo) é do backend; a prévia e os erros vêm dele.
// Para pendurar o slab numa arma, o caminho é o "Aplicar do estoque" da arma (a mensagem de sucesso lembra).
export default function SealSlabModal({ item, onClose, onDone, onGone }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const formId = useId();

  const optionsQuery = useQuery({
    queryKey: queryKeys.items.slabSealOptions(item.id),
    queryFn: ({ signal }) => getSlabSealOptions(item.id, signal),
  });
  const options = optionsQuery.data ?? null;
  const steamStore = options?.steamStore ?? null;

  const [priceText, setPriceText] = useState('');
  const [fxTyped, setFxTyped] = useState<string | null>(null);
  const [typedAt, setTypedAt] = useState<string | null>(null);
  const sealedAtText = typedAt ?? nowLocalInput();
  const [tradeUnlockText, setTradeUnlockText] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [attempt, setAttempt] = useState(0);
  const [topError, setTopError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const clearError = (field: FieldName) => setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
  const showErrors = (next: Partial<Record<FieldName, string>>) => {
    setErrors(next);
    setAttempt((n) => n + 1);
  };

  const fxDefault = options?.defaultFxRate ?? null;
  const fxText = fxTyped ?? (fxDefault !== null ? formatDecimalInput(fxDefault, locale) : '');
  const fxVisible = steamStore !== null && steamStore.currency !== 'USD';

  const translate = (error: SealSlabFormError) => tLoose(error.key, error.params);

  const showApiError = (err: unknown) => {
    if (err instanceof ApiRequestError && err.code === 'ITEM_NOT_FOUND') {
      onGone();
      return;
    }
    // Os erros de preço do backend usam o nome de campo da COMPRA (`purchasePriceCents`): caem no campo do valor pago.
    const field = err instanceof ApiRequestError ? formFieldFor(err.field) : null;
    const message = err instanceof ApiRequestError && err.code === 'STEAM_STORE_REQUIRED' ? t('slabSealForm.noSteamStore') : errorMessageFor(err, tLoose, locale);
    if (field && (OWN_FIELDS as string[]).includes(field)) {
      showErrors({ [field]: message });
      setTopError(null);
    } else {
      setErrors({});
      setTopError(message);
    }
    // O sticker pode ter mudado em outra aba (vendido, já selado, loja Steam trocada): recarrega a prévia e as listas.
    if (err instanceof ApiRequestError && ['ITEM_NOT_IN_STOCK', 'ITEM_CONSUMED', 'SLAB_SEAL_NOT_ALLOWED', 'STEAM_STORE_REQUIRED'].includes(err.code)) {
      invalidate('item.sealSlab');
    }
  };

  const perform = () => {
    if (!options || !steamStore) return;
    const built = buildSealSlabBody({ priceText, fxText, fxVisible, steamCurrency: steamStore.currency, sealedAtText, tradeUnlockText, note, locale });
    if (!built.ok) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const [field, error] of Object.entries(built.errors)) if (error) next[field as FieldName] = translate(error);
      showErrors(next);
      return;
    }
    setErrors({});
    setTopError(null);
    setSaving(true);
    sealSlab(item.id, built.body)
      .then(() => {
        invalidate('item.sealSlab');
        onDone(`${t('slabSealForm.success', { name: itemDisplayName(item) })} ${t('slabSealForm.hangHint')}`);
      })
      .catch((err: unknown) => {
        setSaving(false);
        showApiError(err);
      });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!saving) perform();
  };

  const canSubmit = !saving && options !== null && options.eligible && steamStore !== null;

  const fieldLabel = (field: string): string => {
    switch (field) {
      case 'paidPriceCents': return t('openForm.price', { currency: steamStore?.currency ?? 'USD' });
      case 'fxRateAtPurchase': return t('openForm.fx', { currency: steamStore?.currency ?? '' });
      case 'sealedAt': return t('slabSealForm.sealedAt');
      case 'tradeUnlockAt': return t('slabSealForm.tradeLock');
      case 'note': return t('slabSealForm.note');
      default: return field;
    }
  };
  const summaryItems: FormErrorItem[] = Object.entries(errors)
    .filter(([, message]) => Boolean(message))
    .map(([field, message]) => ({ field, label: fieldLabel(field), message: message as string }));

  const stickerCost = options?.sticker.effectiveCostUsdCents ?? null;
  const slabName = options?.slab ? options.slab.localizedName ?? options.slab.name : null;

  return (
    <Dialog
      title={t('slabSealForm.title', { name: itemDisplayName(item) })}
      size="lg"
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" loading={saving} disabled={!canSubmit}>
            {saving ? t('common.saving') : t('slabSealForm.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} className={itemStyles.form} onSubmit={submit} noValidate>
        <FormErrorSummary key={attempt} errors={summaryItems} />
        {topError && <Banner tone="danger">{topError}</Banner>}
        <div className={itemStyles.chosen}>
          <ItemImage category={item.category} url={item.catalog?.imageUrl} size={48} />
          <div className={itemStyles.chosenText}>
            <strong className={itemStyles.chosenName}>{itemDisplayName(item)}</strong>
            {slabName && <span className={itemStyles.muted}>{`→ ${slabName}`}</span>}
          </div>
        </div>
        <p className={itemStyles.muted}>{t('slabSealForm.intro')}</p>

        {optionsQuery.isPending && <Spinner size="sm" />}
        {optionsQuery.error && (
          <Banner tone="danger" onRetry={() => { void optionsQuery.refetch(); }}>{errorMessageFor(optionsQuery.error, tLoose, locale)}</Banner>
        )}

        {options && !options.eligible && (
          <Banner tone="warning" announce={false}>{tLoose(`errorReasons.SLAB_SEAL_NOT_ALLOWED_${options.reason ?? ''}`)}</Banner>
        )}

        {options && options.eligible && (
          <>
            <section className={itemStyles.section} aria-label={t('slabSealForm.paymentTitle')}>
              <h3 className={itemStyles.sectionTitle}>{t('slabSealForm.paymentTitle')}</h3>
              {steamStore ? (
                <>
                  <SteamPaymentFields
                    steamStore={steamStore}
                    priceText={priceText}
                    priceError={errors.paidPriceCents}
                    onPriceChange={(text) => {
                      setPriceText(text);
                      clearError('paidPriceCents');
                    }}
                    fxVisible={fxVisible}
                    fxText={fxText}
                    fxError={errors.fxRateAtPurchase}
                    fxDefault={fxDefault}
                    onFxChange={(text) => {
                      setFxTyped(text);
                      clearError('fxRateAtPurchase');
                    }}
                    disabled={saving}
                  />
                  <p className={itemStyles.muted}>{t('slabSealForm.paymentHint')}</p>
                </>
              ) : (
                <Banner tone="warning" announce={false} action={{ label: t('openForm.goToStores'), href: '/stores' }}>
                  {t('slabSealForm.noSteamStore')}
                </Banner>
              )}
            </section>

            <TextField
              label={t('slabSealForm.sealedAt')}
              name="sealedAt"
              type="datetime-local"
              max={dateToLocalInput(new Date())}
              value={sealedAtText}
              error={errors.sealedAt}
              disabled={saving}
              hint={t('slabSealForm.earliestHint', { date: formatDate(options.earliestDate, locale) })}
              onChange={(value) => {
                setTypedAt(value);
                clearError('sealedAt');
              }}
            />
            <TextField
              label={t('slabSealForm.tradeLock')}
              name="tradeUnlockAt"
              type="datetime-local"
              value={tradeUnlockText}
              error={errors.tradeUnlockAt}
              disabled={saving}
              optional
              onChange={(value) => {
                setTradeUnlockText(value);
                clearError('tradeUnlockAt');
              }}
            />
            <TextField
              label={t('slabSealForm.note')}
              name="note"
              value={note}
              error={errors.note}
              disabled={saving}
              maxLength={MAX_NOTE}
              optional
              onChange={(value) => {
                setNote(value);
                clearError('note');
              }}
            />

            <Banner tone="info" announce={false}>
              {t('slabSealForm.summary', { cost: stickerCost === null ? t('common.none') : formatMoney(stickerCost, 'USD', locale) })}
            </Banner>
          </>
        )}
      </form>
    </Dialog>
  );
}
