'use strict';

// Regras puras da conversão em lembrança (Souvenir-O-Matic; D393, D394; 2.2.3, Revisão 38). Sem banco: recebem a unidade.
const isNil = (v) => v === null || v === undefined;

// Nome fixo da unidade que representa o pagamento em tokens (D393). O nome exibido vem da tradução pelo tipo da operação.
const SOUVENIR_TOKENS_NAME = 'Souvenir-O-Matic Tokens';

// A unidade pode ser convertida? Só olha categoria e variante (o estado da unidade é conferido pelo service).
// `reason`: CATEGORY | STATTRAK | ALREADY_SOUVENIR | VARIANT_NOT_INFORMED.
function conversionEligibility(item) {
  if (item.category !== 'SKIN') return { allowed: false, reason: 'CATEGORY' };
  if (item.variant === 'STATTRAK') return { allowed: false, reason: 'STATTRAK' };
  if (item.variant === 'SOUVENIR') return { allowed: false, reason: 'ALREADY_SOUVENIR' };
  if (isNil(item.variant)) return { allowed: false, reason: 'VARIANT_NOT_INFORMED' };
  return { allowed: true, reason: null };
}

// Campo `souvenirConversion` da visão do item (D397): nulo fora de SKIN em estoque, em StatTrak e em Souvenir; senão `{ allowed: true }`
// ou `{ allowed: false, reason: 'VARIANT_NOT_INFORMED' }`.
function souvenirConversionView(item) {
  if (item.status !== 'EM_ESTOQUE') return null;
  const verdict = conversionEligibility(item);
  if (verdict.allowed) return { allowed: true };
  return verdict.reason === 'VARIANT_NOT_INFORMED' ? { allowed: false, reason: 'VARIANT_NOT_INFORMED' } : null;
}

module.exports = { SOUVENIR_TOKENS_NAME, conversionEligibility, souvenirConversionView };
