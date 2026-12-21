'use client';

import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { dateToLocalInput, localInputToIso, nowLocalInput } from '@/lib/dateInput';
import { formatDate, formatMoney } from '@/lib/format';
import { formatDecimalInput } from '@/lib/numberInput';
import { itemDisplayName } from '@/lib/itemName';
import { queryKeys } from '@/lib/queryKeys';
import {
  MAX_SOUVENIR_STICKERS, SUGGESTED_STICKER_LABELS, buildConvertSouvenirBody, initialSouvenirStickers, stickerLabelKey, type SouvenirFormError, type SouvenirStickerChoice,
} from '@/lib/souvenir';
import { useInvalidate } from '@/lib/useInvalidate';
import { ApiRequestError, convertToSouvenir, getSouvenirOptions } from '@/services/api';
import type { CatalogItem, ItemView } from '@/types/api';
import { Chosen } from './item/ComponentsPanel';
import CatalogCombobox from './item/CatalogCombobox';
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
  // A arma em estoque que será convertida.
  item: ItemView;
  onClose: () => void;
  onDone: (message: string) => void;
  onGone: () => void;
}

type FieldName = 'paidPriceCents' | 'fxRateAtPurchase' | 'convertedAt' | 'tradeUnlockAt' | 'note' | 'stickers';
const OWN_FIELDS: FieldName[] = ['paidPriceCents', 'fxRateAtPurchase', 'convertedAt', 'tradeUnlockAt', 'note', 'stickers'];
const MAX_NOTE = 500;

