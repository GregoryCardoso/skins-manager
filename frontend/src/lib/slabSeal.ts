// Lógica pura de "Selar no Sticker Slab" (15.3, D407): estado do menu, montagem do corpo do POST e ajudantes de exibição.
// Nenhuma regra de negócio: elegibilidade, datas e custo são do backend; aqui só se lê o que a API devolve e se valida o formato.
import { localInputToIso } from '@/lib/dateInput';
import { buildSteamPaymentPart, type SteamPaymentError } from '@/lib/steamPayment';
import type { ItemView, SealSlabBody } from '@/types/api';

// Nome fixo da unidade do slab vazio criada pelo backend (D402); a tela mostra o nome traduzido.
export const EMPTY_SLAB_NAME = 'Sticker Slab';
// Prefixo do nome do slab selado/separado ("Sticker Slab | X"): fora dele a unidade deixa de ser reconhecida pelo "Aplicar do estoque" (D405).
export const SLAB_NAME_PREFIX = 'Sticker Slab | ';
export const isEmptySlabName = (name: string | null | undefined): boolean => name === EMPTY_SLAB_NAME;

// Ação "Selar no Sticker Slab" do menu: `visible` quando a view traz `slabSeal`; com `reason` fica desabilitada e a tela explica.
export function slabSealMenuState(item: Pick<ItemView, 'status' | 'slabSeal'>): {
  visible: boolean;
  reason: 'SLAB_CATALOG_REQUIRED' | 'SLAB_NAME_NOT_SUPPORTED' | null;
} {
  const state = item.slabSeal;
  if (item.status !== 'EM_ESTOQUE' || !state) return { visible: false, reason: null };
  if (state.allowed) return { visible: true, reason: null };
  return { visible: true, reason: state.reason === 'CATALOG_REQUIRED' ? 'SLAB_CATALOG_REQUIRED' : 'SLAB_NAME_NOT_SUPPORTED' };
}

export interface SealSlabFormInput {
  priceText: string;
  fxText: string;
  // A cotação só se informa quando a loja Steam não é em USD.
  fxVisible: boolean;
  steamCurrency: string | undefined;
  sealedAtText: string;
  tradeUnlockText: string;
  note: string;
  locale: string;
}

export type SealSlabFormError = SteamPaymentError;

type SealField = 'paidPriceCents' | 'fxRateAtPurchase' | 'sealedAt' | 'tradeUnlockAt';
export type SealSlabBuild = { ok: true; body: SealSlabBody } | { ok: false; errors: Partial<Record<SealField, SealSlabFormError>> };

export function buildSealSlabBody(input: SealSlabFormInput): SealSlabBuild {
  const errors: Partial<Record<SealField, SealSlabFormError>> = {};
  const { locale, steamCurrency } = input;
  const payment = buildSteamPaymentPart({ priceText: input.priceText, fxText: input.fxText, fxVisible: input.fxVisible, steamCurrency, locale });
  Object.assign(errors, payment.errors);

  const sealedAt = localInputToIso(input.sealedAtText);
  if (sealedAt === null) errors.sealedAt = { key: 'errors.INVALID_DATE' };

  let tradeUnlockAt: string | null = null;
  if (input.tradeUnlockText.trim() !== '') {
    tradeUnlockAt = localInputToIso(input.tradeUnlockText);
    if (tradeUnlockAt === null) errors.tradeUnlockAt = { key: 'errors.INVALID_DATE' };
  }

  if (Object.keys(errors).length > 0 || payment.paidPriceCents === undefined || sealedAt === null) return { ok: false, errors };

  const body: SealSlabBody = { sealedAt, paidPriceCents: payment.paidPriceCents };
  if (payment.fxRateAtPurchase !== undefined) body.fxRateAtPurchase = payment.fxRateAtPurchase;
  if (tradeUnlockAt !== null) body.tradeUnlockAt = tradeUnlockAt;
  const note = input.note.trim();
  if (note !== '') body.note = note;
  return { ok: true, body };
}

