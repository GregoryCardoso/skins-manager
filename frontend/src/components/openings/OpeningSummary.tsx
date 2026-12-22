'use client';

import { useT } from '@/i18n/I18nProvider';
import type { OpeningSummaryData } from '@/types/api';
import Money from '../ui/Money';
import Skeleton from '../ui/Skeleton';
import StatCard, { PositionStrip } from '../ui/StatCard';

interface Props {
  summary: OpeningSummaryData | null;
  loading: boolean;
}

// Resumo das aberturas ativas (D424): quantas, total gasto (caixas, chaves e preço pago nos terminais), itens obtidos e perdas (terminais não
// comprados). O valor de mercado dos obtidos que ainda estão em estoque é só informativo (preço já salvo; nunca busca preços aqui).
// Os valores são em US$ com o "≈" que o backend já calculou na moeda de conversão.
export default function OpeningSummary({ summary, loading }: Props) {
  const t = useT();
  if (loading && !summary) return <Skeleton height="4.5rem" />;
  if (!summary) return null;
  const showMarket = summary.obtainedInStockMarketValueUsdCents !== null || summary.marketValueMissingCount > 0;
  return (
    <PositionStrip label={t('openings.summary.label')}>
      <StatCard label={t('openings.summary.count')} value={<span>{summary.count}</span>} testId="opening-count" />
      <StatCard
        label={t('openings.summary.spent')}
        help={t('openings.summary.spentHelp')}
        value={<Money size="lg" cents={summary.spentUsdCents} estimated={summary.estimated} approxCents={summary.approx.spent} approxCurrency={summary.approxCurrency} />}
        testId="opening-spent"
      />
      <StatCard label={t('openings.summary.obtained')} value={<span>{summary.obtainedCount}</span>} testId="opening-obtained" />
      <StatCard
        label={t('openings.summary.losses')}
        help={t('openings.summary.lossesHelp')}
        tone={summary.lostCount > 0 ? 'loss' : 'neutral'}
        value={<Money size="lg" cents={summary.lossUsdCents} estimated={summary.estimated && summary.lostCount > 0} approxCents={summary.approx.loss} approxCurrency={summary.approxCurrency} />}
        note={t('openings.summary.lossesNote', { count: summary.lostCount })}
        testId="opening-losses"
      />
      {showMarket && (
        <StatCard
          label={t('openings.summary.market')}
          help={t('openings.summary.marketHelp')}
          value={
            summary.obtainedInStockMarketValueUsdCents !== null
              ? <Money size="lg" estimated estimatedBadge={false} cents={summary.obtainedInStockMarketValueUsdCents} approxCents={summary.approx.marketValue} approxCurrency={summary.approxCurrency} />
              : <span>{t('openings.summary.noMarketValue')}</span>
          }
          note={summary.marketValueMissingCount > 0 ? t('openings.summary.marketMissing', { count: summary.marketValueMissingCount }) : undefined}
          testId="opening-market"
        />
      )}
    </PositionStrip>
  );
}