// Converter em lembrança (Souvenir-O-Matic; 15.2, D398): a arma Normal vira Souvenir, paga em tokens da loja Steam do app. Mostra o que
// sai (stickers) e o que fica (pendurado), pede o valor pago, a data, os stickers dourados (opcionais, time/autógrafo/mapa), o trade lock
// e uma observação. Toda a regra (elegibilidade, datas, custo, saldo) é do backend; a prévia e os erros vêm dele.
export default function ConvertSouvenirModal({ item, onClose, onDone, onGone }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const formId = useId();

  const optionsQuery = useQuery({
    queryKey: queryKeys.items.souvenirOptions(item.id),
    queryFn: ({ signal }) => getSouvenirOptions(item.id, signal),
  });
  const options = optionsQuery.data ?? null;
  const steamStore = options?.steamStore ?? null;

  const [priceText, setPriceText] = useState('');
  const [fxTyped, setFxTyped] = useState<string | null>(null);
  const [typedAt, setTypedAt] = useState<string | null>(null);
  const convertedAtText = typedAt ?? nowLocalInput();
  const [tradeUnlockText, setTradeUnlockText] = useState('');
  const [note, setNote] = useState('');
  const [stickers, setStickers] = useState<SouvenirStickerChoice[]>(initialSouvenirStickers);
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
  const usd = (cents: number) => formatMoney(cents, 'USD', locale);

  const translate = (error: SouvenirFormError) => tLoose(error.key, error.params);

  const showApiError = (err: unknown) => {
    if (err instanceof ApiRequestError && err.code === 'ITEM_NOT_FOUND') {
      onGone();
      return;
    }
    const field = err instanceof ApiRequestError && err.field ? err.field : null;
    const message = err instanceof ApiRequestError && err.code === 'STEAM_STORE_REQUIRED' ? t('souvenirForm.noSteamStore') : errorMessageFor(err, tLoose, locale);
    if (field && (OWN_FIELDS as string[]).includes(field)) {
      showErrors({ [field]: message });
      setTopError(null);
    } else {
      setErrors({});
      setTopError(message);
    }
    // A arma pode ter mudado em outra aba (vendida, já convertida, loja Steam trocada): recarrega a prévia e as listas.
    if (err instanceof ApiRequestError && ['ITEM_NOT_IN_STOCK', 'ITEM_CONSUMED', 'SOUVENIR_CONVERSION_NOT_ALLOWED', 'STEAM_STORE_REQUIRED'].includes(err.code)) {
      invalidate('item.convertSouvenir');
    }
  };

  const perform = () => {
    if (!options || !steamStore) return;
    const built = buildConvertSouvenirBody({
      priceText, fxText, fxVisible, steamCurrency: steamStore.currency, convertedAtText, tradeUnlockText, note, stickers, locale,
    });
    if (!built.ok) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const [field, error] of Object.entries(built.errors)) if (error) next[field as FieldName] = translate(error);
      showErrors(next);
      return;
    }
    setErrors({});
    setTopError(null);
    setSaving(true);
    convertToSouvenir(item.id, built.body)
      .then(() => {
        invalidate('item.convertSouvenir');
        onDone(t('souvenirForm.success', { name: itemDisplayName(item) }));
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
  const pickSticker = (index: number, picked: CatalogItem) => {
    setStickers((list) => list.map((s, i) => (i === index ? { id: picked.id, name: picked.name, localizedName: picked.localizedName, imageUrl: picked.imageUrl } : s)));
    clearError('stickers');
  };
  const chosenCount = stickers.filter(Boolean).length;

  const fieldLabel = (field: string): string => {
    switch (field) {
      case 'paidPriceCents': return t('openForm.price', { currency: steamStore?.currency ?? 'USD' });
      case 'fxRateAtPurchase': return t('openForm.fx', { currency: steamStore?.currency ?? '' });
      case 'convertedAt': return t('souvenirForm.convertedAt');
      case 'tradeUnlockAt': return t('souvenirForm.tradeLock');
      case 'note': return t('souvenirForm.note');
      case 'stickers': return t('souvenirForm.stickersTitle', { count: chosenCount, max: MAX_SOUVENIR_STICKERS });
      default: return field;
    }
  };
  const summaryItems: FormErrorItem[] = Object.entries(errors)
    .filter(([, message]) => Boolean(message))
    .map(([field, message]) => ({ field, label: fieldLabel(field), message: message as string }));

  const removed = options?.removedStickers ?? [];
  const startsOn = formatDate(localInputToIso(convertedAtText) ?? new Date().toISOString(), locale);

  return (
    <Dialog
      title={t('souvenirForm.title', { name: itemDisplayName(item) })}
      size="lg"
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" loading={saving} disabled={!canSubmit}>
            {saving ? t('common.saving') : t('souvenirForm.submit')}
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
            <span className={itemStyles.muted}>{t('souvenirForm.variantChange', { from: tLoose(`enums.variant.${item.variant ?? 'NORMAL'}`), to: tLoose('enums.variant.SOUVENIR') })}</span>
          </div>
        </div>
        <p className={itemStyles.muted}>{t('souvenirForm.intro')}</p>

        {optionsQuery.isPending && <Spinner size="sm" />}
        {optionsQuery.error && (
          <Banner tone="danger" onRetry={() => { void optionsQuery.refetch(); }}>{errorMessageFor(optionsQuery.error, tLoose, locale)}</Banner>
        )}

        {options && !options.eligible && (
          <Banner tone="warning" announce={false}>{tLoose(`errorReasons.SOUVENIR_CONVERSION_NOT_ALLOWED_${options.reason ?? ''}`)}</Banner>
        )}

        {options && options.eligible && (
          <>
            <section className={itemStyles.section} aria-label={t('souvenirForm.removedTitle', { count: removed.length })}>
              <h3 className={itemStyles.sectionTitle}>{t('souvenirForm.removedTitle', { count: removed.length })}</h3>
              {removed.length === 0 ? (
                <p className={itemStyles.muted}>{t('souvenirForm.removedNone')}</p>
              ) : (
                <>
                  <ul className={itemStyles.plainList}>
                    {removed.map((sticker) => (
                      <li key={sticker.id} className={itemStyles.chosen}>
                        <ItemImage category="STICKER" url={sticker.imageUrl} size={32} />
                        <strong className={`${itemStyles.chosenText} ${itemStyles.chosenName}`}>{sticker.name}</strong>
                      </li>
                    ))}
                  </ul>
                  <p className={itemStyles.muted}>{t('souvenirForm.removedNote')}</p>
                </>
              )}
              {options.keptHanging && <p className={itemStyles.muted}>{t('souvenirForm.keptHanging', { name: options.keptHanging.name })}</p>}
            </section>

            <section className={itemStyles.section} aria-label={t('souvenirForm.paymentTitle')}>
              <h3 className={itemStyles.sectionTitle}>{t('souvenirForm.paymentTitle')}</h3>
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
                  <p className={itemStyles.muted}>{t('souvenirForm.paymentHint')}</p>
                </>
              ) : (
                <Banner tone="warning" announce={false} action={{ label: t('openForm.goToStores'), href: '/stores' }}>
                  {t('souvenirForm.noSteamStore')}
                </Banner>
              )}
            </section>

            <TextField
              label={t('souvenirForm.convertedAt')}
              name="convertedAt"
              type="datetime-local"
              max={dateToLocalInput(new Date())}
              value={convertedAtText}
              error={errors.convertedAt}
              disabled={saving}
              hint={t('souvenirForm.earliestHint', { date: formatDate(options.earliestDate, locale) })}
              onChange={(value) => {
                setTypedAt(value);
                clearError('convertedAt');
              }}
            />

            <section className={itemStyles.section} aria-labelledby={`${formId}-stickers`} data-field="stickers" tabIndex={-1}>
              <h3 id={`${formId}-stickers`} className={itemStyles.sectionTitle}>{t('souvenirForm.stickersTitle', { count: chosenCount, max: MAX_SOUVENIR_STICKERS })}</h3>
              <p className={itemStyles.muted}>{t('souvenirForm.stickersHint')}</p>
              {errors.stickers && <Banner tone="danger" announce={false}>{errors.stickers}</Banner>}
              {stickers.map((choice, index) => {
                const label = stickerLabelKey(index);
                const text = tLoose(label.key, label.params);
                return (
                  <div key={index} className={itemStyles.row}>
                    {choice ? (
                      <div className={itemStyles.chosenText}>
                        <span className={itemStyles.muted}>{text}</span>
                        <Chosen choice={choice} kind="STICKER" disabled={saving} onClear={() => setStickers((list) => list.map((s, i) => (i === index ? null : s)))} />
                      </div>
                    ) : (
                      <div className={itemStyles.chosenText}>
                        <CatalogCombobox label={text} fixedCategory="STICKER" hideRefresh onSelect={(picked) => pickSticker(index, picked)} />
                      </div>
                    )}
                    {index >= SUGGESTED_STICKER_LABELS.length && (
                      <Button size="sm" variant="ghost" aria-label={t('itemForm.components.removeSticker', { n: index + 1 })} disabled={saving} onClick={() => setStickers((list) => list.filter((_, i) => i !== index))}>
                        {t('itemForm.components.remove')}
                      </Button>
                    )}
                  </div>
                );
              })}
              <div className={itemStyles.row}>
                <Button size="sm" disabled={saving || stickers.length >= MAX_SOUVENIR_STICKERS} onClick={() => setStickers((list) => [...list, null])}>
                  {t('itemForm.components.addSticker')}
                </Button>
                {stickers.length >= MAX_SOUVENIR_STICKERS && <span className={itemStyles.muted}>{t('itemForm.components.limitReached', { max: MAX_SOUVENIR_STICKERS })}</span>}
              </div>
            </section>

            <TextField
              label={t('souvenirForm.tradeLock')}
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
              label={t('souvenirForm.note')}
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
              {t('souvenirForm.summary', { cost: usd(options.weapon.effectiveCostUsdCents), date: startsOn })}
            </Banner>
          </>
        )}
      </form>
    </Dialog>
  );
}
