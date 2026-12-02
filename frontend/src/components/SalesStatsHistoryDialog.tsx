'use client';

import { useT } from '@/i18n/I18nProvider';
import { itemDisplayName } from '@/lib/itemName';
import type { SalesStatsGroup } from '@/types/api';
import ItemHistoryBox from './ItemHistoryBox';
import itemStyles from './item/item.module.css';
import Banner from './ui/Banner';
import Button from './ui/Button';
import Dialog from './ui/Dialog';

// Histórico agregado do item clicado na página Estatísticas (D385): sempre de todo o período e de todas as lojas, com a frase visível.
export default function SalesStatsHistoryDialog({ group, onClose }: { group: SalesStatsGroup; onClose: () => void }) {
  const t = useT();
  return (
    <Dialog
      title={t('history.title', { name: itemDisplayName(group) })}
      size="md"
      onClose={onClose}
      footer={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <div className={itemStyles.historyStack}>
        <Banner tone="info">{t('stats.historyScope')}</Banner>
        {group.history ? <ItemHistoryBox stats={group.history} /> : <p>{t('history.none')}</p>}
      </div>
    </Dialog>
  );
}
