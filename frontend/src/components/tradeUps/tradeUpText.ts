import { formatDate } from '@/lib/format';
import { raritySlug, reasonKey } from '@/lib/tradeUp';
import type { ComponentKind } from '@/types/api';

type Loose = (key: string, params?: Record<string, string | number>) => string;

// Texto do motivo de uma entrada inelegível ou de um erro da simulação (`errorReasons.TRADE_UP_NOT_ALLOWED_<motivo>`), com a data de liberação.
export function reasonText(tLoose: Loose, locale: string, reason: string, tradeUnlockAt?: string | null): string {
  const key = reasonKey(reason);
  const text = tLoose(key, { date: tradeUnlockAt ? formatDate(tradeUnlockAt, locale) : '' });
  return text === key ? reason : text;
}

// Nome da raridade no termo do jogo (`tradeUps.rarity.<slug>`); o nome em inglês do catálogo se for desconhecida.
export function rarityText(tLoose: Loose, rarity: string | null | undefined): string {
  const slug = raritySlug(rarity);
  return slug ? tLoose(`tradeUps.rarity.${slug}`) : rarity ?? '';
}

export const hangingKindKey = (kind: ComponentKind): 'tradeUps.hanging.slab' | 'tradeUps.hanging.charm' =>
  kind === 'STICKER_SLAB' ? 'tradeUps.hanging.slab' : 'tradeUps.hanging.charm';
