// Unidades que o backend cria só para registrar um pagamento na loja Steam (tokens da conversão em lembrança, D393; slab vazio da
// selagem, D402). Elas são reconhecidas pelo nome E pela operação que as consumiu: um item do usuário com o mesmo nome (um "OUTRO"
// cadastrado à mão chamado "Sticker Slab") nunca é confundido com elas.
import type { MessageKey } from '@/i18n/translate';
import { EMPTY_SLAB_NAME } from '@/lib/slabSeal';
import { SOUVENIR_TOKENS_NAME } from '@/lib/souvenir';

export type PaymentUnitKind = 'SOUVENIR_TOKENS' | 'EMPTY_SLAB';

// `consumedByKind`: tipo da operação que consumiu a unidade (`consumedIn.kind`, ou o tipo da operação no histórico).
export function paymentUnitKind(name: string | null | undefined, consumedByKind: string | null | undefined): PaymentUnitKind | null {
  if (consumedByKind === 'SOUVENIR_CONVERSION' && name === SOUVENIR_TOKENS_NAME) return 'SOUVENIR_TOKENS';
  if (consumedByKind === 'SEAL_SLAB' && name === EMPTY_SLAB_NAME) return 'EMPTY_SLAB';
  return null;
}

export const paymentUnitLabelKey = (kind: PaymentUnitKind): MessageKey => (kind === 'SOUVENIR_TOKENS' ? 'operations.souvenirTokens' : 'operations.emptySlab');
