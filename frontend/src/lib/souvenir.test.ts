import { describe, expect, test } from 'vitest';
import { makeItem } from '@/lib/testFixtures';
import { rowActions } from '@/lib/itemRowActions';
import {
  MAX_SOUVENIR_STICKERS, SOUVENIR_TOKENS_NAME, buildConvertSouvenirBody, initialSouvenirStickers, isSouvenirTokensName, souvenirMenuState, stickerLabelKey,
  type SouvenirFormInput,
} from '@/lib/souvenir';

const base = (extra: Partial<SouvenirFormInput> = {}): SouvenirFormInput => ({
  priceText: '12.50', fxText: '', fxVisible: false, steamCurrency: 'USD', convertedAtText: '2026-12-20T10:00', tradeUnlockText: '', note: '',
  stickers: initialSouvenirStickers(), locale: 'en', ...extra,
});
const choice = (id: string) => ({ id, name: id, localizedName: null, imageUrl: null });

describe('buildConvertSouvenirBody (15.2)', () => {
  test('mínimo: data e valor em centavos; sem stickers, trade lock, cotação nem observação', () => {
    const built = buildConvertSouvenirBody(base());
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.body.paidPriceCents).toBe(1250);
    expect(built.body.convertedAt).toMatch(/^2026-12-20T10:00:00[+-]\d\d:\d\d$/);
    expect(Object.keys(built.body).sort()).toEqual(['convertedAt', 'paidPriceCents']);
  });

  test('valor 0 é aceito (tokens ganhos)', () => {
    const built = buildConvertSouvenirBody(base({ priceText: '0' }));
    expect(built.ok && built.body.paidPriceCents).toBe(0);
  });

  test('valor vazio ou inválido vira erro do campo, com a mensagem de moeda certa', () => {
    const empty = buildConvertSouvenirBody(base({ priceText: '' }));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.errors.paidPriceCents?.key).toBe('itemForm.invalidMoney');
    const whole = buildConvertSouvenirBody(base({ priceText: '12,5', steamCurrency: 'JPY' }));
    if (!whole.ok) expect(whole.errors.paidPriceCents?.key).toBe('itemForm.invalidMoneyWhole');
    else throw new Error('esperava erro');
  });

  test('moeda sem casas decimais: valor inteiro em unidades vira centavos x100', () => {
    const built = buildConvertSouvenirBody(base({ priceText: '1500', steamCurrency: 'JPY' }));
    expect(built.ok && built.body.paidPriceCents).toBe(150000);
  });

  test('cotação: só vai quando a Steam não é USD e foi digitada; texto ruim é erro', () => {
    const typed = buildConvertSouvenirBody(base({ steamCurrency: 'BRL', fxVisible: true, fxText: '5.25' }));
    expect(typed.ok && typed.body.fxRateAtPurchase).toBe(5.25);
    const blank = buildConvertSouvenirBody(base({ steamCurrency: 'BRL', fxVisible: true, fxText: '' }));
    expect(blank.ok && 'fxRateAtPurchase' in blank.body).toBe(false);
    const hidden = buildConvertSouvenirBody(base({ fxVisible: false, fxText: '9' }));
    expect(hidden.ok && 'fxRateAtPurchase' in hidden.body).toBe(false);
    const bad = buildConvertSouvenirBody(base({ steamCurrency: 'BRL', fxVisible: true, fxText: 'abc' }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.fxRateAtPurchase?.key).toBe('itemForm.invalidNumber');
  });

  test('datas inválidas e trade lock opcional', () => {
    const noDate = buildConvertSouvenirBody(base({ convertedAtText: '' }));
    expect(noDate.ok).toBe(false);
    if (!noDate.ok) expect(noDate.errors.convertedAt?.key).toBe('errors.INVALID_DATE');
    const badLock = buildConvertSouvenirBody(base({ tradeUnlockText: 'ontem' }));
    if (!badLock.ok) expect(badLock.errors.tradeUnlockAt?.key).toBe('errors.INVALID_DATE');
    else throw new Error('esperava erro');
    const lock = buildConvertSouvenirBody(base({ tradeUnlockText: '2026-12-27T10:00' }));
    expect(lock.ok && lock.body.tradeUnlockAt).toMatch(/^2026-12-27T10:00:00/);
  });

  test('stickers: só os escolhidos, na ordem, por catalogId; observação aparada', () => {
    const built = buildConvertSouvenirBody(base({ stickers: [choice('s-team'), null, choice('s-map'), choice('s-extra')], note: '  major  ' }));
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.body.stickers).toEqual([{ catalogId: 's-team' }, { catalogId: 's-map' }, { catalogId: 's-extra' }]);
    expect(built.body.note).toBe('major');
  });
});

