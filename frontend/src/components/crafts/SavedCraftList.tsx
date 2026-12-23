'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/queryKeys';
import { formatChance } from '@/lib/tradeUp';
import { useInvalidate } from '@/lib/useInvalidate';
import { ApiRequestError, deleteCraft, listCrafts } from '@/services/api';
import type { CraftStatus, SavedCraftSummary } from '@/types/api';
import Badge from '../ui/Badge';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Skeleton from '../ui/Skeleton';
import { craftErrorMessage, usdText } from './craftText';
import styles from './crafts.module.css';

interface Props {
  openId: number | null;
  // Craft que está sendo aberto (botão com carregamento).
  openingId: number | null;
  onOpen: (id: number) => void;
  onDeleted: (id: number) => void;
}

const STATUS_TONE = { BLOCKED: 'stuck', PARTIAL: 'neutral', INCOMPLETE: 'pending', COMPLETE: 'info' } as const satisfies Record<CraftStatus, string>;

// Crafts salvos (17.3): o resultado é recalculado pelo backend com os valores de hoje.
export default function SavedCraftList({ openId, openingId, onOpen, onDeleted }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const query = useQuery({ queryKey: queryKeys.items.crafts.plans, queryFn: ({ signal }) => listCrafts(signal) });
  const [deleting, setDeleting] = useState<SavedCraftSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const crafts = query.data?.crafts ?? [];

  // O botão "Excluir" some com a linha: o foco fica no quadro (depois de o diálogo devolver o foco).
  useEffect(() => {
    if (removed === 0) return undefined;
    const timer = setTimeout(() => rootRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [removed]);

  const finish = (id: number) => {
    setDeleting(null);
    onDeleted(id);
    setRemoved((n) => n + 1);
    void invalidate('craft.delete');
  };

  const confirmDelete = () => {
    if (!deleting) return;
    const { id } = deleting;
    setBusy(true);
    setError(null);
    deleteCraft(id)
      .then(() => finish(id))
      .catch((err: unknown) => {
        // Já excluído em outro lugar: o efeito é o mesmo.
        if (err instanceof ApiRequestError && err.code === 'CRAFT_NOT_FOUND') finish(id);
        else setError(craftErrorMessage(err, tLoose, locale));
      })
      .finally(() => setBusy(false));
  };

  return (
    <div ref={rootRef} tabIndex={-1} className={styles.stack}>
      {query.isPending && <Skeleton lines={2} height="3rem" />}
      {query.error && (
        <Banner tone="danger" onRetry={() => { void query.refetch(); }}>{t('crafts.saved.loadError', { reason: craftErrorMessage(query.error, tLoose, locale) })}</Banner>
      )}
      {!query.isPending && !query.error && crafts.length === 0 && <p className={styles.note}>{t('crafts.saved.empty')}</p>}
      {crafts.length > 0 && (
        <ul className={styles.list} aria-label={t('crafts.saved.label')}>
          {crafts.map((craft) => (
            <li key={craft.id} className={styles.entry}>
              <div className={styles.entryHead}>
                <div className={styles.grow}>
                  <strong className={styles.name}>{craft.name}</strong>
                  <div className={styles.small}>
                    {t('crafts.saved.updatedAt', { date: formatDateTime(craft.updatedAt, locale) })} · {t('crafts.saved.skins', { count: craft.inputCount })}
                  </div>
                </div>
                <div className={styles.tags}>
                  {openId === craft.id && <Badge tone="info">{t('crafts.saved.isOpen')}</Badge>}
                  <Badge tone={STATUS_TONE[craft.status]}>{t(`crafts.saved.status.${craft.status}`)}</Badge>
                  {craft.unavailableCount > 0 && <Badge tone="stuck" icon="alert">{t('crafts.saved.unavailable', { count: craft.unavailableCount })}</Badge>}
                </div>
              </div>
              <div className={styles.values}>
                {([
                  [t('crafts.summary.cost'), usdText(tLoose, locale, craft.totals.costUsdCents, craft.totals.approx.cost, craft.totals.approxCurrency)],
                  [t('crafts.summary.expectedProfit'), usdText(tLoose, locale, craft.totals.expectedProfitUsdCents, craft.totals.approx.expectedProfit, craft.totals.approxCurrency)],
                  [t('crafts.summary.profitChance'), craft.totals.profitChance === null ? t('crafts.unavailableValue') : formatChance(craft.totals.profitChance, locale)],
                ] as const).map(([label, value]) => (
                  <span key={label}>
                    <span className={styles.small}>{label}: </span>
                    <strong className={styles.mono}>{value}</strong>
                  </span>
                ))}
              </div>
              <div className={styles.actions}>
                <Button size="sm" loading={openingId === craft.id} aria-label={t('crafts.saved.openNamed', { name: craft.name })} onClick={() => onOpen(craft.id)}>
                  {t('crafts.saved.open')}
                </Button>
                <Button size="sm" variant="ghost" aria-label={t('crafts.saved.deleteNamed', { name: craft.name })} onClick={() => { setError(null); setDeleting(craft); }}>
                  {t('crafts.saved.delete')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          title={t('crafts.saved.deleteTitle')}
          message={t('crafts.saved.deleteMessage', { name: deleting.name })}
          confirmLabel={t('crafts.saved.deleteConfirm')}
          tone="danger"
          busy={busy}
          error={error}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  );
}
