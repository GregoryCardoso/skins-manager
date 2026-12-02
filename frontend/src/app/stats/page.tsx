'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Suspense, useCallback, useMemo, useState } from 'react';
import SalesFilters from '@/components/SalesFilters';
import SalesStatsHistoryDialog from '@/components/SalesStatsHistoryDialog';
import SalesStatsTable from '@/components/SalesStatsTable';
import SalesSummary from '@/components/SalesSummary';
import { usePreferences } from '@/components/PreferencesProvider';
import PageSkeleton from '@/components/layout/PageSkeleton';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import ListArea from '@/components/ui/ListArea';
import PageHeader from '@/components/ui/PageHeader';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose, useTPlural } from '@/i18n/I18nProvider';
import { queryKeys } from '@/lib/queryKeys';
import { clearStatsRange, hasActiveStatsFilters, parseStatsFilters, toStatsApiQuery, toStatsSearchString, type StatsFilters } from '@/lib/statsQuery';
import { listSalesStats, listStores } from '@/services/api';

// Página Estatísticas (14.2, D388): vendas agrupadas por item igual, sobre um recorte (período e loja de venda) próprio, só na URL.
function StatsView() {
  const t = useT();
  const tPlural = useTPlural();
  const tLoose = useTLoose();
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname() ?? '/stats';
  const searchParams = useSearchParams();
  const { inventoryDensity } = usePreferences();
  const searchKey = searchParams.toString();
  const filters = useMemo(() => parseStatsFilters(new URLSearchParams(searchKey)), [searchKey]);
  const [openedKey, setOpenedKey] = useState<string | null>(null);

  // A chave leva a consulta da API (sob o prefixo `sales`, que a invalidação central já recarrega). O "hoje" dos períodos é calculado a cada busca.
  const statsQuery = useQuery({
    queryKey: queryKeys.sales.stats(toStatsApiQuery(filters, new Date())),
    queryFn: ({ signal }) => listSalesStats(toStatsApiQuery(filters, new Date()), signal),
    placeholderData: keepPreviousData,
  });
  const storesQuery = useQuery({ queryKey: queryKeys.stores.all, queryFn: ({ signal }) => listStores(signal) });
  const data = statsQuery.data ?? null;
  // O diálogo guarda só a chave: o grupo vem sempre dos dados atuais (atualiza depois de uma invalidação e fecha se o grupo sumir).
  const opened = useMemo(() => (openedKey === null ? null : (data?.groups.find((group) => group.key === openedKey) ?? null)), [data, openedKey]);
  const stores = storesQuery.data ?? [];
  const error = statsQuery.error ?? storesQuery.error;
  const loading = statsQuery.isFetching || storesQuery.isFetching;
  const reload = useCallback(() => {
    statsQuery.refetch();
    storesQuery.refetch();
  }, [statsQuery, storesQuery]);

  const setFilters = useCallback(
    (next: StatsFilters) => {
      const qs = toStatsSearchString(next);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname],
  );

  const filtered = hasActiveStatsFilters(filters);
  const firstLoad = data === null && error === null;
  const empty = filtered ? (
    <EmptyState
      icon="search"
      title={t('sales.emptyFilteredTitle')}
      description={t('sales.emptyFiltered')}
      action={<Button onClick={() => setFilters(clearStatsRange(filters))}>{t('sales.clearFilters')}</Button>}
    />
  ) : (
    <EmptyState icon="stats" title={t('stats.emptyTitle')} description={t('stats.empty')} />
  );

  return (
    <>
      <PageHeader
        title={t('stats.title')}
        subtitle={data ? `${tPlural('stats.itemCount', data.meta.groupCount)} · ${tPlural('stats.saleCount', data.meta.soldCount)}` : undefined}
        liveSubtitle
      />

      <SalesFilters
        filters={filters}
        stores={stores}
        loading={loading}
        showSort={false}
        onChange={setFilters}
        onClear={() => setFilters(clearStatsRange(filters))}
        onRefresh={reload}
      />

      {error !== null && <ErrorState message={t('stats.loadError', { reason: errorMessageFor(error, tLoose, locale) })} onRetry={reload} retrying={loading} />}

      {error === null && (
        <>
          {data !== null && <SalesSummary summary={data.summary} />}
          <ListArea dim={loading && !firstLoad} busy={loading}>
          <SalesStatsTable
            groups={data?.groups ?? []}
            approxCurrency={data?.meta.approxCurrency ?? 'USD'}
            sort={filters.sort}
            order={filters.order}
            onSortChange={(sort, order) => setFilters({ ...filters, sort, order })}
            onOpen={(group) => setOpenedKey(group.key)}
            density={inventoryDensity === 'COMFORTABLE' ? 'comfortable' : 'compact'}
            loading={firstLoad}
            empty={empty}
            fillHeight
          />
          </ListArea>
        </>
      )}

      {opened && <SalesStatsHistoryDialog group={opened} onClose={() => setOpenedKey(null)} />}
    </>
  );
}

export default function StatsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StatsView />
    </Suspense>
  );
}
