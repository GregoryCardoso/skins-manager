'use client';

import { useMemo, useState } from 'react';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDate, formatMoney } from '@/lib/format';
import { englishNameTitle, localizedOrName } from '@/lib/itemName';
import {
  countByKind, EMPTY_CONTAINER_FILTERS, filterContainers, groupContainers, hasActiveContainerFilters, OPENING_FILTERS, type ContainerFilters,
} from '@/lib/openings';
import type { OpeningContainer, OpeningTypeFilter } from '@/types/api';
import ItemImage from '../ItemImage';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Select from '../ui/Select';
import Skeleton from '../ui/Skeleton';
import TextField from '../ui/TextField';
import styles from './openings.module.css';

interface Props {
  containers: OpeningContainer[];
  loading: boolean;
  // Recipiente cujo "o que pode sair" está aberto ao lado.
  selectedCatalogId: string | null;
  onSelect: (catalogId: string) => void;
  // Abre o modal de abertura da unidade (a mais antiga do grupo).
  onOpen: (itemId: number) => void;
  openBusyId: number | null;
  onRegisterKey: (keyName: string) => void;
}

// Recipientes do estoque (D424): caixas, terminais, cápsulas e pacotes agrupados pelo nome, com a quantidade, o custo, as chaves em estoque, o
// trade lock e o holding. Filtros por tipo e por nome. A regra do que é abrível é do backend.
export default function OpeningContainerList({ containers, loading, selectedCatalogId, onSelect, onOpen, openBusyId, onRegisterKey }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const [filters, setFilters] = useState<ContainerFilters>(EMPTY_CONTAINER_FILTERS);

  const counts = useMemo(() => countByKind(containers), [containers]);
  const groups = useMemo(() => groupContainers(filterContainers(containers, filters)), [containers, filters]);
  const filtered = hasActiveContainerFilters(filters);

  return (
    <div className={styles.stack}>
      <div className={styles.filters}>
        <TextField
          label={t('openings.containers.search')}
          type="search"
          leadingIcon="search"
          value={filters.search}
          onChange={(value) => setFilters((current) => ({ ...current, search: value }))}
        />
        <Select
          label={t('openings.containers.type')}
          value={filters.type}
          onChange={(value) => setFilters((current) => ({ ...current, type: value as OpeningTypeFilter }))}
          options={OPENING_FILTERS.map((type) => ({ value: type, label: `${t(`openings.filter.${type}`)} (${counts[type]})` }))}
        />
      </div>

      {loading && <Skeleton height="10rem" />}

      {!loading && containers.length === 0 && <EmptyState icon="inventory" title={t('openings.containers.emptyTitle')} description={t('openings.containers.empty')} />}

      {!loading && containers.length > 0 && groups.length === 0 && (
        <EmptyState
          icon="search"
          title={t('openings.containers.noMatchTitle')}
          description={t('openings.containers.noMatch')}
          action={filtered ? <Button onClick={() => setFilters(EMPTY_CONTAINER_FILTERS)}>{t('openings.containers.clearFilters')}</Button> : undefined}
        />
      )}

      {!loading && groups.length > 0 && (
        <ul className={styles.list} aria-label={t('openings.containers.listLabel')}>
          {groups.map((group) => {
            const name = localizedOrName(group.name, group.localizedName);
            const single = group.units.length === 1 ? group.units[0] : null;
            const oldest = group.units[0];
            const selected = selectedCatalogId === group.catalogId;
            const isCase = group.kind === 'CASE';
            const busy = group.units.some((unit) => unit.itemId === openBusyId);
            return (
              <li key={group.catalogId} className={`${styles.row} ${selected ? styles.rowSelected : ''}`}>
                <span className={styles.media}><ItemImage category="CAIXA" url={group.imageUrl} size={44} /></span>
                <div className={styles.info}>
                  <span className={styles.name} title={englishNameTitle(group.name, group.localizedName)}>{name}</span>
                  <span className={styles.meta}>
                    {[
                      tLoose(`openings.kind.${group.kind}`),
                      t('openings.containers.quantity', { count: group.units.length }),
                      oldest.effectiveCostUsdCents !== null
                        ? t(single ? 'openings.containers.cost' : 'openings.containers.costOldest', {
                            value: `${oldest.costEstimated ? '≈ ' : ''}${formatMoney(oldest.effectiveCostUsdCents, 'USD', locale)}`,
                          })
                        : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                  <span className={styles.tags}>
                    {isCase && group.compatibleKeyCount > 0 && <Badge tone="profit" icon="check">{t('openings.containers.keysInStock', { count: group.compatibleKeyCount })}</Badge>}
                    {isCase && group.compatibleKeyCount === 0 && <Badge tone="pending" icon="alert">{t('openings.containers.noKey')}</Badge>}
                    {single?.tradeLocked && single.tradeUnlockAt && <Badge tone="lock" icon="lock">{t('openings.containers.tradeLockUntil', { date: formatDate(single.tradeUnlockAt, locale) })}</Badge>}
                    {!single && group.tradeLockedCount > 0 && <Badge tone="lock" icon="lock">{t('openings.containers.tradeLockCount', { count: group.tradeLockedCount })}</Badge>}
                    {single?.offSale && <Badge tone="holding">{t('openings.containers.holding')}</Badge>}
                    {!single && group.offSaleCount > 0 && <Badge tone="holding">{t('openings.containers.holdingCount', { count: group.offSaleCount })}</Badge>}
                  </span>
                  {isCase && group.compatibleKeyCount === 0 && group.requiredKeyName && (
                    <span className={styles.small}>{t('openings.containers.needsKey', { keyName: group.requiredKeyName })}</span>
                  )}
                </div>
                <div className={styles.actions}>
                  {isCase && group.compatibleKeyCount === 0 && group.requiredKeyName && (
                    <Button size="sm" onClick={() => onRegisterKey(group.requiredKeyName as string)}>{t('inventory.actions.registerKey')}</Button>
                  )}
                  <Button
                    size="sm"
                    variant={selected ? 'secondary' : 'ghost'}
                    aria-pressed={selected}
                    aria-label={t('openings.containers.showContentsNamed', { name })}
                    onClick={() => onSelect(group.catalogId)}
                  >
                    {t('openings.containers.showContents')}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy}
                    disabled={openBusyId !== null || (isCase && group.compatibleKeyCount === 0)}
                    aria-label={t('openings.containers.openNamed', { name })}
                    onClick={() => onOpen(oldest.itemId)}
                  >
                    {t('openings.containers.open')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
