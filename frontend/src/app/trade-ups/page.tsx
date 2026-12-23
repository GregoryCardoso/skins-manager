'use client';

import { useCallback, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import TradeUpInputPicker from '@/components/tradeUps/TradeUpInputPicker';
import TradeUpList from '@/components/tradeUps/TradeUpList';
import TradeUpRegisterModal from '@/components/tradeUps/TradeUpRegisterModal';
import TradeUpSimulationPanel from '@/components/tradeUps/TradeUpSimulationPanel';
import TradeUpSlots from '@/components/tradeUps/TradeUpSlots';
import styles from '@/components/tradeUps/tradeUps.module.css';
import DetachComponentModal from '@/components/DetachComponentModal';
import Button from '@/components/ui/Button';
import ErrorState from '@/components/ui/ErrorState';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import { useToast } from '@/components/ui/Toast';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { queryKeys } from '@/lib/queryKeys';
import { pruneSelection, slotCapacity, toggleSelection } from '@/lib/tradeUp';
import { useInvalidate } from '@/lib/useInvalidate';
import { getItem, getTradeUpCandidates, getTradeUpSimulation } from '@/services/api';
import type { ItemView } from '@/types/api';

// Página "Contratos de troca" (16.3, D419): escolher as entradas do estoque, ver a simulação (chance e float previsto de cada resultado),
// registrar o que veio e desfazer. A seleção não é lembrada entre visitas. Toda a regra é do backend (`/api/trade-ups`).
export default function TradeUpsPage() {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const toast = useToast();
  const invalidate = useInvalidate();

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [registering, setRegistering] = useState(false);
  const [detachItem, setDetachItem] = useState<ItemView | null>(null);
  const [detachBusyId, setDetachBusyId] = useState<number | null>(null);

  const candidatesQuery = useQuery({ queryKey: queryKeys.items.tradeUps.candidates, queryFn: ({ signal }) => getTradeUpCandidates(signal) });
  const units = useMemo(() => candidatesQuery.data?.units ?? [], [candidatesQuery.data]);
  // Uma entrada que saiu do estoque (vendida, consumida ou excluída) some da seleção sozinha.
  const ids = useMemo(() => (candidatesQuery.data ? pruneSelection(selectedIds, units) : []), [candidatesQuery.data, selectedIds, units]);
  const selected = useMemo(() => ids.map((id) => units.find((unit) => unit.id === id)).filter((unit) => unit !== undefined), [ids, units]);
  const capacity = slotCapacity(selected);

  const simulationQuery = useQuery({
    queryKey: queryKeys.items.tradeUps.simulation(ids, null),
    queryFn: ({ signal }) => getTradeUpSimulation(ids, null, signal),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
  });
  const simulation = ids.length > 0 ? simulationQuery.data ?? null : null;
  // Enquanto a simulação da nova seleção não chega, a tela mostra a anterior: ela não libera o registro.
  const canRegister = simulation !== null && !simulationQuery.isPlaceholderData && simulation.complete && simulation.errors.length === 0 && ids.length === simulation.requiredCount;

  const toggle = useCallback(
    (id: number) => setSelectedIds((current) => toggleSelection(current, id, slotCapacity(units.filter((unit) => current.includes(unit.id))))),
    [units],
  );

  // Atalho "Separar" do aviso do pendurado: busca a unidade inteira e abre o fluxo de separação que já existe.
  const startDetach = (itemId: number) => {
    setDetachBusyId(itemId);
    getItem(itemId)
      .then((item) => setDetachItem(item))
      .catch((err: unknown) => toast.show({ tone: 'danger', message: errorMessageFor(err, tLoose, locale) }))
      .finally(() => setDetachBusyId(null));
  };

  const reload = () => {
    void candidatesQuery.refetch();
  };

  return (
    <div className={styles.layout}>
      <PageHeader title={t('tradeUps.title')} subtitle={t('tradeUps.subtitle')} />

      {candidatesQuery.error && <ErrorState message={t('tradeUps.loadError', { reason: errorMessageFor(candidatesQuery.error, tLoose, locale) })} onRetry={reload} retrying={candidatesQuery.isFetching} />}

      {!candidatesQuery.error && (
        <div className={styles.columns}>
          <Panel title={t('tradeUps.picker.title')} hint={t('tradeUps.picker.hint')}>
            <TradeUpInputPicker
              units={units}
              selectedIds={ids}
              capacity={capacity}
              loading={candidatesQuery.isPending}
              catalogHasCollections={candidatesQuery.data?.catalogHasCollections ?? true}
              onToggle={toggle}
            />
          </Panel>

          <div className={styles.side}>
            <Panel
              title={t('tradeUps.contract.title')}
              actions={
                <>
                  {ids.length > 0 && <Button size="sm" onClick={() => setSelectedIds([])}>{t('tradeUps.contract.clear')}</Button>}
                  <Button variant="primary" size="sm" disabled={!canRegister} onClick={() => setRegistering(true)}>{t('tradeUps.contract.register')}</Button>
                </>
              }
            >
              <div className={styles.stack}>
                <TradeUpSlots units={selected} capacity={simulation?.requiredCount ?? capacity} blocked={simulation !== null && simulation.errors.length > 0} onRemove={(id) => setSelectedIds((current) => current.filter((other) => other !== id))} />
                <TradeUpSimulationPanel
                  units={selected}
                  capacity={capacity}
                  simulation={simulation}
                  loading={simulationQuery.isFetching}
                  error={simulationQuery.error}
                  onRetry={() => { void simulationQuery.refetch(); }}
                  onDetach={startDetach}
                  busyItemId={detachBusyId}
                />
              </div>
            </Panel>
          </div>
        </div>
      )}

      <Panel title={t('tradeUps.list.title')} hint={t('tradeUps.list.hint')}>
        <TradeUpList onNotice={(message) => toast.show({ tone: 'success', message })} />
      </Panel>

      {registering && simulation && canRegister && (
        <TradeUpRegisterModal
          units={selected}
          simulation={simulation}
          onClose={() => setRegistering(false)}
          onDone={(message) => {
            setRegistering(false);
            setSelectedIds([]);
            toast.show({ tone: 'success', message });
          }}
          onDetach={startDetach}
          busyItemId={detachBusyId}
        />
      )}

      {detachItem && (
        <DetachComponentModal
          item={detachItem}
          onClose={() => setDetachItem(null)}
          onDone={(message) => {
            setDetachItem(null);
            toast.show({ tone: 'success', message });
          }}
          onGone={() => {
            setDetachItem(null);
            void invalidate('item.detachComponent');
          }}
        />
      )}
    </div>
  );
}
