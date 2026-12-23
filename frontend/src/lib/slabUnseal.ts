// Lógica pura de "Retirar do slab" (16.5, D431): estado do menu, o trade lock pré-preenchido e a montagem do corpo do POST.
// Nenhuma regra de negócio: elegibilidade, datas e custo são do backend; aqui só se lê o que a API devolve e se valida o formato.
import { addDaysToLocalInput, localInputToDate, localInputToIso } from '@/lib/dateInput';
import type { ItemView, UnsealSlabBody } from '@/types/api';

// Ação "Retirar do slab" do menu: `visible` quando a view traz `slabUnseal`; com `reason` fica desabilitada e a tela explica.
export function slabUnsealMenuState(item: Pick<ItemView, 'status' | 'slabUnseal'>): { visible: boolean; reason: 'SLAB_STICKER_NOT_FOUND' | null } {
  const state = item.slabUnseal;
  if (item.status !== 'EM_ESTOQUE' || !state) return { visible: false, reason: null };
  return { visible: true, reason: state.allowed ? null : 'SLAB_STICKER_NOT_FOUND' };
}

// Valor do campo "fim do trade lock": o que o usuário digitou (mesmo vazio) ou, enquanto não editar, a data da retirada + `days`.
// Data da retirada inválida: campo vazio (não se inventa uma data a partir de "agora").
export function unsealTradeLockText(typed: string | null, unsealedAtText: string, days: number): string {
  if (typed !== null) return typed;
  return localInputToDate(unsealedAtText) ? addDaysToLocalInput(unsealedAtText, days) : '';
}

export interface UnsealSlabFormInput {
  unsealedAtText: string;
  tradeUnlockText: string;
  note: string;
}

type UnsealField = 'unsealedAt' | 'tradeUnlockAt';
export type UnsealSlabBuild = { ok: true; body: UnsealSlabBody } | { ok: false; errors: Partial<Record<UnsealField, { key: string }>> };

// O trade lock não é aceito vazio: omitido, o backend aplicaria o padrão de 7 dias sem o usuário ver.
export function buildUnsealSlabBody(input: UnsealSlabFormInput): UnsealSlabBuild {
  const unsealedAt = localInputToIso(input.unsealedAtText);
  const tradeUnlockAt = localInputToIso(input.tradeUnlockText);
  if (unsealedAt === null || tradeUnlockAt === null) {
    const errors: Partial<Record<UnsealField, { key: string }>> = {};
    if (unsealedAt === null) errors.unsealedAt = { key: 'errors.INVALID_DATE' };
    if (tradeUnlockAt === null) errors.tradeUnlockAt = { key: 'errors.INVALID_DATE' };
    return { ok: false, errors };
  }
  const body: UnsealSlabBody = { unsealedAt, tradeUnlockAt };
  const note = input.note.trim();
  if (note !== '') body.note = note;
  return { ok: true, body };
}
