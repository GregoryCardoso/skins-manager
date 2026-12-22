'use client';

import { useT } from '@/i18n/I18nProvider';
import type { ComponentCatalogChoice } from '@/lib/itemComponents';
import { catalogDisplayName } from '@/lib/itemName';
import ItemImage from '../ItemImage';
import Button from '../ui/Button';
import styles from './item.module.css';

interface Props {
  choice: ComponentCatalogChoice;
  kind: 'STICKER' | 'PINGENTE' | 'PATCH';
  onClear: () => void;
  disabled: boolean;
}

// Item escolhido no catálogo: imagem, nome e botão para trocar. Usado pelo painel de componentes e pela conversão em lembrança.
export default function ChosenCatalogItem({ choice, kind, onClear, disabled }: Props) {
  const t = useT();
  return (
    <div className={styles.chosen}>
      <ItemImage category={kind} url={choice.imageUrl} size={32} />
      <strong className={`${styles.chosenText} ${styles.chosenName}`}>{catalogDisplayName(choice)}</strong>
      <Button size="sm" disabled={disabled} onClick={onClear}>
        {t('itemForm.components.change')}
      </Button>
    </div>
  );
}
