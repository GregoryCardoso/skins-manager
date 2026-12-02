// Colunas da tabela de estatísticas de vendas (14.2, D383). Só apresentação: nenhum valor é calculado aqui (tudo vem pronto da API).
// Os ids das colunas ordenáveis são as chaves `sortBy` da API. Prioridade 1 = sempre visível; 2 e 3 somem em janela estreita
// (lucro total e tempo médio ficam até o fim; preço, custo e lucro médios somem primeiro).
import type { useT, useTPlural } from '@/i18n/I18nProvider';
import { StatsNameCell } from '@/components/inventory/ItemNameCell';
import styles from '@/components/inventory/inventory.module.css';
import HelpTip from '@/components/ui/HelpTip';
import Money from '@/components/ui/Money';
import type { Column } from '@/components/ui/DataTable';
import type { SalesStatsGroup } from '@/types/api';
import { itemDisplayName } from './itemName';
import { imageColumn } from './inventoryColumns';

type Translate = ReturnType<typeof useT>;
type TranslatePlural = ReturnType<typeof useTPlural>;

export interface SalesStatsColumnsDeps {
  t: Translate;
  tPlural: TranslatePlural;
  locale: string;
  approxCurrency: string;
  onOpen: (group: SalesStatsGroup) => void;
}

// Margem em % com uma casa, no idioma ("12,5%"); "—" sem custo.
export function formatMargin(value: number | null, locale: string, none: string): string {
  if (value === null) return none;
  return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value / 100);
}

export function salesStatsColumns(deps: SalesStatsColumnsDeps): Column<SalesStatsGroup>[] {
  const { t, tPlural, locale, approxCurrency, onOpen } = deps;

  // Valor em US$ com "≈" na moeda de conversão abaixo; grupo com cotação gravada marca "≈". A dica que explica o "≈" aparece uma
  // vez só, ao lado do nome do item (uma dica em cada valor alargava a tabela além da página).
  const money = (group: SalesStatsGroup, cents: number, approxCents: number | null, signed = false) => (
    <Money
      size="sm"
      align="end"
      signed={signed}
      cents={cents}
      currency="USD"
      estimated={group.soldWithFxCount > 0}
      estimatedBadge={false}
      approxCents={approxCents}
      approxCurrency={approxCurrency}
    />
  );
  const fxTip = (group: SalesStatsGroup) =>
    group.soldWithFxCount > 0 ? (
      <HelpTip topic={t('stats.fxTopic')}>{t('history.fxNote', { count: group.soldWithFxCount, total: group.soldCount })}</HelpTip>
    ) : undefined;

  return [
    imageColumn<SalesStatsGroup>(t('inventory.columns.image')),
    {
      id: 'item',
      header: t('sales.columns.item'),
      priority: 1,
      // Largura que mantém os nomes comuns numa linha só (mesma altura em todas as linhas) e ainda cabe em 1280 px; nomes muito
      // longos quebram linha em vez de alargar a tabela.
      minWidth: '11.75rem',
      cell: (group) => <StatsNameCell group={group} onOpen={() => onOpen(group)} openLabel={t('stats.openHistory', { name: itemDisplayName(group) })} extra={fxTip(group)} />,
    },
    {
      id: 'soldCount',
      header: t('stats.columns.soldCount'),
      priority: 1,
      align: 'end',
      sortable: true,
      firstOrder: 'desc',
      cell: (group) => <strong>{group.soldCount}</strong>,
    },
    {
      id: 'avgDaysToSell',
      header: t('stats.columns.avgDaysToSell'),
      headerAddon: <HelpTip topic={t('stats.columns.avgDaysToSell')}>{t('sales.turnover.header')}</HelpTip>,
      priority: 1,
      align: 'end',
      sortable: true,
      firstOrder: 'asc',
      minWidth: '6.5rem',
      cell: (group) => {
        if (group.avgDaysToSell === null) {
          return (
            <span className={styles.cellWithHelp}>
              <span className={styles.muted}>{t('common.none')}</span>
              <HelpTip topic={t('stats.columns.avgDaysToSell')}>{t('stats.noTurnover')}</HelpTip>
            </span>
          );
        }
        const days = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(group.avgDaysToSell);
        return (
          <div className={styles.stack}>
            <span>{tPlural('salesSummary.avgTurnaroundValue', group.avgDaysToSell, { days })}</span>
            {group.soldOffSaleCount > 0 && <span className={styles.muted}>{t('stats.offSale', { count: group.soldOffSaleCount })}</span>}
          </div>
        );
      },
    },
    {
      id: 'avgSalePrice',
      header: t('stats.columns.avgSalePrice'),
      priority: 3,
      align: 'end',
      sortable: true,
      firstOrder: 'desc',
      cell: (group) => money(group, group.avgSalePriceUsdCents, group.approx.avgSalePrice),
    },
    {
      id: 'avgPurchaseCost',
      header: t('stats.columns.avgPurchaseCost'),
      headerAddon: <HelpTip topic={t('stats.columns.avgPurchaseCost')}>{t('stats.help.avgPurchaseCost')}</HelpTip>,
      priority: 3,
      align: 'end',
      sortable: true,
      firstOrder: 'desc',
      cell: (group) => money(group, group.avgPurchaseCostUsdCents, group.approx.avgPurchaseCost),
    },
    {
      id: 'avgProfit',
      header: t('stats.columns.avgProfit'),
      // 3 (some antes do lucro total e da margem): com a janela estreita, a tabela cabe sem rolar para o lado.
      priority: 3,
      align: 'end',
      sortable: true,
      firstOrder: 'desc',
      cell: (group) => money(group, group.avgProfitUsdCents, group.approx.avgProfit, true),
    },
    {
      id: 'totalProfit',
      header: t('stats.columns.totalProfit'),
      headerAddon: <HelpTip topic={t('stats.columns.totalProfit')}>{t('stats.help.profit')}</HelpTip>,
      priority: 1,
      align: 'end',
      sortable: true,
      firstOrder: 'desc',
      cell: (group) => money(group, group.totalProfitUsdCents, group.approx.totalProfit, true),
    },
    {
      id: 'margin',
      header: t('stats.columns.margin'),
      headerAddon: <HelpTip topic={t('stats.columns.margin')}>{t('stats.help.margin')}</HelpTip>,
      priority: 2,
      align: 'end',
      sortable: true,
      firstOrder: 'desc',
      cell: (group) => {
        const text = formatMargin(group.marginPercent, locale, t('common.none'));
        return group.marginPercent === null ? <span className={styles.muted}>{text}</span> : <span>{text}</span>;
      },
    },
  ];
}
