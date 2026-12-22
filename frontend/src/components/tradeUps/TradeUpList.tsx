'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDate, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/queryKeys';
import { floatDifference, formatChance, formatFloatShort } from '@/lib/tradeUp';
import { useInvalidate } from '@/lib/useInvalidate';
import { listTradeUps, undoOperation } from '@/services/api';
import type { TradeUpContract } from '@/types/api';
import Badge from '../ui/Badge';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import ConfirmDialog from '../ui/ConfirmDialog';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import Skeleton from '../ui/Skeleton';
import styles from './tradeUps.module.css';

interface Props {
  // Avisa a página depois de desfazer (toast de sucesso).
  onNotice: (message: string) => void;
}

// Contratos registrados (D419): entradas, resultado, custo, data, chance que tinha, float previsto × real e "Desfazer" com confirmação.
export default function TradeUpList({ onNotice }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const [showUndone, setShowUndone] = useState(false);
  const [undoing, setUndoing] = useState<TradeUpContract | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.items.tradeUps.list(showUndone),
    queryFn: ({ signal }) => listTradeUps(showUndone, signal),
  });
  const contracts = query.data?.contracts ?? [];

  const confirmUndo = () => {
    if (!undoing) return;
    setBusy(true);
    setError(null);
    undoOperation(undoing.operationId)
      .then(() => {
        setUndoing(null);
        onNotice(t('tradeUps.undoDone'));
        return invalidate('operation.undo');
      })
      .catch((err: unknown) => {
        setError(errorMessageFor(err, tLoose, locale));
        // O estado pode ter mudado em outra aba (resultado vendido, outra operação): recarrega a lista.
        void query.refetch();
      })
      .finally(() => setBusy(false));
  };

  const blockedText = (contract: TradeUpContract): string | null => {
    if (contract.undoneAt || contract.canUndo || !contract.undoBlockedReason) return null;
    const key = `errorReasons.OPERATION_UNDO_BLOCKED_${contract.undoBlockedReason}`;
    const text = tLoose(key);
    return text !== key ? text : null;
  };

  return (
    <div className={styles.stack}>
      <Checkbox label={t('tradeUps.list.showUndone')} checked={showUndone} onChange={setShowUndone} />
      {query.isPending && <Skeleton lines={3} height="3rem" />}
      {query.error && <Banner tone="danger" onRetry={() => { void query.refetch(); }}>{t('tradeUps.list.loadError', { reason: errorMessageFor(query.error, tLoose, locale) })}</Banner>}
      {!query.isPending && !query.error && contracts.length === 0 && <EmptyState icon="tradeUp" title={t('tradeUps.list.emptyTitle')} description={t('tradeUps.list.empty')} />}
      {contracts.length > 0 && (
        <ul className={styles.contracts} aria-label={t('tradeUps.list.label')}>
          {contracts.map((contract) => {
            const undone = Boolean(contract.undoneAt);
            const difference = floatDifference(contract.result.floatValue, contract.predictedFloat, locale);
            const blocked = blockedText(contract);
            return (
              <li key={contract.operationId} className={`${styles.contract} ${undone ? styles.contractUndone : ''}`}>
                <div className={styles.contractHead}>
                  <strong>{formatDate(contract.occurredAt, locale)}</strong>
                  <span className={styles.small}>{t(contract.contractKind === 'COVERT_GOLD' ? 'tradeUps.list.kindGold' : 'tradeUps.list.kindStandard', { count: contract.inputs.length })}</span>
                  {contract.stattrak && <Badge tone="info">{tLoose('enums.variant.STATTRAK')}</Badge>}
                  {undone && <Badge tone="neutral">{t('tradeUps.list.undone', { date: formatDate(contract.undoneAt as string, locale) })}</Badge>}
                  {contract.resultExpected === false && <Badge tone="pending" icon="alert">{t('tradeUps.list.unexpected')}</Badge>}
                </div>
                <p className={styles.muted}>
                  <span>{t('tradeUps.list.gotLabel')} </span>
                  <strong className={styles.resultName}>{contract.result.name ?? t('common.none')}</strong>
                  {contract.result.floatValue !== null && <span> · {t('tradeUps.list.floatReal', { float: formatFloatShort(contract.result.floatValue, locale) })}</span>}
                  {contract.predictedFloat !== null && <span> · {t('tradeUps.list.floatPredicted', { float: formatFloatShort(contract.predictedFloat, locale) })}</span>}
                  {difference !== null && contract.predictedFloat !== null && <span> ({difference})</span>}
                </p>
                <p className={styles.small}>
                  {contract.resultProbability !== null && <span>{t('tradeUps.list.chance', { value: formatChance(contract.resultProbability, locale) })}</span>}
                  {contract.resultProbability !== null && contract.costUsdCents !== null && <span> · </span>}
                  {contract.costUsdCents !== null && (
                    <span>{t('tradeUps.list.cost', { value: `${contract.costEstimated ? '≈ ' : ''}${formatMoney(contract.costUsdCents, 'USD', locale)}` })}</span>
                  )}
                  {contract.note && <span> · {contract.note}</span>}
                </p>
                <Disclosure label={t('tradeUps.list.inputs', { count: contract.inputs.length })}>
                  <ul className={styles.inputList}>
                    {contract.inputs.map((input) => (
                      <li key={input.id}>
                        {input.name ?? t('common.none')}
                        {input.floatValue !== null && <span> · float {formatFloatShort(input.floatValue, locale)}</span>}
                      </li>
                    ))}
                  </ul>
                </Disclosure>
                {(contract.canUndo || blocked) && (
                  <div className={styles.contractActions}>
                    {contract.canUndo && <Button size="sm" onClick={() => { setError(null); setUndoing(contract); }}>{t('tradeUps.undo')}</Button>}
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
          title={t('tradeUps.undoTitle')}
          message={t('tradeUps.undoMessage')}
          confirmLabel={t('tradeUps.undoConfirm')}
          tone="danger"
          busy={busy}
          error={error}
          onCancel={() => setUndoing(null)}
          onConfirm={confirmUndo}
        />
      )}
    </div>
  );
}
