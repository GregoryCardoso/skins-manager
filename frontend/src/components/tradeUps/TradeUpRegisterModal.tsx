'use client';

import { useId, useMemo, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { dateToLocalInput, localInputToIso, nowLocalInput } from '@/lib/dateInput';
import { formatMoney } from '@/lib/format';
import { catalogDisplayName, localizedOrName } from '@/lib/itemName';
import { queryKeys } from '@/lib/queryKeys';
import {
  buildRegisterBody, findOutcomeByCatalogId, floatDifference, formatChance, formatFloatShort, MAX_NOTE, outcomeChoices, resultCategories,
  type RegisterField,
} from '@/lib/tradeUp';
import { useInvalidate } from '@/lib/useInvalidate';
import { ApiRequestError, getTradeUpSimulation, registerTradeUp } from '@/services/api';
import type { CatalogItem, TradeUpCandidate, TradeUpOutcome, TradeUpSimulation } from '@/types/api';
import CatalogCombobox from '../item/CatalogCombobox';
import itemStyles from '../item/item.module.css';
import ItemImage from '../ItemImage';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Dialog from '../ui/Dialog';
import FormErrorSummary, { type FormErrorItem } from '../ui/FormErrorSummary';
import NumberField from '../ui/NumberField';
import Select from '../ui/Select';
import TextField from '../ui/TextField';
import styles from './tradeUps.module.css';
import TradeUpHangingWarning from './TradeUpHangingWarning';
import { reasonText } from './tradeUpText';

interface Props {
  // Entradas escolhidas (já completas: o botão de registrar só abre com a quantidade exata).
  units: TradeUpCandidate[];
  // Simulação da página (na data de agora); dentro do modal a data do contrato pode mudar e a simulação é refeita.
  simulation: TradeUpSimulation;
  onClose: () => void;
  onDone: (message: string) => void;
  onDetach?: (itemId: number) => void;
  busyItemId?: number | null;
}

const OTHER = '__other__';
const FIELDS: RegisterField[] = ['catalogId', 'floatValue', 'paintSeed', 'note', 'contractAt'];
const API_FIELDS: Record<string, RegisterField> = {
  'result.catalogId': 'catalogId', 'result.floatValue': 'floatValue', 'result.paintSeed': 'paintSeed', contractAt: 'contractAt', note: 'note',
};

// Janela de registro (D419): a skin que veio (dos resultados simulados ou de outra do catálogo, que pede confirmação), o float real (com a
// diferença para o previsto), pattern, inspect, data e observação. A skin nova nasce "negociável na hora". Toda a regra é do backend.
export default function TradeUpRegisterModal({ units, simulation: pageSimulation, onClose, onDone, onDetach, busyItemId = null }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const formId = useId();

  const [typedAt, setTypedAt] = useState<string | null>(null);
  const contractAtText = typedAt ?? nowLocalInput();
  const contractAtIso = typedAt === null ? null : localInputToIso(typedAt);
  const ids = useMemo(() => units.map((unit) => unit.id), [units]);

  // A simulação do modal usa a data escolhida (o trade lock das entradas vale nela); sem data digitada, a da página.
  const simulationQuery = useQuery({
    queryKey: queryKeys.items.tradeUps.simulation(ids, contractAtIso),
    queryFn: ({ signal }) => getTradeUpSimulation(ids, contractAtIso, signal),
    enabled: typedAt === null || contractAtIso !== null,
    placeholderData: keepPreviousData,
    initialData: typedAt === null ? pageSimulation : undefined,
    staleTime: typedAt === null ? Infinity : 0,
  });
  const simulation = simulationQuery.data ?? pageSimulation;
  const blocked = simulation.errors.length > 0;

  const [pick, setPick] = useState<string | null>(null);
  const [phaseId, setPhaseId] = useState<string | null>(null);
  const [other, setOther] = useState<CatalogItem | null>(null);
  const [floatText, setFloatText] = useState('');
  const [floatValue, setFloatValue] = useState<number | null>(null);
  const [seedText, setSeedText] = useState('');
  const [seedValue, setSeedValue] = useState<number | null>(null);
  const [inspectLink, setInspectLink] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Partial<Record<RegisterField, string>>>({});
  const [attempt, setAttempt] = useState(0);
  const [topError, setTopError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const clearError = (field: RegisterField) => setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));

  // Skin escolhida: um resultado simulado (com a fase, se houver) ou outra do catálogo.
  const pickedOutcome: TradeUpOutcome | null = pick !== null && pick !== OTHER ? simulation.outcomes.find((o) => o.catalogIds[0] === pick) ?? null : null;
  const choices = pickedOutcome ? outcomeChoices(pickedOutcome) : [];
  const catalogId = pickedOutcome ? (phaseId && pickedOutcome.catalogIds.includes(phaseId) ? phaseId : pickedOutcome.catalogIds[0]) : pick === OTHER ? other?.id ?? null : null;
  const matched = findOutcomeByCatalogId(simulation.outcomes, catalogId);
  const outside = catalogId !== null && matched === null;
  const range = pickedOutcome
    ? { min: pickedOutcome.minFloat, max: pickedOutcome.maxFloat }
    : pick === OTHER && other ? { min: other.minFloat, max: other.maxFloat } : null;
  const predicted = matched?.predictedFloat ?? null;
  const difference = floatDifference(floatValue, predicted, locale);
  const costText = simulation.totalCostUsdCents === null ? null : `${simulation.costEstimated ? '≈ ' : ''}${formatMoney(simulation.totalCostUsdCents, 'USD', locale)}`;

  const showApiError = (err: unknown) => {
    setSaving(false);
    setConfirming(false);
    if (err instanceof ApiRequestError && err.code === 'TRADE_UP_RESULT_UNEXPECTED') {
      setConfirming(true);
      return;
    }
    const message = errorMessageFor(err, tLoose, locale);
    const field = err instanceof ApiRequestError && err.field ? API_FIELDS[err.field] : undefined;
    if (field) {
      setErrors({ [field]: message });
      setAttempt((n) => n + 1);
      setTopError(null);
    } else {
      setErrors({});
      setTopError(message);
    }
    // Uma entrada pode ter saído do estoque em outra aba: recarrega a lista de candidatas e a simulação.
    if (err instanceof ApiRequestError && ['ITEM_NOT_FOUND', 'ITEM_NOT_IN_STOCK', 'ITEM_CONSUMED'].includes(err.code)) void invalidate('tradeUp.register');
  };

  const perform = (confirmUnexpected: boolean) => {
    const built = buildRegisterBody({
      inputItemIds: ids, catalogId, floatText, floatValue, paintSeedText: seedText, paintSeedValue: seedValue, inspectLink, note,
      contractAtText, confirmUnexpected, range,
    });
    if (!built.ok) {
      const next: Partial<Record<RegisterField, string>> = {};
      for (const [field, key] of Object.entries(built.errors)) {
        next[field as RegisterField] = key === 'tradeUps.register.noteTooLong' ? t(key, { max: MAX_NOTE }) : key === 'tradeUps.register.floatRange'
          ? t(key, { min: formatFloatShort(range?.min ?? 0, locale), max: formatFloatShort(range?.max ?? 1, locale) })
          : tLoose(key as string);
      }
      setErrors(next);
      setAttempt((n) => n + 1);
      setTopError(null);
      setConfirming(false);
      return;
    }
    setErrors({});
    setTopError(null);
    setSaving(true);
    registerTradeUp(built.body)
      .then((result) => {
        void invalidate('tradeUp.register');
        onDone(t('tradeUps.register.success', { name: localizedOrName(result.resultItem.name, result.resultItem.catalog?.localizedName) }));
      })
      .catch(showApiError);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    // Skin fora da lista simulada: pede confirmação antes de enviar (o catálogo pode estar desatualizado).
    if (outside) setConfirming(true);
    else perform(false);
  };

  const labelOf = (field: RegisterField): string => {
    switch (field) {
      case 'catalogId': return t('tradeUps.register.result');
      case 'floatValue': return t('tradeUps.register.float');
      case 'paintSeed': return t('tradeUps.register.paintSeed');
      case 'note': return t('tradeUps.register.note');
      default: return t('tradeUps.register.contractAt');
    }
  };
  const summaryItems: FormErrorItem[] = FIELDS.filter((field) => errors[field]).map((field) => ({ field, label: labelOf(field), message: errors[field] as string }));

  return (
    <Dialog
      title={t('tradeUps.register.title')}
      size="lg"
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" loading={saving} disabled={saving || blocked}>
            {saving ? t('common.saving') : t('tradeUps.register.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} className={itemStyles.form} onSubmit={submit} noValidate>
        <FormErrorSummary key={attempt} errors={summaryItems} />
        {topError && <Banner tone="danger">{topError}</Banner>}
        <p className={itemStyles.muted}>{t('tradeUps.register.intro')}</p>

        {blocked && (
          <Banner tone="danger" title={t('tradeUps.simulation.blockedTitle')}>
            <ul className={styles.errorList}>
              {simulation.errors.map((error, index) => (
                <li key={index}>{reasonText(tLoose, locale, error.reason, error.tradeUnlockAt)}</li>
              ))}
            </ul>
          </Banner>
        )}

        <TradeUpHangingWarning hangingLost={simulation.hangingLost} onDetach={onDetach} busyItemId={busyItemId} />

        <section className={itemStyles.section} aria-labelledby={`${formId}-result`}>
          <h3 id={`${formId}-result`} className={itemStyles.sectionTitle}>{t('tradeUps.register.result')}</h3>
          <p className={itemStyles.muted}>{t('tradeUps.register.resultHint')}</p>
          <ul className={styles.choiceList} role="radiogroup" aria-labelledby={`${formId}-result`}>
            {simulation.outcomes.map((outcome) => {
              const selected = pick === outcome.catalogIds[0];
              return (
                <li key={outcome.catalogIds[0]}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`${styles.choice} ${selected ? styles.choiceSelected : ''}`}
                    disabled={saving}
                    onClick={() => {
                      setPick(outcome.catalogIds[0]);
                      setPhaseId(null);
                      clearError('catalogId');
                    }}
                  >
                    <ItemImage category={outcome.category} url={outcome.imageUrl} size={36} />
                    <span className={styles.info}>
                      <span className={styles.name}>{localizedOrName(outcome.name, outcome.localizedName)}</span>
                      {outcome.predictedFloat !== null && (
                        <span className={styles.meta}>{t('tradeUps.register.predictedLine', { float: formatFloatShort(outcome.predictedFloat, locale) })}</span>
                      )}
                    </span>
                    <span className={styles.chance}>{formatChance(outcome.probability, locale)}</span>
                  </button>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                role="radio"
                aria-checked={pick === OTHER}
                className={`${styles.choice} ${pick === OTHER ? styles.choiceSelected : ''}`}
                disabled={saving}
                onClick={() => {
                  setPick(OTHER);
                  clearError('catalogId');
                }}
              >
                <span className={styles.info}><span className={styles.name}>{t('tradeUps.register.otherSkin')}</span></span>
              </button>
            </li>
          </ul>

          {pickedOutcome && choices.length > 1 && (
            <Select
              label={t('tradeUps.register.phase')}
              value={catalogId ?? ''}
              disabled={saving}
              onChange={(value) => setPhaseId(value)}
              options={choices.map((choice, index) => ({ value: choice.catalogId, label: choice.label ?? t('tradeUps.register.variantN', { n: index + 1 }) }))}
            />
          )}

          {pick === OTHER && (
            other ? (
              <div className={itemStyles.chosen}>
                <ItemImage category={other.category} url={other.imageUrl} size={32} />
                <strong className={`${itemStyles.chosenText} ${itemStyles.chosenName}`}>{catalogDisplayName(other)}</strong>
                <Button size="sm" disabled={saving} onClick={() => setOther(null)}>{t('itemForm.components.change')}</Button>
              </div>
            ) : (
              <CatalogCombobox
                label={t('tradeUps.register.searchCatalog')}
                name="catalogId"
                hideRefresh
                error={errors.catalogId}
                fixedCategory={resultCategories(simulation.contractKind).length === 1 ? resultCategories(simulation.contractKind)[0] : undefined}
                onSelect={(picked) => {
                  setOther(picked);
                  clearError('catalogId');
                }}
              />
            )
          )}
          {errors.catalogId && pick !== OTHER && <span className={itemStyles.fieldError} role="alert" data-field="catalogId" tabIndex={-1}>{errors.catalogId}</span>}
          {outside && <Banner tone="warning" announce={false}>{t('tradeUps.register.outsideWarning')}</Banner>}
        </section>

        <div className={styles.formGrid}>
          <div className={styles.full}>
            <NumberField
              kind="float"
              label={t('tradeUps.register.float')}
              name="floatValue"
              value={floatText}
              error={errors.floatValue}
              disabled={saving}
              hint={predicted !== null ? t('tradeUps.register.predictedHint', { float: formatFloatShort(predicted, locale) }) : undefined}
              onValueChange={(text, parsed) => {
                setFloatText(text);
                setFloatValue(parsed);
                clearError('floatValue');
              }}
            />
            {difference !== null && predicted !== null && (
              <p className={`${styles.diff} ${styles.mono}`} aria-live="polite">{t('tradeUps.register.difference', { predicted: formatFloatShort(predicted, locale), difference })}</p>
            )}
          </div>
          <NumberField
            kind="integer"
            label={t('tradeUps.register.paintSeed')}
            name="paintSeed"
            value={seedText}
            error={errors.paintSeed}
            disabled={saving}
            optional
            onValueChange={(text, parsed) => {
              setSeedText(text);
              setSeedValue(parsed);
              clearError('paintSeed');
            }}
          />
          <TextField
            label={t('tradeUps.register.contractAt')}
            name="contractAt"
            type="datetime-local"
            max={dateToLocalInput(new Date())}
            value={contractAtText}
            error={errors.contractAt}
            disabled={saving}
            onChange={(value) => {
              setTypedAt(value);
              clearError('contractAt');
            }}
          />
          <div className={styles.full}>
            <TextField
              label={t('tradeUps.register.inspectLink')}
              name="inspectLink"
              value={inspectLink}
              disabled={saving}
              optional
              maxLength={500}
              onChange={setInspectLink}
            />
          </div>
          <div className={styles.full}>
            <TextField
              label={t('tradeUps.register.note')}
              name="note"
              value={note}
              error={errors.note}
              disabled={saving}
              optional
              onChange={(value) => {
                setNote(value);
                clearError('note');
              }}
            />
          </div>
        </div>

        <Banner tone="info" announce={false}>
          <p>{t('tradeUps.register.tradable')}</p>
          <p>{t('tradeUps.register.summary', { count: units.length, cost: costText ?? t('common.none') })}</p>
        </Banner>
      </form>

      {confirming && (
        <ConfirmDialog
          title={t('tradeUps.register.unexpectedTitle')}
          message={t('tradeUps.register.unexpectedMessage')}
          confirmLabel={t('tradeUps.register.unexpectedConfirm')}
          busy={saving}
          onCancel={() => setConfirming(false)}
          onConfirm={() => perform(true)}
        />
      )}
    </Dialog>
  );
}
