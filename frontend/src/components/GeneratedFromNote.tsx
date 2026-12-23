'use client';

import { useLocale, useT, useTLoose } from '@/i18n/I18nProvider';
import { formatDate } from '@/lib/format';
import type { ItemView } from '@/types/api';
import styles from './inventory/inventory.module.css';

// "aberto de <caixa>" / "comprado no terminal <x>" sob o nome da unidade gerada por uma abertura (10.4, D363), "selado de <sticker>" no slab
// selado (15.3, D407), "retirado de <slab>" no sticker tirado dele (16.5) e, na arma convertida,
// "convertida em lembrança em <data>" (15.2, D398). O `originDetail` do usuário continua separado; estes textos vêm das operações e
// são traduzidos aqui.
export default function GeneratedFromNote({ item }: { item: ItemView }) {
  const t = useT();
  const tLoose = useTLoose();
  const locale = useLocale();
  const title = t('operations.title');

  let origin: string | null = null;
  const detached = item.detachedFrom;
  const from = item.generatedFrom;
  if (detached && detached.weaponName) {
    origin = tLoose(`operations.detachedFrom.${detached.mode ?? 'SPLIT'}`, { weapon: detached.weaponName, pattern: detached.pattern ?? '' });
  } else if (from && from.kind === 'TRADE_UP') {
    // Contrato de troca (16.3, D419): "do contrato de troca de <data>".
    origin = t('operations.generatedFrom.TRADE_UP', { date: formatDate(from.occurredAt, locale) });
  } else if (from && from.containerName) {
    const variant = from.kind === 'SEAL_SLAB' || from.kind === 'UNSEAL_SLAB' ? from.kind : from.container === 'CASE' && from.keyName ? 'CASE_KEY' : from.container ?? 'CASE';
    origin = tLoose(`operations.generatedFrom.${variant}`, { container: from.containerName, key: from.keyName ?? '' });
  }
  const converted = item.convertedToSouvenir ? t('operations.convertedToSouvenir', { date: formatDate(item.convertedToSouvenir.occurredAt, locale) }) : null;
  if (!origin && !converted) return null;
  return (
    <>
      {origin && <span className={styles.details} title={title}>{origin}</span>}
      {converted && <span className={styles.details} title={title}>{converted}</span>}
    </>
  );
}
