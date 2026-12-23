'use client';

import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { dateToLocalInput, isoToLocalInput, nowLocalInput } from '@/lib/dateInput';
import { formatDate, formatMoney } from '@/lib/format';
import { itemDisplayName, localizedOrName } from '@/lib/itemName';
import { queryKeys } from '@/lib/queryKeys';
import { buildUnsealSlabBody, unsealTradeLockText } from '@/lib/slabUnseal';
import { useInvalidate } from '@/lib/useInvalidate';
import { ApiRequestError, getSlabUnsealOptions, unsealSlab } from '@/services/api';
import type { ItemView } from '@/types/api';
import itemStyles from './item/item.module.css';
import ItemImage from './ItemImage';
import Banner from './ui/Banner';
import Button from './ui/Button';
import Dialog from './ui/Dialog';
import FormErrorSummary, { type FormErrorItem } from './ui/FormErrorSummary';
import Spinner from './ui/Spinner';
import TextField from './ui/TextField';

interface Props {
  // O Sticker Slab em estoque que será quebrado.
  item: ItemView;
  onClose: () => void;
  onDone: (message: string) => void;
  onGone: () => void;
}

type FieldName = 'unsealedAt' | 'tradeUnlockAt' | 'note';
const OWN_FIELDS: FieldName[] = ['unsealedAt', 'tradeUnlockAt', 'note'];
const MAX_NOTE = 500;

// Retirar do slab (16.5, D431): o slab quebra e o sticker volta ao estoque com o custo dele. Nada é pago. Toda a regra (elegibilidade,
// datas, custo) é do backend; a prévia e os erros vêm dele. O trade lock vem preenchido (data + 7 dias) e acompanha a data até ser editado.
export default function UnsealSlabModal({ item, onClose, onDone, onGone }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const formId = useId();

  const optionsQuery = useQuery({
    queryKey: queryKeys.items.slabUnsealOptions(item.id),
    queryFn: ({ signal }) => getSlabUnsealOptions(item.id, signal),
  });
  const options = optionsQuery.data ?? null;

  // "Agora" fixado na abertura: a data não muda sozinha depois de o usuário ter digitado o trade lock.
  const [openedAtText] = useState(() => nowLocalInput());
  const [typedAt, setTypedAt] = useState<string | null>(null);
  const unsealedAtText = typedAt ?? openedAtText;
  const [typedTradeUnlock, setTypedTradeUnlock] = useState<string | null>(null);
  const tradeUnlockText = options ? unsealTradeLockText(typedTradeUnlock, unsealedAtText, options.defaultTradeLockDays) : '';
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

  const showApiError = (err: unknown) => {
    if (err instanceof ApiRequestError && err.code === 'ITEM_NOT_FOUND') {
      onGone();
      return;
    }
    const field = err instanceof ApiRequestError && err.field ? err.field : null;
    const message = errorMessageFor(err, tLoose, locale);
    if (field && (OWN_FIELDS as string[]).includes(field)) {
      showErrors({ [field]: message });
      setTopError(null);
    } else {
      setErrors({});
      setTopError(message);
    }
    // O slab pode ter mudado em outra aba (vendido, aplicado, já retirado, renomeado): recarrega a prévia e as listas.
    if (err instanceof ApiRequestError && ['ITEM_NOT_IN_STOCK', 'ITEM_CONSUMED', 'SLAB_UNSEAL_NOT_ALLOWED'].includes(err.code)) {
      invalidate('item.unsealSlab');
    }
  };

  const perform = () => {
    if (!options) return;
    const built = buildUnsealSlabBody({ unsealedAtText, tradeUnlockText, note });
    if (!built.ok) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const [field, error] of Object.entries(built.errors)) if (error) next[field as FieldName] = tLoose(error.key);
      showErrors(next);
      return;
    }
    setErrors({});
    setTopError(null);
    setSaving(true);
    unsealSlab(item.id, built.body)
      .then(() => {
        invalidate('item.unsealSlab');
        onDone(t('slabUnsealForm.success', { name: itemDisplayName(item) }));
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

  const canSubmit = !saving && options !== null && options.eligible;

  const fieldLabel = (field: string): string => {
    switch (field) {
      case 'unsealedAt': return t('slabUnsealForm.unsealedAt');
      case 'tradeUnlockAt': return t('slabUnsealForm.tradeLock');
      case 'note': return t('slabUnsealForm.note');
      default: return field;
    }
  };
  const summaryItems: FormErrorItem[] = Object.entries(errors)
    .filter(([, message]) => Boolean(message))
    .map(([field, message]) => ({ field, label: fieldLabel(field), message: message as string }));

  const slabCost = options?.slab.effectiveCostUsdCents ?? null;
  const sticker = options?.sticker ?? null;
  const slabName = options ? options.slab.localizedName ?? options.slab.name : itemDisplayName(item);

  return (
    <Dialog
      title={t('slabUnsealForm.title', { name: itemDisplayName(item) })}
      size="lg"
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" loading={saving} disabled={!canSubmit}>
            {saving ? t('common.saving') : t('slabUnsealForm.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} className={itemStyles.form} onSubmit={submit} noValidate>
        <FormErrorSummary key={attempt} errors={summaryItems} />
        {topError && <Banner tone="danger">{topError}</Banner>}
        <div className={itemStyles.chosen}>
          <ItemImage category="STICKER" url={sticker?.imageUrl} size={48} />
          <div className={itemStyles.chosenText}>
            <strong className={itemStyles.chosenName}>{slabName}</strong>
            {sticker && <span className={itemStyles.muted}>{`→ ${localizedOrName(sticker.name, sticker.localizedName)}`}</span>}
          </div>
        </div>
        <p className={itemStyles.muted}>{t('slabUnsealForm.intro')}</p>

        {optionsQuery.isPending && <Spinner size="sm" />}
        {optionsQuery.error && (
          <Banner tone="danger" onRetry={() => { void optionsQuery.refetch(); }}>{errorMessageFor(optionsQuery.error, tLoose, locale)}</Banner>
        )}

        {options && !options.eligible && (
          <Banner tone="warning" announce={false}>{tLoose(`errorReasons.SLAB_UNSEAL_NOT_ALLOWED_${options.reason ?? ''}`)}</Banner>
        )}

        {options && options.eligible && (
          <>
            <TextField
              label={t('slabUnsealForm.unsealedAt')}
              name="unsealedAt"
              type="datetime-local"
              max={dateToLocalInput(new Date())}
              min={isoToLocalInput(options.earliestDate)}
              value={unsealedAtText}
              error={errors.unsealedAt}
              disabled={saving}
              hint={t('slabUnsealForm.earliestHint', { date: formatDate(options.earliestDate, locale) })}
              onChange={(value) => {
                setTypedAt(value);
                clearError('unsealedAt');
              }}
            />
            <TextField
              label={t('slabUnsealForm.tradeLock')}
              name="tradeUnlockAt"
              type="datetime-local"
              value={tradeUnlockText}
              error={errors.tradeUnlockAt}
              disabled={saving}
              hint={t('slabUnsealForm.tradeLockHint')}
              onChange={(value) => {
                setTypedTradeUnlock(value);
                clearError('tradeUnlockAt');
              }}
            />
            <TextField
              label={t('slabUnsealForm.note')}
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
              {t('slabUnsealForm.summary', { cost: slabCost === null ? t('common.none') : formatMoney(slabCost, 'USD', locale) })}
            </Banner>
          </>
        )}
      </form>
    </Dialog>
  );
}
