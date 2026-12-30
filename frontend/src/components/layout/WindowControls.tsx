'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/i18n/I18nProvider';
import { getDesktopBridge, type WindowControlsBridge } from '@/lib/desktop';
import styles from './WindowControls.module.css';

function Glyph({ children }: { children: ReactNode }) {
  return (
    <span className={styles.face}>
      <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
        {children}
      </svg>
    </span>
  );
}

// Minimizar, maximizar/restaurar e fechar (D447): só no app desktop, cuja janela não tem barra de título.
export default function WindowControls() {
  const t = useT();
  // A ponte só é lida depois da hidratação: o HTML pré-gerado é o do navegador, sem os botões.
  const [controls, setControls] = useState<WindowControlsBridge | null>(null);
  const [maximized, setMaximized] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bridge = getDesktopBridge()?.windowControls;
    if (!bridge) return undefined;
    setControls(bridge);
    bridge.getState().then((state) => setMaximized(state.maximized)).catch(() => {});
    return bridge.onState((state) => setMaximized(state.maximized));
  }, []);

  // Os botões ficam acima dos modais: usar um deles não conta como "clique fora" (não fecha o modal nem perde o que foi digitado) e
  // não tira o foco do campo. O Radix escuta o pointerdown no document, então o evento para aqui.
  useEffect(() => {
    const node = root.current;
    if (!node) return undefined;
    const stop = (event: Event) => event.stopPropagation();
    const keepFocus = (event: Event) => event.preventDefault();
    node.addEventListener('pointerdown', stop);
    node.addEventListener('mousedown', keepFocus);
    return () => {
      node.removeEventListener('pointerdown', stop);
      node.removeEventListener('mousedown', keepFocus);
    };
  }, [controls]);

  if (!controls) return null;
  const maximizeLabel = maximized ? t('windowControls.restore') : t('windowControls.maximize');
  const run = (action: () => Promise<boolean>) => () => {
    action().catch(() => {});
  };
  return (
    <div ref={root} className={styles.root}>
      <button type="button" className={styles.button} title={t('windowControls.minimize')} aria-label={t('windowControls.minimize')} onClick={run(controls.minimize)}>
        <Glyph>
          <path d="M1 5h8" />
        </Glyph>
      </button>
      <button type="button" className={styles.button} title={maximizeLabel} aria-label={maximizeLabel} onClick={run(controls.toggleMaximize)}>
        <Glyph>
          {maximized ? (
            <>
              <rect x="1" y="3" width="6" height="6" rx="1.5" />
              <path d="M3.5 1h3A2.5 2.5 0 0 1 9 3.5v3" />
            </>
          ) : (
            <rect x="1.25" y="1.25" width="7.5" height="7.5" rx="1.75" />
          )}
        </Glyph>
      </button>
      <button type="button" className={`${styles.button} ${styles.close}`} title={t('common.close')} aria-label={t('common.close')} onClick={run(controls.close)}>
        <Glyph>
          <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
        </Glyph>
      </button>
    </div>
  );
}
