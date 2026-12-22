'use client';

import { useT } from '@/i18n/I18nProvider';
import type { TradeUpHangingLost } from '@/types/api';
import Banner from '../ui/Banner';
import Button from '../ui/Button';
import styles from './tradeUps.module.css';
import { hangingKindKey } from './tradeUpText';

interface Props {
  hangingLost: TradeUpHangingLost[];
  // Atalho "Separar": abre o fluxo de separação que já existe, para guardar o chaveiro/slab antes do contrato.
  onDetach?: (itemId: number) => void;
  busyItemId?: number | null;
}

// Aviso do chaveiro/Sticker Slab pendurado (E16-Q6, D415): o jogo aceita a arma e perde o pendurado para sempre, sem avisar.
// No app o pendurado é consumido junto. Não bloqueia; sugere remover no jogo antes e oferece "Separar" em cada entrada.
export default function TradeUpHangingWarning({ hangingLost, onDetach, busyItemId = null }: Props) {
  const t = useT();
  if (hangingLost.length === 0) return null;
  return (
    <Banner tone="warning" title={t('tradeUps.warnings.HANGING_COMPONENT_LOST.title')} announce={false}>
      <p>{t('tradeUps.warnings.HANGING_COMPONENT_LOST.message')}</p>
      <ul className={styles.warnList}>
        {hangingLost.map((entry) => (
          <li key={entry.itemId} className={styles.warnItem}>
            <span>{t('tradeUps.warnings.HANGING_COMPONENT_LOST.entry', { weapon: entry.itemName, kind: t(hangingKindKey(entry.kind), { name: entry.name }) })}</span>
            {onDetach && (
              <Button size="sm" loading={busyItemId === entry.itemId} onClick={() => onDetach(entry.itemId)}>
                {t('tradeUps.warnings.HANGING_COMPONENT_LOST.detach')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Banner>
  );
}
