'use client';

import { useMemo, useState } from 'react';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDate, formatFloat, formatMoney } from '@/lib/format';
import { localizedOrName } from '@/lib/itemName';
import { EMPTY_PICKER_FILTERS, filterCandidates, hasActivePickerFilters, rarityOptions, type PickerFilters, type VariantFilter } from '@/lib/tradeUp';
import type { TradeUpCandidate } from '@/types/api';
import ItemImage from '../ItemImage';
import Badge from '../ui/Badge';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import EmptyState from '../ui/EmptyState';
import Select from '../ui/Select';
import Skeleton from '../ui/Skeleton';
import TextField from '../ui/TextField';
import styles from './tradeUps.module.css';
import { hangingKindKey, rarityText, reasonText } from './tradeUpText';

// Limite de linhas desenhadas de uma vez (o estoque pode ter centenas de skins; os filtros reduzem a lista).
export const PICKER_RENDER_LIMIT = 150;

interface Props {
  units: TradeUpCandidate[];
  selectedIds: number[];
  // Vagas do contrato (10, ou 5 nos Secretos); cheio = só dá para remover.
  capacity: number;
  loading: boolean;
  catalogHasCollections: boolean;
  onToggle: (id: number) => void;
  // "Testar craft" (17.2): a unidade em trade lock também pode ser escolhida (D436) e os botões falam em craft.
  craft?: boolean;
}

