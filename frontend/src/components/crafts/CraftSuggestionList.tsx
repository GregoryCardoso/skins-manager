'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDate } from '@/lib/format';
import { localizedOrName } from '@/lib/itemName';
import { queryKeys } from '@/lib/queryKeys';
import { formatChance, formatFloatShort } from '@/lib/tradeUp';
import { getCraftSuggestions } from '@/services/api';
import type { CraftNearMiss, CraftSuggestion, CraftSuggestions } from '@/types/api';
import ItemImage from '../ItemImage';
import { rarityText } from '../tradeUps/tradeUpText';
import Badge from '../ui/Badge';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import Disclosure from '../ui/Disclosure';
import EmptyState from '../ui/EmptyState';
import Panel from '../ui/Panel';
import Spinner from '../ui/Spinner';
import CraftPriceFetchButton from './CraftPriceFetchButton';
import { craftErrorMessage, usdText } from './craftText';
import styles from './crafts.module.css';

interface Props {
  // A aba está à vista (escondida, não recalcula).
  active: boolean;
  onTest: (itemIds: number[]) => void;
  onUseInContract: (itemIds: number[]) => void;
}

// Aba "Sugestões" (17.4, D440): as melhores encontradas com o estoque, as que só faltam preços e o que está quase completo. Só leitura.
export default function CraftSuggestionList({ active, onTest, onUseInContract }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const [includeHolding, setIncludeHolding] = useState(false);
  const query = useQuery({
    queryKey: queryKeys.items.crafts.suggestions(includeHolding),
    queryFn: ({ signal }) => getCraftSuggestions(includeHolding, signal),
    enabled: active,
    placeholderData: keepPreviousData,
    // Cada pedido é uma busca inteira no backend: voltar à janela não refaz.
    refetchOnWindowFocus: false,
  });
  const data: CraftSuggestions | null = query.data ?? null;
  // Depois de aparecer, o quadro "Faltam preços" fica: sem ele sumiriam o resultado da busca e o foco do botão.
  const [hadPending, setHadPending] = useState(false);
  if (!hadPending && data && data.missingPriceCount > 0) setHadPending(true);
  const stale = query.isPlaceholderData || Boolean(query.error);

  const kindTitle = (entry: CraftSuggestion) => t('crafts.suggestions.cardTitle', {
    from: rarityText(tLoose, entry.rarity), to: rarityText(tLoose, entry.resultRarity),
  });

  // Cartão de um conjunto. `n` distingue os botões (a mesma raridade se repete).
  const card = (entry: CraftSuggestion, n: number, pendingKeys: number | null) => {
    const { totals } = entry;
    const currency = totals.approxCurrency;
    const unavailable = t('crafts.unavailableValue');
    const stats: [string, string][] = [
      [t('crafts.summary.cost'), usdText(tLoose, locale, totals.costUsdCents, totals.approx.cost, currency)],
      ...(pendingKeys === null ? ([
        [t('crafts.summary.expectedNet'), usdText(tLoose, locale, totals.expectedNetUsdCents, totals.approx.expectedNet, currency)],
        [t('crafts.summary.expectedProfit'), usdText(tLoose, locale, totals.expectedProfitUsdCents, totals.approx.expectedProfit, currency)],
        [t('crafts.summary.advantage'), usdText(tLoose, locale, totals.advantageUsdCents, totals.approx.advantage, currency)],
        [t('crafts.summary.profitChance'), totals.profitChance === null ? unavailable : formatChance(totals.profitChance, locale)],
        [t('crafts.summary.worst'), usdText(tLoose, locale, totals.worst?.profitUsdCents ?? null, totals.approx.worstProfit, currency)],
      ] as [string, string][]) : []),
    ];
    const hanging = entry.inputs.some((input) => input.hanging);
    return (
      <li key={entry.key} className={styles.entry}>
        <div className={styles.entryHead}>
          <div className={styles.grow}>
            <strong className={styles.name}>{n}. {kindTitle(entry)}</strong>
            <div className={styles.small}>{entry.groups.map((group) => `${group.name} (${group.inputCount})`).join(' · ')}</div>
          </div>
          <div className={styles.tags}>
            {entry.stattrak && <Badge tone="info">{tLoose('enums.variant.STATTRAK')}</Badge>}
            {pendingKeys !== null && <Badge tone="pending">{t('crafts.suggestions.missingKeys', { count: pendingKeys })}</Badge>}
          </div>
        </div>
        <dl className={styles.stats}>
          {stats.map(([label, value]) => (
            <div key={label}>
              <dt className={styles.small}>{label}</dt>
              <dd className={styles.mono}>{value}</dd>
            </div>
          ))}
        </dl>
        {entry.stalePriceAt && <p className={styles.note}>{t('crafts.suggestions.stalePrice', { date: formatDate(entry.stalePriceAt, locale) })}</p>}
        {hanging && <p className={styles.note}>{t('crafts.suggestions.hanging')}</p>}
        <Disclosure label={t('crafts.suggestions.inputs', { count: entry.inputs.length })}>
          <ul className={styles.list}>
            {entry.inputs.map((input) => (
              <li key={input.itemId} className={styles.entryHead}>
                <ItemImage category="SKIN" url={input.imageUrl} size={28} />
                <span className={styles.grow}>
                  {localizedOrName(input.name, input.localizedName)}
                  {input.floatValue !== null && <span className={styles.small}> · float {formatFloatShort(input.floatValue, locale)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
        <div className={styles.actions}>
          <Button size="sm" aria-label={t('crafts.suggestions.testNamed', { number: n })} onClick={() => onTest(entry.itemIds)}>{t('crafts.suggestions.test')}</Button>
          <Button size="sm" variant="primary" aria-label={t('crafts.suggestions.useNamed', { number: n })} onClick={() => onUseInContract(entry.itemIds)}>
            {t('crafts.useInContract')}
          </Button>
        </div>
      </li>
    );
  };

  const nearCard = (near: CraftNearMiss) => {
    const rarity = rarityText(tLoose, near.rarity);
    return (
      <li key={`${near.rarity}|${near.stattrak}`} className={styles.entry}>
        <div className={styles.entryHead}>
          <span className={styles.grow}>{t('crafts.suggestions.nearCard', { rarity, have: near.have, missing: near.missing })}</span>
          {near.stattrak && <Badge tone="info">{tLoose('enums.variant.STATTRAK')}</Badge>}
          <Button size="sm" aria-label={t('crafts.suggestions.testNear', { rarity })} onClick={() => onTest(near.itemIds)}>{t('crafts.suggestions.test')}</Button>
        </div>
      </li>
    );
  };

  const excluded = data
    ? ([['excludedLocked', data.excluded.locked], ['excludedHolding', data.excluded.holding], ['excludedNoFloat', data.excluded.noFloat], ['excludedOther', data.excluded.other]] as const)
      .filter(([, count]) => count > 0)
      .map(([key, count]) => t(`crafts.suggestions.${key}`, { count }))
    : [];
  const blocked = data?.blockedReason ?? null;
  const total = data ? data.suggestions.length : 0;

  return (
    <div className={styles.layout}>
      <Banner tone="info" announce={false}>{t('crafts.disclaimer')}</Banner>
      <div className={styles.stack}>
        <Checkbox label={t('crafts.suggestions.includeHolding')} checked={includeHolding} onChange={setIncludeHolding} />
        {data?.saleStore && <p className={styles.note}>{t('crafts.suggestions.saleStore', { name: data.saleStore.name })}</p>}
      </div>
      {query.error && (
        <Banner tone="danger" onRetry={() => { void query.refetch(); }}>{t('crafts.suggestions.loadError', { reason: craftErrorMessage(query.error, tLoose, locale) })}</Banner>
      )}
      {!data && !query.error && <Spinner size="sm" label={t('crafts.suggestions.loading')} />}
      {blocked && <EmptyState icon="alert" title={t('crafts.suggestions.blockedTitle')} description={t(`crafts.suggestions.blocked.${blocked}`)} />}
      {data && !blocked && (
        <div className={styles.stack} aria-busy={query.isFetching}>
          <Panel title={t('crafts.suggestions.listTitle')} hint={t('crafts.suggestions.alternatives')}>
            {total === 0 ? (
              <EmptyState icon="tradeUp" title={t('crafts.suggestions.emptyTitle')} description={t('crafts.suggestions.emptyDescription')} />
            ) : (
              <ul className={styles.cards} aria-label={t('crafts.suggestions.listTitle')}>{data.suggestions.map((entry, index) => card(entry, index + 1, null))}</ul>
            )}
          </Panel>

          {(hadPending || data.pendingPrices.length > 0 || data.missingPriceCount > 0) && (
            <Panel
              title={t(data.pendingPrices.length > 0 ? 'crafts.suggestions.pendingTitle' : 'crafts.suggestions.pricesTitle')}
              hint={data.pendingPrices.length > 0 ? t('crafts.suggestions.pendingHint') : data.missingPriceCount > 0 ? t('crafts.suggestions.pricesHint') : undefined}
            >
              <div className={styles.stack}>
                <CraftPriceFetchButton target={{ includeHolding }} missing={query.error ? null : data.missingPriceCount} stale={stale} />
                <ul className={styles.cards} aria-label={t('crafts.suggestions.pendingTitle')}>
                  {data.pendingPrices.map((entry, index) => card(entry, total + index + 1, entry.missingPriceKeys))}
                </ul>
              </div>
            </Panel>
          )}

          {data.nearMisses.length > 0 && (
            <Panel title={t('crafts.suggestions.nearTitle')} hint={t('crafts.suggestions.nearHint')}>
              <ul className={styles.list} aria-label={t('crafts.suggestions.nearTitle')}>{data.nearMisses.map(nearCard)}</ul>
            </Panel>
          )}

          {excluded.length > 0 && <p className={styles.note}>{t('crafts.suggestions.excluded', { list: excluded.join(', ') })}</p>}
          {data.unpriceableCount > 0 && <p className={styles.note}>{t('crafts.suggestions.unpriceable', { count: data.unpriceableCount })}</p>}
          {data.truncated && <p className={styles.note}>{t('crafts.suggestions.truncated')}</p>}
        </div>
      )}
    </div>
  );
}
