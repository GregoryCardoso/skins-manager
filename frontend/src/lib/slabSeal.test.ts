import { describe, expect, test } from 'vitest';
import { makeItem } from '@/lib/testFixtures';
import { rowActions } from '@/lib/itemRowActions';
import { EMPTY_SLAB_NAME, buildSealSlabBody, formFieldFor, isEmptySlabName, slabSealMenuState, type SealSlabFormInput } from '@/lib/slabSeal';

const base = (extra: Partial<SealSlabFormInput> = {}): SealSlabFormInput => ({
  priceText: '12.50', fxText: '', fxVisible: false, steamCurrency: 'USD', sealedAtText: '2026-12-20T10:00', tradeUnlockText: '', note: '', locale: 'en', ...extra,
});

describe('buildSealSlabBody (15.3)', () => {
  test('mínimo: data e valor em centavos; sem trade lock, cotação nem observação', () => {
    const built = buildSealSlabBody(base());
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.body.paidPriceCents).toBe(1250);
    expect(built.body.sealedAt).toMatch(/^2026-12-20T10:00:00[+-]\d\d:\d\d$/);
    expect(Object.keys(built.body).sort()).toEqual(['paidPriceCents', 'sealedAt']);
  });

  test('valor 0 é aceito (slab ganho)', () => {
    const built = buildSealSlabBody(base({ priceText: '0' }));
    expect(built.ok && built.body.paidPriceCents).toBe(0);
  });

  test('valor vazio ou inválido vira erro do campo, com a mensagem de moeda certa', () => {
    const empty = buildSealSlabBody(base({ priceText: '' }));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.errors.paidPriceCents?.key).toBe('itemForm.invalidMoney');
    const whole = buildSealSlabBody(base({ priceText: '12,5', steamCurrency: 'JPY' }));
    if (!whole.ok) expect(whole.errors.paidPriceCents?.key).toBe('itemForm.invalidMoneyWhole');
    else throw new Error('esperava erro');
  });

  test('moeda sem casas decimais: valor inteiro em unidades vira centavos x100', () => {
    const built = buildSealSlabBody(base({ priceText: '1500', steamCurrency: 'JPY' }));
    expect(built.ok && built.body.paidPriceCents).toBe(150000);
  });

  test('cotação: só vai quando a Steam não é USD e foi digitada; texto ruim é erro', () => {
    const typed = buildSealSlabBody(base({ steamCurrency: 'BRL', fxVisible: true, fxText: '5.25' }));
    expect(typed.ok && typed.body.fxRateAtPurchase).toBe(5.25);
    const blank = buildSealSlabBody(base({ steamCurrency: 'BRL', fxVisible: true, fxText: '' }));
    expect(blank.ok && 'fxRateAtPurchase' in blank.body).toBe(false);
    const hidden = buildSealSlabBody(base({ fxVisible: false, fxText: '9' }));
    expect(hidden.ok && 'fxRateAtPurchase' in hidden.body).toBe(false);
    const bad = buildSealSlabBody(base({ steamCurrency: 'BRL', fxVisible: true, fxText: 'abc' }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.fxRateAtPurchase?.key).toBe('itemForm.invalidNumber');
  });

  test('datas inválidas e trade lock opcional (sem padrão)', () => {
    const noDate = buildSealSlabBody(base({ sealedAtText: '' }));
    expect(noDate.ok).toBe(false);
    if (!noDate.ok) expect(noDate.errors.sealedAt?.key).toBe('errors.INVALID_DATE');
    const badLock = buildSealSlabBody(base({ tradeUnlockText: 'ontem' }));
    if (!badLock.ok) expect(badLock.errors.tradeUnlockAt?.key).toBe('errors.INVALID_DATE');
    else throw new Error('esperava erro');
    const lock = buildSealSlabBody(base({ tradeUnlockText: '2026-12-27T10:00' }));
    expect(lock.ok && lock.body.tradeUnlockAt).toMatch(/^2026-12-27T10:00:00/);
    const none = buildSealSlabBody(base());
    expect(none.ok && 'tradeUnlockAt' in none.body).toBe(false);
  });

  test('observação aparada; só espaços não vai', () => {
    const noted = buildSealSlabBody(base({ note: '  meu slab  ' }));
    expect(noted.ok && noted.body.note).toBe('meu slab');
    const blank = buildSealSlabBody(base({ note: '   ' }));
    expect(blank.ok && 'note' in blank.body).toBe(false);
  });
});

