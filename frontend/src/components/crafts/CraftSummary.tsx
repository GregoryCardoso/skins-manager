'use client';

import type { ReactNode } from 'react';
import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatMoney } from '@/lib/format';
import { localizedOrName } from '@/lib/itemName';
import { formatChance } from '@/lib/tradeUp';
import type { CraftEvaluation, CraftExtreme } from '@/types/api';
import StatCard, { PositionStrip } from '../ui/StatCard';
import styles from './crafts.module.css';
import { missingText, usdText } from './craftText';

const isNil = (v: unknown): v is null | undefined => v === null || v === undefined;
const toneOf = (cents: number | null) => (cents === null || cents === 0 ? 'neutral' : cents > 0 ? 'profit' : 'loss');

// Resumo do craft. Sem a conta (bloqueado, incompleto ou faltando preço) os valores ficam "indisponível", nunca zero.
export default function CraftSummary({ evaluation }: { evaluation: CraftEvaluation | null }) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const totals = evaluation?.totals ?? null;
  const currency = totals?.approxCurrency ?? null;
  const money = (cents: number | null | undefined, approx: number | null | undefined) => usdText(tLoose, locale, cents ?? null, approx ?? null, currency);
  // Nos cards o "≈" fica numa linha própria, como nas outras telas.
  const stacked = (cents: number | null | undefined, approx: number | null | undefined) => (
    <>
      {money(cents, null)}
      {!isNil(cents) && !isNil(approx) && currency !== null && (
        <small className={styles.approx}>{t('common.approx', { value: formatMoney(approx, currency, locale) })}</small>
      )}
    </>
  );

  // Melhor e pior caso: o lucro, com quanto se recebe e qual skin.
  const extreme = (found: CraftExtreme | null | undefined, approxProfit: number | null | undefined) => {
    if (!found) return { value: t('crafts.unavailableValue') as ReactNode, note: null as string | null, cents: null };
    const outcome = evaluation?.outcomes.find((o) => o.outcomeKey === found.outcomeKey);
    return {
      value: stacked(found.profitUsdCents, approxProfit),
      note: t('crafts.summary.extremeNote', {
        name: outcome ? localizedOrName(outcome.name, outcome.localizedName) : '',
        value: money(found.netUsdCents, outcome?.approxNetCents),
      }),
      cents: found.profitUsdCents,
    };
  };
  const best = extreme(totals?.best, totals?.approx.bestProfit);
  const worst = extreme(totals?.worst, totals?.approx.worstProfit);
  const profit = totals?.expectedProfitUsdCents ?? null;
  const advantage = totals?.advantageUsdCents ?? null;
  const missing = evaluation?.missing ?? [];
  const reasons = [...new Set(missing.map((m) => m.reason))];

  return (
    <div className={styles.stack}>
      <PositionStrip label={t('crafts.summary.label')}>
        <StatCard label={t('crafts.summary.expectedProfit')} value={stacked(profit, totals?.approx.expectedProfit)} tone={toneOf(profit)} />
        <StatCard
          label={t('crafts.summary.advantage')}
          value={stacked(advantage, totals?.approx.advantage)}
          tone={toneOf(advantage)}
          help={t('crafts.summary.advantageHelp')}
        />
        <StatCard
          label={t('crafts.summary.profitChance')}
          value={totals?.profitChance === null || totals?.profitChance === undefined ? t('crafts.unavailableValue') : formatChance(totals.profitChance, locale)}
        />
        <StatCard label={t('crafts.summary.worst')} value={worst.value} note={worst.note} tone={toneOf(worst.cents)} />
        <StatCard label={t('crafts.summary.best')} value={best.value} note={best.note} tone={toneOf(best.cents)} />
        <StatCard label={t('crafts.summary.cost')} value={stacked(totals?.costUsdCents, totals?.approx.cost)} />
        <StatCard label={t('crafts.summary.expectedNet')} value={stacked(totals?.expectedNetUsdCents, totals?.approx.expectedNet)} />
        <StatCard label={t('crafts.summary.sellInputs')} value={stacked(totals?.sellInputsUsdCents, totals?.approx.sellInputs)} />
      </PositionStrip>
      {totals?.estimated && <p className={styles.small}>{t('crafts.summary.estimated')}</p>}
      {reasons.length > 0 && evaluation && (
        <div className={styles.small} role="status">
          <p className={styles.note}>
            {t('crafts.missing.title')}
            {totals?.coveredProbability !== null && totals?.coveredProbability !== undefined && totals.coveredProbability < 1
              ? ` ${t('crafts.missing.covered', { value: formatChance(totals.coveredProbability, locale) })}`
              : ''}
          </p>
          <ul className={styles.plainList}>
            {reasons.map((reason) => (
              <li key={reason}>{`${missingText(tLoose, reason)} (${missing.filter((m) => m.reason === reason).length})`}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
