'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDate, formatMoney } from '@/lib/format';
import { formatCentsInput } from '@/lib/numberInput';
import { floatDifference, formatChance, formatFloatShort } from '@/lib/tradeUp';
import { queryKeys } from '@/lib/queryKeys';
import { useInvalidate } from '@/lib/useInvalidate';
import { listItemOperations, undoOperation } from '@/services/api';
import { localizedOrName } from '@/lib/itemName';
import { paymentUnitKind, paymentUnitLabelKey } from '@/lib/paymentUnits';
import type { ItemOperation, ItemView } from '@/types/api';
import styles from './ItemHistoryBox.module.css';
import Banner from './ui/Banner';
import Button from './ui/Button';
import ConfirmDialog from './ui/ConfirmDialog';
import Spinner from './ui/Spinner';

interface Props {
  item: ItemView;
  // Com valor, o "Desfazer" fica desabilitado (alteração pendente no formulário; 12.6a). O motivo é mostrado por quem passa.
  disabledReason?: string | null;
}

// Textos próprios do desfazer por tipo de operação (abertura, 10.4; conversão em lembrança, 15.2; selagem no slab, 15.3; retirada, 16.5).
const UNDO_TEXTS: Record<string, { done: string; button: string; title: string; message: string }> = {
  OPEN_CASE: { done: 'operations.undoOpenDone', button: 'operations.undoOpen', title: 'operations.undoOpenTitle', message: 'operations.undoOpenMessage' },
  OPEN_TERMINAL: { done: 'operations.undoOpenDone', button: 'operations.undoOpen', title: 'operations.undoOpenTitle', message: 'operations.undoOpenMessage' },
  SEAL_SLAB: { done: 'operations.undoSealDone', button: 'operations.undoSeal', title: 'operations.undoSealTitle', message: 'operations.undoSealMessage' },
  UNSEAL_SLAB: { done: 'operations.undoUnsealDone', button: 'operations.undoUnseal', title: 'operations.undoUnsealTitle', message: 'operations.undoUnsealMessage' },
  TRADE_UP: { done: 'tradeUps.undoDone', button: 'tradeUps.undo', title: 'tradeUps.undoTitle', message: 'tradeUps.undoMessage' },
  SOUVENIR_CONVERSION: { done: 'operations.undoSouvenirDone', button: 'operations.undoSouvenir', title: 'operations.undoSouvenirTitle', message: 'operations.undoSouvenirMessage' },
};
// Nota "consumida em" por tipo da operação que consumiu a unidade (o resto usa `operations.consumedIn`).
const CONSUMED_IN_KEYS: Record<string, string> = {
  SEAL_SLAB: 'operations.consumedInSeal',
  UNSEAL_SLAB: 'operations.consumedInUnseal',
  SOUVENIR_CONVERSION: 'operations.consumedInSouvenir',
  OPEN_CASE: 'operations.consumedInOpen',
  OPEN_TERMINAL: 'operations.consumedInOpen',
  TRADE_UP: 'operations.consumedInTradeUp',
};
const DEFAULT_UNDO_TEXTS = { done: 'operations.undoDone', button: 'operations.undo', title: 'operations.undoTitle', message: 'operations.undoMessage' };
const undoTexts = (operation: { kind: string }) => UNDO_TEXTS[operation.kind] ?? DEFAULT_UNDO_TEXTS;

// Conversão em lembrança no histórico (15.2): valor pago na moeda da loja Steam (devolvido, depois do desfazer) e os stickers que saíram e entraram.
function SouvenirDetail({ souvenir }: { souvenir: NonNullable<NonNullable<ItemOperation['detail']>['souvenir']> }) {
  const t = useT();
  const locale = useLocale();
  const { payment, removedStickers, addedStickers } = souvenir;
  return (
    <>
      {payment && (
        <span className={styles.sub}>
          {' · '}{t(souvenir.paymentUndone ? 'operations.souvenirPaymentReturned' : 'operations.souvenirPaid', { value: formatMoney(payment.priceCents, payment.currency, locale) })}
        </span>
      )}
      <span className={styles.sub}>{' · '}{t('operations.souvenirRemoved', { count: removedStickers.length })}</span>
      <span className={styles.sub}>{' · '}{t('operations.souvenirAdded', { count: addedStickers.length })}</span>
    </>
  );
}

