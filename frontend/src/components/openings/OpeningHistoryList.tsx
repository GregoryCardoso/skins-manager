'use client';

import { useState } from 'react';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDate, formatMoney } from '@/lib/format';
import { OPENING_FILTERS } from '@/lib/openings';
import { formatFloatShort } from '@/lib/tradeUp';
import { useInvalidate } from '@/lib/useInvalidate';
import { undoOperation } from '@/services/api';
import type { OpeningEntry, OpeningTypeFilter } from '@/types/api';
import Badge from '../ui/Badge';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import ConfirmDialog from '../ui/ConfirmDialog';
import EmptyState from '../ui/EmptyState';
import Select from '../ui/Select';
import Skeleton from '../ui/Skeleton';
import styles from './openings.module.css';

interface Props {
  openings: OpeningEntry[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  type: OpeningTypeFilter;
  onTypeChange: (type: OpeningTypeFilter) => void;
  showUndone: boolean;
  onShowUndoneChange: (show: boolean) => void;
  // Avisa a página depois de desfazer (toast de sucesso).
  onNotice: (message: string) => void;
}

// Aberturas registradas (D424): data, recipiente e chave, o que veio (ou "não comprado: perda"), custo, preço pago no terminal e "Desfazer" com
// confirmação. As desfeitas só aparecem com o filtro ligado.
export default function OpeningHistoryList({ openings, loading, error, onRetry, type, onTypeChange, showUndone, onShowUndoneChange, onNotice }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const [undoing, setUndoing] = useState<OpeningEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  const confirmUndo = () => {
    if (!undoing) return;
    setBusy(true);
    setUndoError(null);
    undoOperation(undoing.operationId)
      .then(() => {
        setUndoing(null);
        onNotice(t('openings.undoDone'));
        return invalidate('operation.undo');
      })
      .catch((err: unknown) => {
        setUndoError(errorMessageFor(err, tLoose, locale));
        // O estado pode ter mudado em outra aba (item obtido vendido, outra operação): recarrega a lista.
        onRetry();
      })
      .finally(() => setBusy(false));
  };

  const blockedText = (entry: OpeningEntry): string | null => {
    if (entry.undoneAt || entry.canUndo || !entry.undoBlockedReason) return null;
    const key = `errorReasons.OPERATION_UNDO_BLOCKED_${entry.undoBlockedReason}`;
    const text = tLoose(key);
    return text !== key ? text : null;
  };

  const usd = (cents: number, estimated: boolean) => `${estimated ? '≈ ' : ''}${formatMoney(cents, 'USD', locale)}`;

  return (
    <div className={styles.stack}>
      <div className={styles.filters}>
        <Select
          label={t('openings.containers.type')}
          value={type}
          onChange={(value) => onTypeChange(value as OpeningTypeFilter)}
          options={OPENING_FILTERS.map((option) => ({ value: option, label: t(`openings.filter.${option}`) }))}
        />
      </div>
      <Checkbox label={t('openings.history.showUndone')} checked={showUndone} onChange={onShowUndoneChange} />
      {loading && <Skeleton lines={3} height="3rem" />}
      {error != null && <Banner tone="danger" onRetry={onRetry}>{t('openings.history.loadError', { reason: errorMessageFor(error, tLoose, locale) })}</Banner>}
      {!loading && error == null && openings.length === 0 && <EmptyState icon="openings" title={t('openings.history.emptyTitle')} description={t('openings.history.empty')} />}
      {openings.length > 0 && (
        <ul className={styles.openings} aria-label={t('openings.history.label')}>
          {openings.map((entry) => {
            const undone = Boolean(entry.undoneAt);
            const blocked = blockedText(entry);
            const lost = entry.outcome === 'LOST';
            const containerName = entry.container.name ?? t('common.none');
            const result = entry.result;
            return (
              <li key={entry.operationId} className={`${styles.opening} ${undone ? styles.openingUndone : ''}`}>
                <div className={styles.openingHead}>
                  <strong>{formatDate(entry.occurredAt, locale)}</strong>
                  <Badge tone="neutral">{tLoose(`openings.kind.${entry.containerKind}`)}</Badge>
                  <span>{containerName}{entry.key ? ` + ${entry.key.name}` : ''}</span>
                  {undone && <Badge tone="neutral">{t('openings.history.undone', { date: formatDate(entry.undoneAt as string, locale) })}</Badge>}
                  {!undone && result && result.id !== null && result.status !== 'EM_ESTOQUE' && <Badge tone="info">{tLoose(`enums.status.${result.status}`)}</Badge>}
                </div>
                <p className={styles.muted}>
                  {lost && !undone ? (
                    <span className={styles.loss}>{t('openings.history.notBought', { value: entry.lossUsdCents === null ? t('common.none') : usd(entry.lossUsdCents, entry.costEstimated) })}</span>
                  ) : result ? (
                    <>
                      <span>{t('openings.history.got')} </span>
                      <strong className={styles.resultName}>{result.name}</strong>
                      {result.id !== null && result.floatValue !== null && <span> · {t('openings.history.float', { float: formatFloatShort(result.floatValue, locale) })}</span>}
                    </>
                  ) : (
                    <span>{entry.decision === 'DECLINE' ? t('openings.history.notBoughtUndone') : t('common.none')}</span>
                  )}
                </p>
                <p className={styles.small}>
                  {entry.consumedCostUsdCents !== null && <span>{t('openings.history.cost', { value: usd(entry.consumedCostUsdCents, entry.costEstimated) })}</span>}
                  {entry.paidPrice && (
                    <span>
                      {entry.consumedCostUsdCents !== null ? ' · ' : ''}
                      {t('openings.history.paid', { value: formatMoney(entry.paidPrice.cents, entry.paidPrice.currency, locale) })}
                      {entry.paidPrice.currency !== 'USD' && entry.paidPrice.usdCents !== null ? ` (${usd(entry.paidPrice.usdCents, entry.paidPrice.estimated)})` : ''}
                    </span>
                  )}
                  {entry.note && <span> · {entry.note}</span>}
                </p>
                {(entry.canUndo || blocked) && (
                  <div className={styles.openingActions}>
                    {entry.canUndo && <Button size="sm" onClick={() => { setUndoError(null); setUndoing(entry); }}>{t('openings.undo')}</Button>}
                    {blocked && <span className={styles.small}>{blocked}</span>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {undoing && (
        <ConfirmDialog
          title={t('openings.undoTitle')}
          message={t('openings.undoMessage')}
          confirmLabel={t('openings.undoConfirm')}
          tone="danger"
          busy={busy}
          error={undoError}
          onCancel={() => setUndoing(null)}
          onConfirm={confirmUndo}
        />
      )}
    </div>
  );
}
