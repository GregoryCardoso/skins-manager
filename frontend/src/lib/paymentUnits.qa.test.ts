import { describe, expect, test } from 'vitest';
import { paymentUnitKind } from './paymentUnits';

describe('paymentUnitKind: bordas', () => {
  test('OUTRO manual chamado "Souvenir-O-Matic Tokens" sem operação consumidora ou com outra operação não é unidade de pagamento', () => {
    expect(paymentUnitKind('Souvenir-O-Matic Tokens', null)).toBeNull();
    expect(paymentUnitKind('Souvenir-O-Matic Tokens', 'SEAL_SLAB')).toBeNull();
    expect(paymentUnitKind('Souvenir-O-Matic Tokens', 'OPEN_CONTAINER')).toBeNull();
    expect(paymentUnitKind('Souvenir-O-Matic Tokens', '')).toBeNull();
  });
  test('o nome é exato: caixa, espaços e nome vazio/nulo não casam', () => {
    expect(paymentUnitKind('souvenir-o-matic tokens', 'SOUVENIR_CONVERSION')).toBeNull();
    expect(paymentUnitKind(' Souvenir-O-Matic Tokens', 'SOUVENIR_CONVERSION')).toBeNull();
    expect(paymentUnitKind('', 'SOUVENIR_CONVERSION')).toBeNull();
    expect(paymentUnitKind(null, 'SEAL_SLAB')).toBeNull();
    expect(paymentUnitKind(undefined, 'SEAL_SLAB')).toBeNull();
    expect(paymentUnitKind('Sticker Slab', 'SEAL_SLAB')).toBe('EMPTY_SLAB');
  });
});