// Selagem no Sticker Slab no histórico (15.3): valor pago pelo slab vazio na moeda da loja Steam (devolvido, depois do desfazer).
function SealDetail({ seal }: { seal: NonNullable<NonNullable<ItemOperation['detail']>['seal']> }) {
  const t = useT();
  const locale = useLocale();
  const { payment } = seal;
  if (!payment) return null;
  return (
    <span className={styles.sub}>
      {' · '}{t(seal.paymentUndone ? 'operations.slabPaymentReturned' : 'operations.slabPaid', { value: formatMoney(payment.priceCents, payment.currency, locale) })}
    </span>
  );
}

// Contrato de troca no histórico (16.3, D419): a skin que veio, a chance que tinha e o float previsto × real.
function TradeUpDetail({ tradeUp, undone }: { tradeUp: NonNullable<NonNullable<ItemOperation['detail']>['tradeUp']>; undone: boolean }) {
  const t = useT();
  const locale = useLocale();
  const { result, predictedFloat, resultProbability, resultExpected } = tradeUp;
  const difference = floatDifference(result.floatValue, predictedFloat, locale);
  return (
    <>
      <span className={styles.sub}>{' · '}{t('operations.tradeUp.inputs', { count: tradeUp.inputCount })}</span>
      {result.name && <span className={styles.sub}>{' · '}{t('operations.tradeUp.result', { name: result.name })}</span>}
      {resultProbability !== null && <span className={styles.sub}>{' · '}{t('operations.tradeUp.chance', { value: formatChance(resultProbability, locale) })}</span>}
      {resultExpected === false && <span className={styles.sub}>{' · '}{t('operations.tradeUp.unexpected')}</span>}
      {!undone && result.floatValue !== null && predictedFloat !== null && (
        <span className={styles.sub}>
          {' · '}{t('operations.tradeUp.floatCompare', { predicted: formatFloatShort(predictedFloat, locale), real: formatFloatShort(result.floatValue, locale), difference: difference ?? '' })}
        </span>
      )}
    </>
  );
}