// Seletor de entradas (D419): as skins em estoque, com o motivo traduzido das que não entram (trade lock com a data de liberação, sem coleção,
// etc.), o aviso do chaveiro/Sticker Slab pendurado, a raridade, a coleção, o float e o custo. Filtros por nome, raridade e variante.
export default function TradeUpInputPicker({ units, selectedIds, capacity, loading, catalogHasCollections, onToggle, craft = false }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const [filters, setFilters] = useState<PickerFilters>(EMPTY_PICKER_FILTERS);
  const patch = (partial: Partial<PickerFilters>) => setFilters((current) => ({ ...current, ...partial }));

  const rarities = useMemo(() => rarityOptions(units), [units]);
  const visible = useMemo(() => filterCandidates(units, filters), [units, filters]);
  const shown = visible.slice(0, PICKER_RENDER_LIMIT);
  const selected = new Set(selectedIds);
  const full = selectedIds.length >= capacity;
  const filtered = hasActivePickerFilters(filters);

  const variantOptions: { value: VariantFilter; label: string }[] = [
    { value: 'ALL', label: t('tradeUps.picker.allVariants') },
    { value: 'NORMAL', label: tLoose('enums.variant.NORMAL') },
    { value: 'STATTRAK', label: tLoose('enums.variant.STATTRAK') },
    { value: 'SOUVENIR', label: tLoose('enums.variant.SOUVENIR') },
  ];

  return (
    <div className={styles.stack}>
      {!catalogHasCollections && !loading && <Banner tone="warning" announce={false}>{t('tradeUps.picker.catalogMissing')}</Banner>}

      <div className={styles.filters}>
        <TextField
          label={t('tradeUps.picker.search')}
          type="search"
          leadingIcon="search"
          value={filters.search}
          onChange={(value) => patch({ search: value })}
        />
        <Select
          label={t('tradeUps.picker.rarity')}
          value={filters.rarity}
          placeholder={t('tradeUps.picker.allRarities')}
          onChange={(value) => patch({ rarity: value })}
          options={[{ value: '', label: t('tradeUps.picker.allRarities') }, ...rarities.map((rarity) => ({ value: rarity, label: rarityText(tLoose, rarity) }))]}
        />
        <Select
          label={t('tradeUps.picker.variant')}
          value={filters.variant}
          onChange={(value) => patch({ variant: value as VariantFilter })}
          options={variantOptions}
        />
      </div>
      <Checkbox label={t('tradeUps.picker.eligibleOnly')} checked={filters.eligibleOnly} onChange={(checked) => patch({ eligibleOnly: checked })} />

      {loading && <Skeleton height="12rem" />}

      {!loading && units.length === 0 && <EmptyState icon="inventory" title={t('tradeUps.picker.emptyTitle')} description={t('tradeUps.picker.empty')} />}

      {!loading && units.length > 0 && visible.length === 0 && (
        <EmptyState
          icon="search"
          title={t('tradeUps.picker.noMatchTitle')}
          description={t('tradeUps.picker.noMatch')}
          action={filtered ? <Button onClick={() => setFilters(EMPTY_PICKER_FILTERS)}>{t('tradeUps.picker.clearFilters')}</Button> : undefined}
        />
      )}

      {!loading && shown.length > 0 && (
        <ul className={styles.pickerList} aria-label={t('tradeUps.picker.listLabel')}>
          {shown.map((unit) => {
            const isSelected = selected.has(unit.id);
            const blockedByFull = !isSelected && full;
            const lockedOnly = craft && unit.reason === 'INPUT_TRADE_LOCKED';
            const selectable = unit.eligible || lockedOnly || (craft && isSelected);
            const name = localizedOrName(unit.name, unit.localizedName);
            const details: string[] = [];
            if (unit.variant && unit.variant !== 'NORMAL') details.push(tLoose(`enums.variant.${unit.variant}`));
            if (unit.exterior) details.push(tLoose(`enums.exteriorShort.${unit.exterior}`));
            if (unit.floatValue !== null) details.push(`float ${formatFloat(unit.floatValue, locale)}`);
            const info: string[] = [];
            if (unit.rarity) info.push(rarityText(tLoose, unit.rarity));
            const group = unit.groups.find((g) => g.kind === 'COLLECTION') ?? unit.groups[0];
            if (group) info.push(unit.groups.length > 1 ? t('tradeUps.picker.groupMore', { name: group.name, count: unit.groups.length - 1 }) : group.name);
            if (unit.effectiveCostUsdCents !== null) info.push(`${unit.costEstimated ? '≈ ' : ''}${formatMoney(unit.effectiveCostUsdCents, 'USD', locale)}`);
            return (
              <li key={unit.id} className={`${styles.row} ${isSelected ? styles.rowSelected : ''} ${selectable ? '' : styles.rowBlocked}`}>
                <span className={styles.media}><ItemImage category="SKIN" url={unit.imageUrl} size={40} /></span>
                <div className={styles.info}>
                  <span className={styles.name}>{name}</span>
                  {details.length > 0 && <span className={styles.meta}>{details.join(' · ')}</span>}
                  {info.length > 0 && <span className={styles.meta}>{info.join(' · ')}</span>}
                  <span className={styles.tags}>
                    {unit.tradeUnlockAt && unit.reason === 'INPUT_TRADE_LOCKED' && <Badge tone="lock" icon="lock">{t('tradeUps.picker.tradeLockUntil', { date: formatDate(unit.tradeUnlockAt, locale) })}</Badge>}
                    {unit.saleState === 'OFF_SALE' && <Badge tone="holding">{t('tradeUps.picker.holding')}</Badge>}
                    {unit.hanging && <Badge tone="pending" icon="alert">{t(hangingKindKey(unit.hanging.kind), { name: unit.hanging.name })}</Badge>}
                  </span>
                  {!unit.eligible && !lockedOnly && unit.reason && <span className={styles.reason}>{reasonText(tLoose, locale, unit.reason, unit.tradeUnlockAt)}</span>}
                </div>
                {selectable && (
                  <Button
                    size="sm"
                    variant={isSelected ? 'secondary' : 'primary'}
                    disabled={blockedByFull}
                    aria-pressed={isSelected}
                    aria-label={craft
                      ? t(isSelected ? 'crafts.stock.removeNamed' : 'crafts.stock.addNamed', { name })
                      : t(isSelected ? 'tradeUps.picker.removeNamed' : 'tradeUps.picker.addNamed', { name })}
                    onClick={() => onToggle(unit.id)}
                  >
                    {isSelected ? t('tradeUps.picker.remove') : t('tradeUps.picker.add')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!loading && visible.length > PICKER_RENDER_LIMIT && (
        <p className={styles.small}>{t('tradeUps.picker.truncated', { shown: PICKER_RENDER_LIMIT, total: visible.length })}</p>
      )}
    </div>
  );
}
