// @vitest-environment jsdom
import '@/test/setupDom';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { makeItem } from '@/lib/testFixtures';
import { loadMessages, renderUi } from '@/test/renderUi';
import type { Language } from '@/i18n/languages';
import { API_ERROR_CODES } from '@/i18n/errorCodes';

const api = vi.hoisted(() => ({ getSlabSealOptions: vi.fn(), sealSlab: vi.fn() }));
vi.mock('@/services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/api')>()), ...api }));
vi.mock('@/components/PreferencesProvider', () => ({ usePreferences: () => ({ usdBrlRate: 5, fxRates: [{ currency: 'BRL', rate: 5 }] }) }));

import SealSlabModal from './SealSlabModal';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const LANGS: Language[] = ['en', 'pt-BR', 'es', 'ru', 'tr', 'fr', 'it', 'zh-CN', 'de', 'pl', 'uk', 'ja', 'ko'];
const flat = (obj: unknown, prefix = ''): Record<string, string> => {
  const out: Record<string, string> = {};
  if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) Object.assign(out, typeof v === 'string' ? { [`${prefix}${k}`]: v } : flat(v, `${prefix}${k}.`));
  return out;
};
const dictionaries = async () => {
  const entries = await Promise.all(LANGS.map(async (code) => [code, flat(await loadMessages(code))] as const));
  return Object.fromEntries(entries) as Record<Language, Record<string, string>>;
};
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

// Chaves da selagem, com os parâmetros que o código de fato passa (nenhum marcador pode sobrar fora desta lista).
const PARAMS: Record<string, string[]> = {
  'slabSealForm.title': ['name'], 'slabSealForm.earliestHint': ['date'], 'slabSealForm.summary': ['cost'], 'slabSealForm.success': ['name'],
  'operations.generatedFrom.SEAL_SLAB': ['container'], 'operations.consumedInSeal': ['date', 'target'], 'operations.slabPaid': ['value'], 'operations.slabPaymentReturned': ['value'],
};
const isSealKey = (k: string) =>
  k.startsWith('slabSealForm.') || k.startsWith('inventory.actions.sealSlab') || k === 'operations.kind.SEAL_SLAB' || k === 'operations.kind.UNSEAL_SLAB'
  || k === 'operations.generatedFrom.SEAL_SLAB' || /^operations\.(consumedInSeal|emptySlab|slabPaid|slabPaymentReturned|undoSeal\w*)$/.test(k)
  || k === 'errors.SLAB_SEAL_NOT_ALLOWED' || k.startsWith('errorReasons.SLAB_SEAL_NOT_ALLOWED_') || k.includes('TRADE_UNLOCK_BEFORE_SEALED');

beforeEach(() => {
  api.getSlabSealOptions.mockReset();
  api.sealSlab.mockReset();
});
afterEach(cleanup);

describe('textos de "Selar no Sticker Slab" nos 13 idiomas (15.3)', () => {
  test('nenhuma chave falta em nenhum idioma, nenhuma está vazia e os marcadores batem com o inglês', async () => {
    const all = await dictionaries();
    const keys = Object.keys(all.en).filter(isSealKey);
    expect(keys.length).toBe(34);
    const problems: string[] = [];
    for (const code of LANGS) {
      for (const key of keys) {
        const text = all[code][key];
        if (text === undefined) problems.push(`${code}: falta ${key}`);
        else if (text.trim() === '') problems.push(`${code}: vazio ${key}`);
        else if (placeholders(text) !== placeholders(all.en[key])) problems.push(`${code}: marcadores de ${key}: ${placeholders(text)} != ${placeholders(all.en[key])}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('só os marcadores que o código passa aparecem nos textos', async () => {
    const all = await dictionaries();
    const problems: string[] = [];
    for (const code of LANGS) {
      for (const key of Object.keys(all.en).filter(isSealKey)) {
        const left = all[code][key].match(/\{(\w+)\}/g) ?? [];
        for (const marker of left) if (!(PARAMS[key] ?? []).includes(marker.slice(1, -1))) problems.push(`${code} ${key}: ${marker}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('o código novo está na lista de erros conhecidos e os motivos devolvidos pela API têm texto em todos os idiomas', async () => {
    expect(API_ERROR_CODES).toContain('SLAB_SEAL_NOT_ALLOWED');
    const all = await dictionaries();
    const reasons = ['CATEGORY', 'CATALOG_REQUIRED', 'NAME_NOT_SUPPORTED', 'CONSUMED', 'NOT_IN_STOCK'];
    for (const code of LANGS) {
      for (const reason of reasons) expect(all[code][`errorReasons.SLAB_SEAL_NOT_ALLOWED_${reason}`], `${code} ${reason}`).toBeTruthy();
      expect(all[code]['errors.SLAB_SEAL_NOT_ALLOWED'], code).toBeTruthy();
    }
  });

  test('"Sticker Slab" não é traduzido em nenhum idioma (nome do jogo), exceto nos textos que não o citam', async () => {
    const all = await dictionaries();
    for (const code of LANGS) expect(all[code]['slabSealForm.submit'], code).toContain('Sticker Slab');
  });

  test.each(LANGS)('modal renderizado em %s: nenhum marcador {x} nem chave crua na tela', async (code) => {
    const messages = await loadMessages(code);
    api.getSlabSealOptions.mockResolvedValue({
      eligible: true, reason: null, steamStore: { id: 2, name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.2,
      sticker: { name: 'Sticker | A', localizedName: null, imageUrl: null, effectiveCostUsdCents: 500, costEstimated: false, tradeUnlockAt: null, saleState: 'FOR_SALE' },
      slab: { name: 'Sticker Slab | A', localizedName: null }, earliestDate: '2026-11-01T12:00:00.000Z',
    });
    renderUi(
      <SealSlabModal item={makeItem({ id: 7, name: 'Sticker | A', category: 'STICKER', slabSeal: { allowed: true } })} onClose={vi.fn()} onDone={vi.fn()} onGone={vi.fn()} />,
      { client: client(), language: code, messages },
    );
    await screen.findByText(/→ Sticker Slab \| A/);
    await waitFor(() => expect(document.body.textContent).toContain('→ Sticker Slab | A'));
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\{\w+\}/);
    expect(text).not.toMatch(/\b(slabSealForm|openForm|operations|itemForm)\.\w+/);
  });
});