describe('ajudantes (15.3)', () => {
  test('nome da unidade do slab vazio', () => {
    expect(isEmptySlabName(EMPTY_SLAB_NAME)).toBe(true);
    expect(isEmptySlabName('Sticker Slab | Titan | Katowice 2014')).toBe(false);
    expect(isEmptySlabName(null)).toBe(false);
  });

  test('erro de preço do backend (campo da COMPRA) cai no campo do valor pago', () => {
    expect(formFieldFor('purchasePriceCents')).toBe('paidPriceCents');
    expect(formFieldFor('fxRateAtPurchase')).toBe('fxRateAtPurchase');
    expect(formFieldFor('sealedAt')).toBe('sealedAt');
    expect(formFieldFor(null)).toBeNull();
    expect(formFieldFor(undefined)).toBeNull();
  });

  test('menu: oculto sem `slabSeal`, habilitado com allowed, desabilitado com o motivo', () => {
    expect(slabSealMenuState(makeItem({}))).toEqual({ visible: false, reason: null });
    expect(slabSealMenuState(makeItem({ slabSeal: { allowed: true } }))).toEqual({ visible: true, reason: null });
    expect(slabSealMenuState(makeItem({ slabSeal: { allowed: false, reason: 'CATALOG_REQUIRED' } }))).toEqual({ visible: true, reason: 'SLAB_CATALOG_REQUIRED' });
    expect(slabSealMenuState(makeItem({ slabSeal: { allowed: false, reason: 'NAME_NOT_SUPPORTED' } }))).toEqual({ visible: true, reason: 'SLAB_NAME_NOT_SUPPORTED' });
    expect(slabSealMenuState(makeItem({ status: 'VENDIDO', slabSeal: { allowed: true } })).visible).toBe(false);
  });
});

describe('ação "Selar no Sticker Slab" no menu da unidade (15.3)', () => {
  const ids = (item: ReturnType<typeof makeItem>) => rowActions(item).menu.map((a) => a.id);

  test('aparece no sticker elegível, em trade lock e no holding também', () => {
    const eligible = makeItem({ category: 'STICKER', slabSeal: { allowed: true } });
    expect(ids(eligible)).toContain('sealSlab');
    expect(rowActions(eligible).menu.find((a) => a.id === 'sealSlab')?.disabled).toBeUndefined();
    const locked = makeItem({ category: 'STICKER', slabSeal: { allowed: true }, tradeLock: { isLocked: true, remainingMs: 1000, formatted: '1s', tradeUnlockAt: '2026-12-30T00:00:00.000Z' } });
    expect(rowActions(locked).menu.find((a) => a.id === 'sealSlab')?.disabled).toBeUndefined();
    expect(ids(makeItem({ category: 'STICKER', slabSeal: { allowed: true }, saleState: 'OFF_SALE' }))).toContain('sealSlab');
  });

  test('legado ou nome sem slab: visível e desabilitada com o motivo', () => {
    const legacy = rowActions(makeItem({ category: 'STICKER', slabSeal: { allowed: false, reason: 'CATALOG_REQUIRED' } })).menu.find((a) => a.id === 'sealSlab');
    expect(legacy).toMatchObject({ disabled: true, disabledReason: 'SLAB_CATALOG_REQUIRED' });
    const name = rowActions(makeItem({ category: 'STICKER', slabSeal: { allowed: false, reason: 'NAME_NOT_SUPPORTED' } })).menu.find((a) => a.id === 'sealSlab');
    expect(name).toMatchObject({ disabled: true, disabledReason: 'SLAB_NAME_NOT_SUPPORTED' });
  });

  test('não aparece em skin, patch, pingente, slab (a API manda nulo) nem em vendido', () => {
    expect(ids(makeItem({ category: 'SKIN' }))).not.toContain('sealSlab');
    expect(ids(makeItem({ category: 'PATCH', slabSeal: null }))).not.toContain('sealSlab');
    expect(ids(makeItem({ category: 'OUTRO', name: 'Sticker Slab | X', slabSeal: null }))).not.toContain('sealSlab');
    expect(ids(makeItem({ category: 'STICKER', status: 'VENDIDO', slabSeal: { allowed: true } }))).not.toContain('sealSlab');
  });
});
