// Lógica pura da conversão em lembrança (Souvenir-O-Matic; 15.2, D398): montagem do corpo do POST e pequenos ajudantes de exibição.
// Nenhuma regra de negócio: elegibilidade, datas, limites e custo são do backend; aqui só se lê o que a API devolve e se valida o formato.
import { invalidMoneyKey, moneyErrorParams } from '@/lib/currencies';
import { localInputToIso } from '@/lib/dateInput';
import type { ComponentCatalogChoice } from '@/lib/itemComponents';
import { isAmbiguousDecimal, parseDecimalInput, parseMoneyToCents } from '@/lib/numberInput';
import type { ConvertSouvenirBody, ItemView } from '@/types/api';

// Nome fixo da unidade de tokens criada pelo backend (D393); a tela mostra o nome traduzido.
export const SOUVENIR_TOKENS_NAME = 'Souvenir-O-Matic Tokens';
export const isSouvenirTokensName = (name: string | null | undefined): boolean => name === SOUVENIR_TOKENS_NAME;

// Stickers dourados: a tela sugere quatro campos, na ordem do jogo (autógrafo, time 1, time 2 e mapa), e aceita até 5 no total.
export const MAX_SOUVENIR_STICKERS = 5;
export const SUGGESTED_STICKER_LABELS = ['autograph', 'team1', 'team2', 'map'] as const;
export type SouvenirStickerChoice = ComponentCatalogChoice | null;

export const initialSouvenirStickers = (): SouvenirStickerChoice[] => SUGGESTED_STICKER_LABELS.map(() => null);

// Chave do rótulo do campo de sticker: os quatro primeiros são sugestões nomeadas; os extras são "Sticker N".
export const stickerLabelKey = (index: number): { key: string; params: { n: number } } =>
  index < SUGGESTED_STICKER_LABELS.length
    ? { key: `souvenirForm.sticker.${SUGGESTED_STICKER_LABELS[index]}`, params: { n: index + 1 } }
    : { key: 'souvenirForm.sticker.extra', params: { n: index + 1 } };

// Ação "Converter em lembrança" do menu: `visible` quando a view traz `souvenirConversion`; `disabled` com o motivo quando a variante não foi informada.
export function souvenirMenuState(item: Pick<ItemView, 'status' | 'souvenirConversion'>): { visible: boolean; disabled: boolean; reason: 'VARIANT_NOT_INFORMED' | null } {
  const state = item.souvenirConversion;
  if (item.status !== 'EM_ESTOQUE' || !state) return { visible: false, disabled: false, reason: null };
  return state.allowed ? { visible: true, disabled: false, reason: null } : { visible: true, disabled: true, reason: state.reason };
}

export interface SouvenirFormInput {
  priceText: string;
  fxText: string;
  // A cotação só se informa quando a loja Steam não é em USD.
  fxVisible: boolean;
  steamCurrency: string | undefined;
  convertedAtText: string;
  tradeUnlockText: string;
  note: string;
  stickers: SouvenirStickerChoice[];
  locale: string;
}

export interface SouvenirFormError {
  key: string;
  params?: Record<string, string | number>;
}

export type SouvenirBuild =
  | { ok: true; body: ConvertSouvenirBody }
  | { ok: false; errors: Partial<Record<'paidPriceCents' | 'fxRateAtPurchase' | 'convertedAt' | 'tradeUnlockAt', SouvenirFormError>> };

export function buildConvertSouvenirBody(input: SouvenirFormInput): SouvenirBuild {
  const errors: Partial<Record<'paidPriceCents' | 'fxRateAtPurchase' | 'convertedAt' | 'tradeUnlockAt', SouvenirFormError>> = {};
  const { locale, steamCurrency } = input;
  const cents = parseMoneyToCents(input.priceText, locale, steamCurrency);
  if (cents === null) errors.paidPriceCents = { key: invalidMoneyKey(steamCurrency), params: moneyErrorParams(locale, steamCurrency) };

  const convertedAt = localInputToIso(input.convertedAtText);
  if (convertedAt === null) errors.convertedAt = { key: 'errors.INVALID_DATE' };

  let tradeUnlockAt: string | null = null;
  if (input.tradeUnlockText.trim() !== '') {
    tradeUnlockAt = localInputToIso(input.tradeUnlockText);
    if (tradeUnlockAt === null) errors.tradeUnlockAt = { key: 'errors.INVALID_DATE' };
  }

  let fx: number | null = null;
  if (input.fxVisible && input.fxText.trim() !== '') {
    fx = parseDecimalInput(input.fxText, locale);
    if (fx === null) {
      errors.fxRateAtPurchase = isAmbiguousDecimal(input.fxText, locale)
        ? { key: 'fx.ambiguousInput', params: moneyErrorParams(locale, undefined) }
        : { key: 'itemForm.invalidNumber' };
    }
  }
  if (Object.keys(errors).length > 0 || cents === null || convertedAt === null) return { ok: false, errors };

  const body: ConvertSouvenirBody = { convertedAt, paidPriceCents: cents };
  if (fx !== null) body.fxRateAtPurchase = fx;
  if (tradeUnlockAt !== null) body.tradeUnlockAt = tradeUnlockAt;
  const stickers = input.stickers.filter((s): s is ComponentCatalogChoice => s !== null).map((s) => ({ catalogId: s.id }));
  if (stickers.length > 0) body.stickers = stickers;
  const note = input.note.trim();
  if (note !== '') body.note = note;
  return { ok: true, body };
}
