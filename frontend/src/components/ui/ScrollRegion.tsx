'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import styles from './ScrollRegion.module.css';

// Região que rola por dentro. Só vira região rotulada e focável (rola pelo teclado) quando de fato rola (`scrollHeight > clientHeight`):
// remede quando o tamanho ou o conteúdo mudam. Use `label` já traduzido.
export default function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setScrolls(element.scrollHeight > element.clientHeight + 1);
    measure();
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resize?.observe(element);
    for (const child of Array.from(element.children)) resize?.observe(child);
    const mutation = typeof MutationObserver === 'undefined' ? null : new MutationObserver(measure);
    mutation?.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      resize?.disconnect();
      mutation?.disconnect();
    };
  });
  return (
    <div ref={ref} className={styles.region} role={scrolls ? 'region' : undefined} aria-label={scrolls ? label : undefined} tabIndex={scrolls ? 0 : undefined}>
      {children}
    </div>
  );
}
