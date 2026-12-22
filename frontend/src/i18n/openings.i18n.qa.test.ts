import { describe, expect, test } from 'vitest';
import en from './en.json';
import { LANGUAGES } from './languages';

type Dict = Record<string, unknown>;
const flat = (value: unknown, prefix = ''): Record<string, string> =>
  Object.entries(value as Dict).reduce<Record<string, string>>((acc, [key, v]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof v === 'string') acc[path] = v;
    else Object.assign(acc, flat(v, path));
    return acc;
  }, {});
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('textos da aba Abertura de caixas (16.4) nos 13 idiomas', () => {
  const base = flat(en);
  const keys = Object.keys(base).filter((key) => key.startsWith('openings.') || ['nav.openings', 'tradeUps.rarity.extraordinary', 'openForm.contentsShortcut', 'openForm.outsideContents'].includes(key));

  test('há as chaves esperadas no inglês', () => {
    expect(keys.length).toBeGreaterThanOrEqual(84);
    expect(base['nav.openings']).toBe('Case openings');
  });

  test.each(LANGUAGES.filter((language) => language !== 'en') as string[])('%s: todas as chaves, mesmos {marcadores} e sem texto vazio', async (language) => {
    const dict = flat((await import(`./${language}.json`)).default);
    for (const key of keys) {
      expect(dict[key], `${language} ${key}`).toBeTruthy();
      expect(placeholders(dict[key]), `${language} ${key}`).toEqual(placeholders(base[key]));
    }
  });
});
