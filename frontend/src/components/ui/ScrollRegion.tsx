import type { ReactNode } from 'react';
import styles from './ScrollRegion.module.css';

// Região rolável rotulada e focável (rola pelo teclado). Use `label` já traduzido.
export default function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.region} role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