describe('ajudantes de exibição (15.2)', () => {
  test('quatro campos sugeridos (autógrafo, time 1, time 2 e mapa), no máximo 5', () => {
    expect(initialSouvenirStickers()).toEqual([null, null, null, null]);
    expect(MAX_SOUVENIR_STICKERS).toBe(5);
    expect([0, 1, 2, 3, 4].map((i) => stickerLabelKey(i).key)).toEqual([
      'souvenirForm.sticker.autograph', 'souvenirForm.sticker.team1', 'souvenirForm.sticker.team2', 'souvenirForm.sticker.map', 'souvenirForm.sticker.extra',
    ]);
    expect(stickerLabelKey(4).params.n).toBe(5);
  });

  test('nome da unidade de tokens', () => {
    expect(isSouvenirTokensName(SOUVENIR_TOKENS_NAME)).toBe(true);
    expect(isSouvenirTokensName('AK-47')).toBe(false);
    expect(isSouvenirTokensName(null)).toBe(false);
  });

  test('menu: oculto sem `souvenirConversion`, habilitado com allowed, desabilitado sem variante', () => {
    expect(souvenirMenuState(makeItem({}))).toEqual({ visible: false, disabled: false, reason: null });
    expect(souvenirMenuState(makeItem({ souvenirConversion: { allowed: true } }))).toEqual({ visible: true, disabled: false, reason: null });
    expect(souvenirMenuState(makeItem({ souvenirConversion: { allowed: false, reason: 'VARIANT_NOT_INFORMED' } }))).toEqual({ visible: true, disabled: true, reason: 'VARIANT_NOT_INFORMED' });
    expect(souvenirMenuState(makeItem({ status: 'VENDIDO', souvenirConversion: { allowed: true } })).visible).toBe(false);
  });
});

describe('ação "Converter em lembrança" no menu da unidade (15.2)', () => {
  const ids = (item: ReturnType<typeof makeItem>) => rowActions(item).menu.map((a) => a.id);

  test('aparece na arma elegível, em trade lock e no holding também', () => {
    const eligible = makeItem({ souvenirConversion: { allowed: true } });
    expect(ids(eligible)).toContain('convertSouvenir');
    expect(rowActions(eligible).menu.find((a) => a.id === 'convertSouvenir')?.disabled).toBeUndefined();
    const locked = makeItem({ souvenirConversion: { allowed: true }, tradeLock: { isLocked: true, remainingMs: 1000, formatted: '1s', tradeUnlockAt: '2026-12-30T00:00:00.000Z' } });
    expect(rowActions(locked).menu.find((a) => a.id === 'convertSouvenir')?.disabled).toBeUndefined();
    const holding = makeItem({ souvenirConversion: { allowed: true }, saleState: 'OFF_SALE' });
    expect(ids(holding)).toContain('convertSouvenir');
  });

  test('variante não informada: visível e desabilitada com o motivo', () => {
    const action = rowActions(makeItem({ souvenirConversion: { allowed: false, reason: 'VARIANT_NOT_INFORMED' } })).menu.find((a) => a.id === 'convertSouvenir');
    expect(action).toMatchObject({ disabled: true, disabledReason: 'VARIANT_NOT_INFORMED' });
  });

  test('não aparece em StatTrak, faca, Souvenir (a API manda nulo) nem em vendida', () => {
    expect(ids(makeItem({ souvenirConversion: null, variant: 'STATTRAK' }))).not.toContain('convertSouvenir');
    expect(ids(makeItem({ souvenirConversion: null, variant: 'SOUVENIR' }))).not.toContain('convertSouvenir');
    expect(ids(makeItem({ category: 'FACA' }))).not.toContain('convertSouvenir');
    expect(ids(makeItem({ status: 'VENDIDO', souvenirConversion: { allowed: true } }))).not.toContain('convertSouvenir');
  });
});
