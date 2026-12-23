'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import CraftSuggestionList from '@/components/crafts/CraftSuggestionList';
import CraftTester from '@/components/crafts/CraftTester';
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
import Tabs, { TabPanel } from '@/components/ui/Tabs';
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
// Abas (17.2 a 17.4, D442): "Contratos" (esta tela), "Testar craft" e "Sugestões". As duas últimas só são montadas ao serem abertas e depois
// ficam montadas para não perder o craft nem interromper uma busca de preços.
type Tab = 'contracts' | 'craft' | 'suggestions';

export default function TradeUpsPage() {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const toast = useToast();
  const invalidate = useInvalidate();

  const [tab, setTab] = useState<Tab>('contracts');
  const [craftOpened, setCraftOpened] = useState(false);
  const [suggestionsOpened, setSuggestionsOpened] = useState(false);
  // Unidades a abrir no "Testar craft" (botão "Testar" das sugestões).
  const [incoming, setIncoming] = useState<{ nonce: number; itemIds: number[] } | null>(null);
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

  const changeTab = (value: string) => {
    if (value === 'craft') setCraftOpened(true);
    if (value === 'suggestions') setSuggestionsOpened(true);
    setTab(value === 'craft' || value === 'suggestions' ? value : 'contracts');
  };
  // O botão "Usar no contrato" fica na aba que se esconde: o foco vai para a aba Contratos.
  const tabsRef = useRef<HTMLDivElement>(null);
  const focusTab = useRef(false);
  useEffect(() => {
    if (!focusTab.current) return;
    focusTab.current = false;
    tabsRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, [tab]);
  // "Usar no contrato": leva as unidades do craft para a aba Contratos (nada é registrado).
  const useInContract = (itemIds: number[]) => {
    focusTab.current = true;
    setSelectedIds(itemIds);
    setTab('contracts');
  };

  const testInCraft = (itemIds: number[]) => {
    focusTab.current = true;
    setIncoming((current) => ({ nonce: (current?.nonce ?? 0) + 1, itemIds }));
    setCraftOpened(true);
    setTab('craft');
  };

  const reload = () => {
    void candidatesQuery.refetch();
  };

  return (
    <div className={styles.layout}>
      <PageHeader title={t('tradeUps.title')} subtitle={t(tab === 'craft' ? 'crafts.subtitle' : tab === 'suggestions' ? 'crafts.suggestions.subtitle' : 'tradeUps.subtitle')} />

      <div ref={tabsRef}>
      <Tabs
        label={t('crafts.tabs.label')}
        value={tab}
        onChange={changeTab}
        items={[{ value: 'contracts', label: t('crafts.tabs.contracts') }, { value: 'craft', label: t('crafts.tabs.craft') }, { value: 'suggestions', label: t('crafts.tabs.suggestions') }]}
      >
        <TabPanel value="contracts" keepMounted active={tab === 'contracts'} className={styles.layout}>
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
        </TabPanel>
        <TabPanel value="craft" keepMounted active={tab === 'craft'}>
          {craftOpened && (
            <CraftTester
              onUseInContract={useInContract}
              onDetach={startDetach}
              busyItemId={detachBusyId}
              incoming={incoming}
              onIncomingHandled={() => setIncoming(null)}
            />
          )}
        </TabPanel>
        <TabPanel value="suggestions" keepMounted active={tab === 'suggestions'}>
          {suggestionsOpened && <CraftSuggestionList active={tab === 'suggestions'} onTest={testInCraft} onUseInContract={useInContract} />}
        </TabPanel>
      </Tabs>
      </div>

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
