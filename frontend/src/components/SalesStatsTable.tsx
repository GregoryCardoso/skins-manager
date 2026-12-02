'use client';

import type { ReactNode } from 'react';
import { useLocale, useT, useTPlural } from '@/i18n/I18nProvider';
import { salesStatsColumns } from '@/lib/salesStatsColumns';
import type { SalesStatsGroup, SalesStatsSortBy } from '@/types/api';
import DataTable, { type SortOrder } from './ui/DataTable';

export interface SalesStatsTableProps {
  groups: SalesStatsGroup[];
  approxCurrency: string;
  // Ordem pedida à API (a tabela nunca ordena).
  sort: SalesStatsSortBy;
  order: SortOrder;
  onSortChange: (sort: SalesStatsSortBy, order: SortOrder) => void;
  // Clique na linha ou no nome (Enter/Espaço no foco): abre o histórico do item.
  onOpen: (group: SalesStatsGroup) => void;
  density?: 'compact' | 'comfortable';
  loading?: boolean;
  empty?: ReactNode;
}

// Estatísticas de vendas por item (2.7.1): uma linha por item igual, sobre o `DataTable` (cabeçalhos ordenáveis com aria-sort).
export default function SalesStatsTable({ groups, approxCurrency, sort, order, onSortChange, onOpen, density = 'compact', loading = false, empty }: SalesStatsTableProps) {
  const t = useT();
  const tPlural = useTPlural();
  const locale = useLocale();
  const columns = salesStatsColumns({ t, tPlural, locale, approxCurrency, onOpen });
  return (
    <DataTable<SalesStatsGroup>
      caption={t('stats.caption')}
      columns={columns}
      rows={groups}
      getRowId={(group) => group.key}
      density={density}
      sort={{ columnId: sort, order }}
      onSortChange={(columnId, next) => onSortChange(columnId as SalesStatsSortBy, next)}
      onRowClick={onOpen}
      loading={loading}
      empty={empty}
    />
  );
}
