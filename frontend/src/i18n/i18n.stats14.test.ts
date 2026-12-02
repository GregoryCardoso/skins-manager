import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { LANGUAGE_REGISTRY } from './languages';

// 14.2: as chaves da página Estatísticas e do menu existem nos 13 idiomas, com os marcadores certos e nenhuma cópia do inglês.
type Json = { [key: string]: Json | string };
const read = (code: string): Json => JSON.parse(fs.readFileSync(path.join(__dirname, `${code}.json`), 'utf8')) as Json;
const get = (dict: Json, key: string): Json | string | undefined => key.split('.').reduce<Json | string | undefined>((node, part) => (typeof node === 'object' ? node[part] : undefined), dict);

const TEXT_KEYS = [
  'nav.stats', 'stats.title', 'stats.loadError', 'stats.emptyTitle', 'stats.empty', 'stats.caption', 'stats.openHistory', 'stats.historyScope',
  'stats.fxTopic', 'stats.noTurnover', 'stats.offSale',
  'stats.columns.soldCount', 'stats.columns.avgDaysToSell', 'stats.columns.avgSalePrice', 'stats.columns.avgPurchaseCost',
  'stats.columns.avgProfit', 'stats.columns.totalProfit', 'stats.columns.margin',
  'stats.help.avgPurchaseCost', 'stats.help.profit', 'stats.help.margin',
];
const MARKERS: Record<string, string[]> = {
  'stats.loadError': ['reason'], 'stats.openHistory': ['name'], 'stats.offSale': ['count'],
};
const markers = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const codes = LANGUAGE_REGISTRY.map((language) => language.code);

describe('textos da página Estatísticas nos 13 idiomas', () => {
  test('o registro tem os 13 idiomas', () => {
    expect(codes).toHaveLength(13);
  });

  describe.each(codes)('%s', (code) => {
    const dict = read(code);
    const en = read('en');

    test('todas as chaves de texto existem, não estão vazias e têm os marcadores do inglês', () => {
      for (const key of TEXT_KEYS) {
        const text = get(dict, key);
        expect([key, typeof text]).toEqual([key, 'string']);
        expect([key, (text as string).trim() === '']).toEqual([key, false]);
        expect([key, markers(text as string)]).toEqual([key, MARKERS[key] ?? []]);
      }
    });

    test.each(['stats.itemCount', 'stats.saleCount'])('o plural de %s tem as categorias que o idioma usa e o marcador {count}', (key) => {
      const node = get(dict, key) as Json;
      const rules = new Intl.PluralRules(code);
      const needed = new Set<string>(['other']);
      for (let n = 0; n <= 1200; n += 1) needed.add(rules.select(n));
      for (const category of ['other', ...needed]) {
        expect([category, typeof node[category]]).toEqual([category, 'string']);
        expect(markers(node[category] as string)).toEqual(['count']);
      }
    });

    if (code !== 'en') {
      test('os textos não são cópia do inglês', () => {
        for (const key of TEXT_KEYS) expect([key, get(dict, key) === get(en, key)]).toEqual([key, false]);
      });
    }
  });
});
