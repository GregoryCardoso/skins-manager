'use client';

import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { findOutcomePrice } from '@/lib/craft';
import { formatMoney } from '@/lib/format';
import { localizedOrName } from '@/lib/itemName';
import { formatChance, formatFloatShort } from '@/lib/tradeUp';
import type { CraftEvaluation, CraftOutcomePrice, CraftOutcomeView, CraftPrice, Store } from '@/types/api';
import ItemImage from '../ItemImage';
import Badge from '../ui/Badge';
import Select from '../ui/Select';
import CraftPriceEditor from './CraftPriceEditor';
import styles from './crafts.module.css';
import { missingText, priceSourceText, usdText } from './craftText';

interface Props {
  evaluation: CraftEvaluation;
  outcomePrices: readonly CraftOutcomePrice[];
  // Lojas de venda que podem ser escolhidas.
  stores: Store[];
  allStores: Store[];
  onChange: (outcome: CraftOutcomeView, patch: { price?: CraftPrice | null; storeId?: number | null }) => void;
}

const SAME = 'SAME';

// Resultados possíveis: chance, float e desgaste previstos, preço (editável, com a data), loja de venda e líquido.
export default function CraftOutcomeTable({ evaluation, outcomePrices, stores, allStores, onChange }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const stattrak = evaluation.stattrak === true;
  return (
    <ul className={styles.list} aria-label={t('crafts.outcomes.title')}>
      {evaluation.outcomes.map((outcome) => {
        const name = localizedOrName(outcome.name, outcome.localizedName);
        const typed = findOutcomePrice(outcomePrices, outcome, stattrak);
        const storeId = typed?.storeId ?? null;
        const store = storeId === null ? evaluation.saleStore : allStores.find((s) => s.id === storeId) ?? null;
        // Loja já escolhida continua na lista mesmo que tenha saído de venda.
        const options = storeId !== null && !stores.some((s) => s.id === storeId) ? [...stores, ...allStores.filter((s) => s.id === storeId)] : stores;
        return (
          <li key={outcome.outcomeKey} className={styles.entry}>
            <div className={styles.entryHead}>
              <ItemImage category={outcome.category} url={outcome.imageUrl} size={44} />
              <div className={styles.grow}>
                <strong className={styles.name}>{name}</strong>
                <div className={styles.small}>
                  {outcome.predictedFloat !== null
                    ? t('tradeUps.simulation.predicted', {
                        float: formatFloatShort(outcome.predictedFloat, locale),
                        exterior: outcome.predictedExterior ? tLoose(`enums.exteriorShort.${outcome.predictedExterior}`) : t('common.none'),
                      })
                    : t('tradeUps.simulation.predictedUnavailable')}
                </div>
                {outcome.nearExteriorBoundary && (
                  <div className={styles.tags}><Badge tone="pending" icon="alert">{t('crafts.outcomes.nearBoundary')}</Badge></div>
                )}
              </div>
              <span className={styles.chance} aria-label={t('tradeUps.simulation.chanceLabel', { value: formatChance(outcome.probability, locale) })}>
                {formatChance(outcome.probability, locale)}
              </span>
            </div>

            <div className={styles.values}>
              <span>
                <span className={styles.small}>{t('crafts.outcomes.price')} </span>
                <strong className={styles.mono}>{outcome.price ? formatMoney(outcome.price.cents, outcome.price.currency, locale) : t('crafts.unavailableValue')}</strong>
              </span>
              <span className={styles.small}>{outcome.price ? priceSourceText(tLoose, locale, outcome.price) : missingText(tLoose, outcome.missingReason)}</span>
            </div>
            <div className={styles.values}>
              <span>
                <span className={styles.small}>{t('crafts.outcomes.net')} </span>
                <strong className={styles.mono}>{usdText(tLoose, locale, outcome.netUsdCents, outcome.approxNetCents, evaluation.totals.approxCurrency)}</strong>
              </span>
              {outcome.price && outcome.netUsdCents === null && <span className={styles.small}>{missingText(tLoose, outcome.missingReason)}</span>}
            </div>
            {outcome.phases.length > 1 && outcome.price?.origin !== 'MANUAL' && (
              <p className={styles.note}>
                {outcome.price?.phase ? t('crafts.outcomes.cheapestPhase', { phase: outcome.price.phase }) : t('crafts.outcomes.phasesNote')}
                {outcome.price && outcome.phasesWithoutPrice.length > 0 ? ` ${t('crafts.outcomes.phasesWithoutPrice', { phases: outcome.phasesWithoutPrice.join(', ') })}` : ''}
              </p>
            )}

            <div className={styles.outcomeControls}>
              <Select
                label={t('crafts.outcomes.storeFor', { name })}
                value={storeId === null ? SAME : String(storeId)}
                onChange={(value) => onChange(outcome, { storeId: value === SAME ? null : Number(value) })}
                options={[{ value: SAME, label: t('crafts.outcomes.sameStore') }, ...options.map((s) => ({ value: String(s.id), label: s.name }))]}
              />
              <CraftPriceEditor
                name={name}
                price={typed?.price ?? null}
                defaultCurrency={store?.currency ?? 'USD'}
                min={1}
                onChange={(price) => onChange(outcome, { price })}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