// Operações da unidade (10.3, D362): aplicações do estoque e remoções, da mais nova para a mais antiga, com as desfeitas. Só a
// operação que o backend diz que pode ser desfeita mostra o botão; as demais mostram o motivo.
export default function ItemOperationsList({ item, disabledReason = null }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const invalidate = useInvalidate();
  const query = useQuery({
    queryKey: queryKeys.items.operations(item.id),
    queryFn: ({ signal }) => listItemOperations(item.id, signal),
  });
  const [undoing, setUndoing] = useState<ItemOperation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const consumed = item.consumedIn;
  const operations = query.data ?? [];
  if (!consumed && !query.isPending && operations.length === 0 && !query.error) return null;

  const confirmUndo = () => {
    if (!undoing) return;
    setBusy(true);
    setError(null);
    undoOperation(undoing.id)
      .then(() => {
        setUndoing(null);
        setNotice(tLoose(undoTexts(undoing).done));
        return invalidate('operation.undo');
      })
      .catch((err: unknown) => setError(errorMessageFor(err, tLoose, locale)))
      .finally(() => setBusy(false));
  };

  // Separação: o modo e, na divisão, a porcentagem do pendurado (e de onde vieram os preços).
  const detachText = (detach: NonNullable<NonNullable<ItemOperation['detail']>['detach']>) => {
    if (detach.mode === 'RETURN' || !detach.share) return t('operations.detach.RETURN', { name: detach.component.name ?? '' });
    return t(`operations.detach.SPLIT_${detach.share.basis}`, {
      name: detach.component.name ?? '', share: formatCentsInput(detach.share.hangingShareBp, locale),
    });
  };
  // Nome do outro item da operação: as unidades de pagamento (tokens, slab vazio) têm rótulo próprio, só se consumidas por essa operação.
  const counterpartName = (operationKind: string, c: ItemOperation['counterparts'][number]) => {
    if (!c.name) return t('common.none');
    const payment = c.role === 'CONSUMED' ? paymentUnitKind(c.name, operationKind) : null;
    return payment ? t(paymentUnitLabelKey(payment)) : localizedOrName(c.name, c.localizedName);
  };
  const kindLabel = (operation: ItemOperation) => tLoose(`operations.kind.${operation.kind}`);
  const blocked = (operation: ItemOperation) => {
    if (operation.undoneAt || operation.undoable || !operation.undoBlockedReason) return null;
    const key = `errorReasons.OPERATION_UNDO_BLOCKED_${operation.undoBlockedReason}`;
    const text = tLoose(key);
    return text !== key ? text : null;
  };

  return (
    <section className={styles.box} aria-label={t('operations.title')}>
      <h3 className={styles.title}>{t('operations.title')}</h3>
      {notice && <Banner tone="success" announce={false}>{notice}</Banner>}
      {consumed && (
        <p className={styles.note}>
          {tLoose(consumed.lost ? 'operations.consumedInLost' : CONSUMED_IN_KEYS[consumed.kind ?? ''] ?? 'operations.consumedIn', {
            date: formatDate(consumed.occurredAt, locale), target: consumed.targetName ?? t('common.none'),
          })}
        </p>
      )}
      {query.isPending && <Spinner size="sm" />}
      {query.error && <Banner tone="danger" onRetry={() => { void query.refetch(); }}>{errorMessageFor(query.error, tLoose, locale)}</Banner>}
      <ul className={styles.operations}>
        {operations.map((operation) => (
          <li key={operation.id} className={`${styles.operation} ${operation.undoneAt ? styles.undone : ''}`}>
            <strong>{t('operations.line', { kind: kindLabel(operation), date: formatDate(operation.occurredAt, locale) })}</strong>
            {operation.kind !== 'TRADE_UP' && operation.counterparts.map((c) => (
              <span key={c.itemId} className={styles.sub}>
                {' · '}{t('operations.counterpart', { role: tLoose(`operations.role.${c.role}`), name: counterpartName(operation.kind, c) })}
              </span>
            ))}
            {operation.lossUsdCents !== null && operation.lossUsdCents !== undefined && (
              <span className={styles.sub}>{' · '}{t('operations.lost', { value: formatMoney(operation.lossUsdCents, 'USD', locale) })}</span>
            )}
            {operation.endedBy && (
              <span className={styles.sub}>{' · '}{t('operations.endedBy', { date: operation.endedBy.occurredAt ? formatDate(operation.endedBy.occurredAt, locale) : t('common.none') })}</span>
            )}
            {operation.detail?.detach && (
              <span className={styles.sub}>{' · '}{detachText(operation.detail.detach)}</span>
            )}
            {operation.detail?.souvenir && <SouvenirDetail souvenir={operation.detail.souvenir} />}
            {operation.detail?.seal && <SealDetail seal={operation.detail.seal} />}
            {operation.detail?.tradeUp && <TradeUpDetail tradeUp={operation.detail.tradeUp} undone={Boolean(operation.undoneAt)} />}
            {operation.undoneAt && <span className={styles.sub}>{' · '}{t('operations.undone', { date: formatDate(operation.undoneAt, locale) })}</span>}
            {operation.undoneAt && operation.detail?.undoneGenerated && (
              <span className={styles.sub}>{' · '}{t('operations.undoneGenerated', { name: operation.detail.undoneGenerated.name })}</span>
            )}
            {operation.undoable && (
              <Button size="sm" disabled={disabledReason !== null} onClick={() => { setError(null); setUndoing(operation); }}>
                {tLoose(undoTexts(operation).button)}
              </Button>
            )}
            {blocked(operation) && <span className={styles.sub}>{' · '}{blocked(operation)}</span>}
          </li>
        ))}
      </ul>
      {!query.isPending && operations.length === 0 && !consumed && <p className={styles.note}>{t('operations.empty')}</p>}
      {undoing && (
        <ConfirmDialog
          title={tLoose(undoTexts(undoing).title)}
          message={tLoose(undoTexts(undoing).message)}
          confirmLabel={t('operations.undoConfirm')}
          busy={busy}
          error={error}
          onCancel={() => setUndoing(null)}
          onConfirm={confirmUndo}
        />
      )}
    </section>
  );
}
