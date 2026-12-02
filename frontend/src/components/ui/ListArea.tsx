import type { ReactNode } from 'react';
import styles from './ListArea.module.css';

// Marca a página como "de lista" (data-fill-page: o <main> passa a ter a altura da janela, ver globals.css) e reparte a altura que
// sobra para a tabela. O que vem antes (cabeçalho, filtros, resumos, abas) fica fixo; só a lista rola.
export default function ListArea({ children, dim = false, busy = false }: { children: ReactNode; dim?: boolean; busy?: boolean }) {
  return (
    <div className={`${styles.area} ${dim ? styles.dim : ''}`} data-fill-page aria-busy={busy}>
      {children}
    </div>
  );
}
