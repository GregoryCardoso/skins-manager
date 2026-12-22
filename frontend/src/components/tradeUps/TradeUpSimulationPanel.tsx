'use client';

import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { errorMessageFor } from '@/i18n/errorMessage';
import { formatMoney } from '@/lib/format';
import { localizedOrName } from '@/lib/itemName';
import { formatChance, formatFloatShort, splitSimulationErrors } from '@/lib/tradeUp';
import type { TradeUpCandidate, TradeUpSimulation, TradeUpWarning } from '@/types/api';
import ItemImage from '../ItemImage';
import Badge from '../ui/Badge';
import Banner from '../ui/Banner';
import Spinner from '../ui/Spinner';
import styles from './tradeUps.module.css';
import TradeUpHangingWarning from './TradeUpHangingWarning';
import { rarityText, reasonText } from './tradeUpText';

interface Props {
  // Entradas escolhidas (para dar nome aos erros por entrada).
  units: TradeUpCandidate[];
  capacity: number;
  simulation: TradeUpSimulation | null;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  onDetach?: (itemId: number) => void;
  busyItemId?: number | null;
}

// Avisos com texto próprio (D419): `tradeUps.warnings.<tipo>`. O do pendurado tem bloco próprio (com a lista e o atalho "Separar").
const GENERIC_WARNINGS: Record<Exclude<TradeUpWarning['type'], 'HANGING_COMPONENT_LOST'>, 'tradeUps.warnings.AMBIGUOUS_GROUP' | 'tradeUps.warnings.FLOAT_UNAVAILABLE'> = {
  AMBIGUOUS_GROUP: 'tradeUps.warnings.AMBIGUOUS_GROUP',
  FLOAT_UNAVAILABLE: 'tradeUps.warnings.FLOAT_UNAVAILABLE',
};

// Painel de simulação (D419): resultados possíveis com imagem, chance e float previsto, coleções com a participação, custo, avisos e erros.
// Com o contrato incompleto a chance vale sobre as entradas já escolhidas (prévia parcial, decidido pelo usuário em 2026-12-22).
export default function TradeUpSimulationPanel({ units, capacity, simulation, loading, error, onRetry, onDetach, busyItemId = null }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();

  if (units.length === 0) return <p className={styles.muted}>{t('tradeUps.simulation.pickFirst')}</p>;
  if (error) return <Banner tone="danger" onRetry={onRetry}>{t('tradeUps.simulation.loadError', { reason: errorMessageFor(error, tLoose, locale) })}</Banner>;
  if (!simulation) return <Spinner size="sm" label={t('tradeUps.simulation.loading')} />;

  const nameOf = (id: number) => {
    const unit = units.find((u) => u.id === id);
    return unit ? localizedOrName(unit.name, unit.localizedName) : `#${id}`;
  };
  const { perItem, general } = splitSimulationErrors(simulation.errors);
  const blocked = simulation.errors.length > 0;
  const partial = !blocked && !simulation.complete;
  const total = simulation.requiredCount ?? capacity;
  const showWarning = (warning: TradeUpWarning): warning is TradeUpWarning & { type: keyof typeof GENERIC_WARNINGS } => warning.type !== 'HANGING_COMPONENT_LOST';

  return (
    <div className={styles.stack} aria-busy={loading}>
      {blocked && (
        <Banner tone="danger" title={t('tradeUps.simulation.blockedTitle')} announce={false}>
          <ul className={styles.errorList}>
            {general.map((error, index) => (
              <li key={`g-${index}`}>{reasonText(tLoose, locale, error.reason, error.tradeUnlockAt)}</li>
            ))}
            {perItem.map((error, index) => (
              <li key={`i-${index}`}>{t('tradeUps.simulation.itemError', { name: nameOf(error.itemId as number), reason: reasonText(tLoose, locale, error.reason, error.tradeUnlockAt) })}</li>
            ))}
          </ul>
        </Banner>
      )}

      {partial && (
        <Banner tone="info" announce={false}>{t('tradeUps.simulation.partial', { count: units.length, total })}</Banner>
      )}

      {!blocked && simulation.contractKind && (
        <div className={styles.summary}>
          <span>
            {t(simulation.contractKind === 'COVERT_GOLD' ? 'tradeUps.simulation.kindGold' : 'tradeUps.simulation.kindStandard', {
              from: rarityText(tLoose, simulation.rarity),
              to: rarityText(tLoose, simulation.resultRarity),
            })}
          </span>
          {simulation.stattrak && <Badge tone="info">{tLoose('enums.variant.STATTRAK')}</Badge>}
          {simulation.totalCostUsdCents !== null && (
            <span>{t('tradeUps.simulation.totalCost', { value: `${simulation.costEstimated ? '≈ ' : ''}${formatMoney(simulation.totalCostUsdCents, 'USD', locale)}` })}</span>
          )}
        </div>
      )}

      {!blocked && simulation.groups.length > 0 && (
        <section className={styles.stack} aria-label={t('tradeUps.simulation.groupsTitle')}>
          <h3 className={styles.small}>{t(simulation.contractKind === 'COVERT_GOLD' ? 'tradeUps.simulation.cratesTitle' : 'tradeUps.simulation.groupsTitle')}</h3>
          <ul className={styles.groups}>
            {simulation.groups.map((group) => (
              <li key={`${group.kind}:${group.id}`} className={styles.group}>
                <span>{t('tradeUps.simulation.groupLine', { name: group.name, inputs: group.inputCount })}</span>
                <strong className={styles.mono}>{formatChance(group.probability, locale)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!blocked && simulation.outcomes.length > 0 && (
        <section className={styles.stack} aria-label={t('tradeUps.simulation.outcomesTitle')}>
          <h3 className={styles.small}>{t('tradeUps.simulation.outcomesTitle')}</h3>
          <ul className={styles.outcomes}>
            {simulation.outcomes.map((outcome) => (
              <li key={outcome.catalogIds.join('|')} className={styles.outcome}>
                <ItemImage category={outcome.category} url={outcome.imageUrl} size={44} />
                <div className={styles.info}>
                  <span className={styles.name}>{localizedOrName(outcome.name, outcome.localizedName)}</span>
                  {outcome.phases.length > 1 && <span className={styles.meta}>{outcome.phases.join(' · ')}</span>}
                  <span className={styles.meta}>
                    {outcome.predictedFloat !== null
                      ? t('tradeUps.simulation.predicted', {
                          float: formatFloatShort(outcome.predictedFloat, locale),
                          exterior: outcome.predictedExterior ? tLoose(`enums.exteriorShort.${outcome.predictedExterior}`) : t('common.none'),
                        })
                      : t('tradeUps.simulation.predictedUnavailable')}
                  </span>
                </div>
                <span className={styles.chance} aria-label={t('tradeUps.simulation.chanceLabel', { value: formatChance(outcome.probability, locale) })}>
                  {formatChance(outcome.probability, locale)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {simulation.warnings.filter(showWarning).map((warning) => (
        <Banner key={warning.type} tone="warning" announce={false}>
          {t(GENERIC_WARNINGS[warning.type], { count: warning.itemIds.length })}
        </Banner>
      ))}

      <TradeUpHangingWarning hangingLost={simulation.hangingLost} onDetach={onDetach} busyItemId={busyItemId} />
    </div>
  );
}
