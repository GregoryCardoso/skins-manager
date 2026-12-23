import { describe, expect, test } from 'vitest';
import { localInputToIso } from '@/lib/dateInput';
import { rowActions } from '@/lib/itemRowActions';
import { buildUnsealSlabBody, slabUnsealMenuState, unsealTradeLockText } from '@/lib/slabUnseal';
import { makeItem } from '@/lib/testFixtures';

const input = { unsealedAtText: '2026-12-20T10:00', tradeUnlockText: '2026-12-27T10:00', note: '' };

describe('slabUnsealMenuState e rowActions (16.5)', () => {
  const slab = makeItem({ category: 'OUTRO', name: 'Sticker Slab | A', slabUnseal: { allowed: true } });

  test('visível só em slab em estoque com o campo; sem o sticker no catálogo fica desabilitada com o motivo', () => {
    expect(slabUnsealMenuState(slab)).toEqual({ visible: true, reason: null });
    expect(slabUnsealMenuState({ ...slab, slabUnseal: { allowed: false, reason: 'STICKER_NOT_FOUND' } })).toEqual({ visible: true, reason: 'SLAB_STICKER_NOT_FOUND' });
    expect(slabUnsealMenuState({ ...slab, slabUnseal: null })).toEqual({ visible: false, reason: null });
    expect(slabUnsealMenuState({ ...slab, slabUnseal: undefined })).toEqual({ visible: false, reason: null });
    expect(slabUnsealMenuState({ ...slab, status: 'VENDIDO' })).toEqual({ visible: false, reason: null });
    expect(slabUnsealMenuState({ ...slab, status: 'CONSUMIDO' })).toEqual({ visible: false, reason: null });
  });

  test('a ação aparece no menu "Mais ações", depois de "Selar", e desabilitada quando o motivo pede', () => {
    const ids = (item: typeof slab) => rowActions(item).menu.map((a) => a.id);
    expect(ids(slab)).toContain('unsealSlab');
    expect(ids(makeItem({ category: 'STICKER', slabSeal: { allowed: true } }))).not.toContain('unsealSlab');
    const both = ids(makeItem({ slabSeal: { allowed: true }, slabUnseal: { allowed: true } }));
    expect(both.indexOf('unsealSlab')).toBe(both.indexOf('sealSlab') + 1);
    const disabled = rowActions({ ...slab, slabUnseal: { allowed: false, reason: 'STICKER_NOT_FOUND' } }).menu.find((a) => a.id === 'unsealSlab');
    expect(disabled).toMatchObject({ disabled: true, disabledReason: 'SLAB_STICKER_NOT_FOUND' });
  });
});

describe('unsealTradeLockText', () => {
  test('não editado: data + 7 dias, na mesma hora, virando o mês e o ano', () => {
    expect(unsealTradeLockText(null, '2026-12-20T10:30', 7)).toBe('2026-12-27T10:30');
    expect(unsealTradeLockText(null, '2026-12-28T23:59', 7)).toBe('2027-01-04T23:59');
  });

  test('editado (mesmo vazio) vale o que foi digitado; data inválida deixa vazio', () => {
    expect(unsealTradeLockText('2026-12-22T00:00', '2026-12-20T10:30', 7)).toBe('2026-12-22T00:00');
    expect(unsealTradeLockText('', '2026-12-20T10:30', 7)).toBe('');
    expect(unsealTradeLockText(null, '', 7)).toBe('');
    expect(unsealTradeLockText(null, '2026-02-30T10:00', 7)).toBe('');
  });
});

describe('buildUnsealSlabBody', () => {
  test('envia as duas datas com o offset local; observação aparada, vazia omitida', () => {
    const built = buildUnsealSlabBody({ ...input, note: '   ' });
    expect(built).toEqual({ ok: true, body: { unsealedAt: localInputToIso(input.unsealedAtText), tradeUnlockAt: localInputToIso(input.tradeUnlockText) } });
    const noted = buildUnsealSlabBody({ ...input, note: '  oi ' });
    expect(noted.ok && noted.body.note).toBe('oi');
  });

  test('data ou trade lock vazios/inválidos: erro por campo (o trade lock nunca é omitido em silêncio)', () => {
    expect(buildUnsealSlabBody({ ...input, tradeUnlockText: '' })).toEqual({ ok: false, errors: { tradeUnlockAt: { key: 'errors.INVALID_DATE' } } });
    expect(buildUnsealSlabBody({ ...input, unsealedAtText: 'x' })).toEqual({ ok: false, errors: { unsealedAt: { key: 'errors.INVALID_DATE' } } });
    expect(buildUnsealSlabBody({ unsealedAtText: '', tradeUnlockText: '', note: '' })).toEqual({
      ok: false, errors: { unsealedAt: { key: 'errors.INVALID_DATE' }, tradeUnlockAt: { key: 'errors.INVALID_DATE' } },
    });
  });
});
