import { describe, expect, test } from 'vitest';
import { paymentUnitKind, paymentUnitLabelKey } from './paymentUnits';

describe('paymentUnitKind', () => {
  test('tokens e slab vazio só pelo nome E pela operação que os consumiu', () => {
    expect(paymentUnitKind('Souvenir-O-Matic Tokens', 'SOUVENIR_CONVERSION')).toBe('SOUVENIR_TOKENS');
    expect(paymentUnitKind('Sticker Slab', 'SEAL_SLAB')).toBe('EMPTY_SLAB');
    expect(paymentUnitLabelKey('SOUVENIR_TOKENS')).toBe('operations.souvenirTokens');
    expect(paymentUnitLabelKey('EMPTY_SLAB')).toBe('operations.emptySlab');
  });
  test('um OUTRO cadastrado à mão com o mesmo nome (sem operação, ou de outra) não é confundido', () => {
    expect(paymentUnitKind('Sticker Slab', null)).toBeNull();
    expect(paymentUnitKind('Sticker Slab', 'APPLY_COMPONENT')).toBeNull();
    expect(paymentUnitKind('Souvenir-O-Matic Tokens', undefined)).toBeNull();
    expect(paymentUnitKind('Sticker Slab', 'SOUVENIR_CONVERSION')).toBeNull();
    expect(paymentUnitKind('Sticker Slab | X', 'SEAL_SLAB')).toBeNull();
  });
});
