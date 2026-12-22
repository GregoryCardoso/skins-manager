'use client';

import { useQuery } from '@tanstack/react-query';
import { errorMessageFor } from '@/i18n/errorMessage';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { englishNameTitle, localizedOrName } from '@/lib/itemName';
import { formatOddsPercent, oddsForGroup, oddsWithoutItems } from '@/lib/openings';
import { queryKeys } from '@/lib/queryKeys';
import { getOpeningContents } from '@/services/api';
import type { OpeningContentGroup, OpeningContents, OpeningOdds } from '@/types/api';
import ItemImage from '../ItemImage';
import Banner from '../ui/Banner';
import Disclosure from '../ui/Disclosure';
import Skeleton from '../ui/Skeleton';
import { rarityText } from '../tradeUps/tradeUpText';
import styles from './openings.module.css';

interface Props {
  // Recipiente escolhido na lista (id do catálogo); nulo = nenhum.
  catalogId: string | null;
}

type Loose = ReturnType<typeof useTLoose>;

// "O que pode sair" do recipiente (D424), pelo catálogo: por raridade, da mais alta para a mais baixa, com as facas e luvas no grupo "item raro
// especial ★" recolhido. A chance oficial (divulgada pela Valve) aparece por raridade, só nas caixas com chave; nunca por item.
export default function OpeningContentsPanel({ catalogId }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const query = useQuery({
    queryKey: queryKeys.items.openings.contents(catalogId ?? ''),
    queryFn: ({ signal }) => getOpeningContents(catalogId as string, signal),
    enabled: catalogId !== null,
  });

  if (catalogId === null) return <p className={styles.muted}>{t('openings.contents.pick')}</p>;
  if (query.isPending) return <Skeleton lines={4} height="2.5rem" />;
  if (query.error) {
    return <Banner tone="danger" onRetry={() => { void query.refetch(); }}>{t('openings.contents.loadError', { reason: errorMessageFor(query.error, tLoose, locale) })}</Banner>;
  }
  const contents = query.data;
  const name = localizedOrName(contents.name, contents.localizedName);
  const missingOdds = oddsWithoutItems(contents);

  return (
    <div className={styles.stack}>
      <div className={styles.contentRow} aria-label={t('openings.contents.forName', { name })} role="group">
        <ItemImage category="CAIXA" url={contents.imageUrl} size={44} />
        <div className={styles.info}>
          <strong className={styles.name} title={englishNameTitle(contents.name, contents.localizedName)}>{name}</strong>
          <span className={styles.meta}>{tLoose(`openings.kind.${contents.kind}`)}</span>
        </div>
      </div>
      {!contents.available && (
        <Banner tone="info" announce={false}>{t(contents.unavailableReason === 'CATALOG_WITHOUT_COLLECTIONS' ? 'openings.contents.unavailable.CATALOG_WITHOUT_COLLECTIONS' : 'openings.contents.unavailable.NO_CONTENTS')}</Banner>
      )}
      {contents.officialOdds && <p className={styles.oddsNote}>{t('openings.contents.oddsNote')}</p>}
      {(contents.groups.length > 0 || missingOdds.length > 0) && (
        <div className={styles.scroll}>
          {contents.groups.map((group) => (
            <ContentGroup key={group.rareSpecial ? 'special' : group.rarity ?? 'other'} group={group} contents={contents} tLoose={tLoose} locale={locale} />
          ))}
          {missingOdds.map((row) => (
            <section key={row.rareSpecial ? 'special' : row.rarity ?? 'other'} className={styles.group}>
              <GroupHead title={groupTitle(tLoose, row)} odds={row} locale={locale} />
              <p className={styles.small}>{t('openings.contents.noItemsOfRarity')}</p>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

const groupTitle = (tLoose: Loose, group: Pick<OpeningContentGroup, 'rarity' | 'rareSpecial'>): string =>
  group.rareSpecial ? tLoose('openings.contents.rareSpecial') : rarityText(tLoose, group.rarity) || tLoose('openings.contents.otherRarity');

function GroupHead({ title, odds, locale }: { title: string; odds: OpeningOdds | null; locale: string }) {
  const t = useT();
  return (
    <div className={styles.groupHead}>
      <h4 className={styles.groupTitle}>{title}</h4>
      {odds && <span className={styles.odds}>{t('openings.contents.oddsValue', { value: formatOddsPercent(odds.percent, locale) })}</span>}
    </div>
  );
}

function ContentGroup({ group, contents, tLoose, locale }: { group: OpeningContentGroup; contents: OpeningContents; tLoose: Loose; locale: string }) {
  const t = useT();
  const items = (
    <ul className={styles.contentList}>
      {group.items.map((item) => (
        <li key={item.catalogIds.join('|')} className={styles.contentRow}>
          <ItemImage category={item.category} url={item.imageUrl} size={36} />
          <div className={styles.info}>
            <span className={styles.name} title={englishNameTitle(item.name, item.localizedName)}>{localizedOrName(item.name, item.localizedName)}</span>
            {item.phases.length > 1 && <span className={styles.meta}>{item.phases.join(' · ')}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <section className={styles.group} aria-label={groupTitle(tLoose, group)}>
      <GroupHead title={groupTitle(tLoose, group)} odds={oddsForGroup(contents.officialOdds, group)} locale={locale} />
      {group.rareSpecial ? <Disclosure label={t('openings.contents.showItems', { count: group.items.length })}>{items}</Disclosure> : items}
    </section>
  );
}
