'use client';

import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatFloat } from '@/lib/format';
import { localizedOrName } from '@/lib/itemName';
import type { TradeUpCandidate } from '@/types/api';
import ItemImage from '../ItemImage';
import Badge from '../ui/Badge';
import IconButton from '../ui/IconButton';
import styles from './tradeUps.module.css';

interface Props {
  // Entradas escolhidas, na ordem da escolha.
  units: TradeUpCandidate[];
  // Vagas do contrato (10, ou 5 nos Secretos).
  capacity: number;
  onRemove: (id: number) => void;
  // A simulação já tem erro que bloqueia o contrato: as vagas cheias não mostram o selo "Completo" (16.4, ajuste da 16.3).
  blocked?: boolean;
}

// As vagas do contrato (D419): "6 de 10", com as entradas escolhidas e as vagas livres. Incompleto = prévia parcial.
export default function TradeUpSlots({ units, capacity, onRemove, blocked = false }: Props) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const free = Math.max(0, capacity - units.length);
  const partial = units.length !== 0 && units.length < capacity;
  const complete = units.length === capacity && !blocked;
  return (
    <div className={styles.stack}>
      <div className={styles.counter}>
        <strong aria-live="polite">{t('tradeUps.slots.counter', { count: units.length, total: capacity })}</strong>
        {partial && <Badge tone="pending">{t('tradeUps.slots.partial')}</Badge>}
        {complete && <Badge tone="profit" icon="check">{t('tradeUps.slots.complete')}</Badge>}
      </div>
      <ul className={styles.slots} aria-label={t('tradeUps.slots.label')}>
        {units.map((unit) => {
          const name = localizedOrName(unit.name, unit.localizedName);
          return (
            <li key={unit.id} className={styles.slot}>
              <ItemImage category="SKIN" url={unit.imageUrl} size={32} />
              <span className={styles.slotText}>
                <span className={styles.slotName} title={name}>{name}</span>
                <span className={styles.meta}>
                  {[unit.exterior ? tLoose(`enums.exteriorShort.${unit.exterior}`) : null, unit.floatValue !== null ? formatFloat(unit.floatValue, locale) : null].filter(Boolean).join(' · ')}
                </span>
              </span>
              <IconButton icon="close" size="sm" label={t('tradeUps.slots.removeNamed', { name })} onClick={() => onRemove(unit.id)} />
            </li>
          );
        })}
        {Array.from({ length: free }, (_, index) => (
          <li key={`free-${index}`} className={`${styles.slot} ${styles.slotEmpty}`}>{t('tradeUps.slots.empty')}</li>
        ))}
      </ul>
    </div>
  );
}
