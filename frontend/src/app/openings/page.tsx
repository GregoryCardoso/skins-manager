'use client';

import { useCallback, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useItemDialogs } from '@/components/ItemDialogs';
import OpeningContainerList from '@/components/openings/OpeningContainerList';
import OpeningContentsPanel from '@/components/openings/OpeningContentsPanel';
import OpeningHistoryList from '@/components/openings/OpeningHistoryList';
import OpeningSummary from '@/components/openings/OpeningSummary';
import styles from '@/components/openings/openings.module.css';
import ErrorState from '@/components/ui/ErrorState';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import { useToast } from '@/components/ui/Toast';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { queryKeys } from '@/lib/queryKeys';
import { getItem, getOpeningContainers, getOpeningContents, listOpenings, listStores } from '@/services/api';
import type { OpeningContents, OpeningTypeFilter } from '@/types/api';

// Página "Abertura de caixas" (16.4, D424): os recipientes em estoque, o que pode sair de cada um, o registro da abertura (o mesmo modal do
// inventário) e o histórico com o resumo. Só leitura própria: o registro e o desfazer usam as rotas que já existem. Filtros só na tela.
export default function OpeningsPage() {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [selectedCatalogId, setSelectedCatalogId] = useState<string | null>(null);
  const [historyType, setHistoryType] = useState<OpeningTypeFilter>('ALL');
  const [showUndone, setShowUndone] = useState(false);
  const [openBusyId, setOpenBusyId] = useState<number | null>(null);

  const containersQuery = useQuery({ queryKey: queryKeys.items.openings.containers, queryFn: ({ signal }) => getOpeningContainers(signal) });
  const historyQuery = useQuery({
    queryKey: queryKeys.items.openings.list(showUndone, historyType),
    queryFn: ({ signal }) => listOpenings(showUndone, historyType, signal),
    placeholderData: keepPreviousData,
  });
  const storesQuery = useQuery({ queryKey: queryKeys.stores.all, queryFn: ({ signal }) => listStores(signal) });
  const stores = storesQuery.data ?? [];

  const notify = useCallback((message: string, tone: 'success' | 'danger') => toast.show({ tone, message }), [toast]);
  const { openOpen, openRegisterKey, dialogs } = useItemDialogs(stores, { notify });

  // "Abrir": busca a unidade inteira e o "o que pode sair" do recipiente (do cache, se o painel já o carregou) e abre o modal do inventário.
  const startOpen = (itemId: number, catalogId: string) => {
    setOpenBusyId(itemId);
    const contentsPromise: Promise<OpeningContents | null> = queryClient
      .fetchQuery({ queryKey: queryKeys.items.openings.contents(catalogId), queryFn: ({ signal }) => getOpeningContents(catalogId, signal), staleTime: 60_000 })
      .catch(() => null);
    Promise.all([getItem(itemId), contentsPromise])
      .then(([item, contents]) => openOpen(item, contents))
      .catch((err: unknown) => {
        notify(errorMessageFor(err, tLoose, locale), 'danger');
        void containersQuery.refetch();
      })
      .finally(() => setOpenBusyId(null));
  };

  const containers = containersQuery.data?.containers ?? [];
  const history = historyQuery.data ?? null;
  const reload = () => {
    void containersQuery.refetch();
    void historyQuery.refetch();
  };

  return (
    <div className={styles.layout}>
      <PageHeader title={t('openings.title')} subtitle={t('openings.subtitle')} />

      <OpeningSummary summary={history?.summary ?? null} loading={historyQuery.isPending} />

      {containersQuery.error && (
        <ErrorState message={t('openings.loadError', { reason: errorMessageFor(containersQuery.error, tLoose, locale) })} onRetry={reload} retrying={containersQuery.isFetching} />
      )}

      {!containersQuery.error && (
        <div className={styles.columns}>
          <Panel title={t('openings.containers.title')} hint={t('openings.containers.hint')}>
            <OpeningContainerList
              containers={containers}
              loading={containersQuery.isPending}
              selectedCatalogId={selectedCatalogId}
              onSelect={setSelectedCatalogId}
              onOpen={(itemId) => {
                const unit = containers.find((container) => container.itemId === itemId);
                if (unit) setSelectedCatalogId(unit.catalogId);
                startOpen(itemId, unit ? unit.catalogId : '');
              }}
              openBusyId={openBusyId}
              onRegisterKey={openRegisterKey}
            />
          </Panel>
          <div className={styles.side}>
            <Panel title={t('openings.contents.title')} hint={t('openings.contents.hint')}>
              <OpeningContentsPanel catalogId={selectedCatalogId} />
            </Panel>
          </div>
        </div>
      )}

      <Panel title={t('openings.history.title')} hint={t('openings.history.hint')}>
        <OpeningHistoryList
          openings={history?.openings ?? []}
          loading={historyQuery.isPending}
          error={historyQuery.error}
          onRetry={() => { void historyQuery.refetch(); }}
          type={historyType}
          onTypeChange={setHistoryType}
          showUndone={showUndone}
          onShowUndoneChange={setShowUndone}
          onNotice={(message) => toast.show({ tone: 'success', message })}
        />
      </Panel>

      {dialogs}
    </div>
  );
}
