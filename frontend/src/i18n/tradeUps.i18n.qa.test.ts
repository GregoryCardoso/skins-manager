// QA da 16.3: textos dos contratos de troca nos 13 idiomas (nenhuma chave faltando, nenhuma sobrando, mesmos marcadores, motivos do backend cobertos).
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import de from './de.json';
import en from './en.json';
import es from './es.json';
import fr from './fr.json';
import it from './it.json';
import ja from './ja.json';
import ko from './ko.json';
import pl from './pl.json';
import ptBR from './pt-BR.json';
import ru from './ru.json';
import tr from './tr.json';
import uk from './uk.json';
import zhCN from './zh-CN.json';

const LANGS: Record<string, unknown> = { en, 'pt-BR': ptBR, es, ru, tr, fr, it, 'zh-CN': zhCN, de, pl, uk, ja, ko };

function flatten(value: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof value === 'string') out[prefix] = value;
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}
const flat = Object.fromEntries(Object.entries(LANGS).map(([lang, json]) => [lang, flatten(json)]));
const base = flat.en;
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// Chaves da 16.3: tudo sob `tradeUps`, os motivos do contrato e da data, as do histórico/origem do item.
const isNew = (key: string) => key.startsWith('tradeUps.') || /TRADE_UP/.test(key) || /tradeUp/i.test(key) || key === 'errorReasons.OPERATION_DATE_INVALID_BEFORE_INPUT_ACQUIRED';
const newKeys = Object.keys(base).filter(isNew);

describe('i18n dos contratos de troca (16.3)', () => {
  test('há chaves novas e o inglês as tem todas preenchidas', () => {
    expect(newKeys.length).toBeGreaterThan(100);
    for (const key of newKeys) expect(base[key].trim(), key).not.toBe('');
  });

  test.each(Object.keys(LANGS).filter((l) => l !== 'en'))('%s: todas as chaves novas existem, não estão vazias e têm os mesmos marcadores', (lang) => {
    const missing = newKeys.filter((key) => !(key in flat[lang]));
    expect(missing, `faltam em ${lang}`).toEqual([]);
    for (const key of newKeys) {
      expect(flat[lang][key].trim(), `${lang}:${key} vazio`).not.toBe('');
      expect(placeholders(flat[lang][key]), `${lang}:${key} marcadores`).toEqual(placeholders(base[key]));
    }
  });

  test.each(Object.keys(LANGS).filter((l) => l !== 'en'))('%s: nenhuma chave nova sobrando (todas existem no inglês)', (lang) => {
    // (as formas de plural, como `common.dayCount.few`, variam por idioma: a comparação vale só para as chaves da 16.3)
    const extra = Object.keys(flat[lang]).filter(isNew).filter((key) => !(key in base));
    expect(extra, `sobram em ${lang}`).toEqual([]);
    expect(Object.keys(flat[lang]).filter(isNew).length).toBe(newKeys.length);
  });

  test('toda chave `tradeUps.*` do inglês é usada por algum arquivo do app (nenhuma sobrando no código)', () => {
    const root = resolve(__dirname, '..');
    const files = [
      ...readdirSync(join(root, 'components/tradeUps')).filter((f) => /\.(tsx?|ts)$/.test(f)).map((f) => join(root, 'components/tradeUps', f)),
      join(root, 'app/trade-ups/page.tsx'), join(root, 'lib/tradeUp.ts'), join(root, 'components/ItemOperationsList.tsx'), join(root, 'components/GeneratedFromNote.tsx'),
      join(root, 'components/AppNav.tsx'), join(root, 'lib/routes.ts'),
    ].filter((f) => { try { readFileSync(f); return true; } catch { return false; } });
    const source = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    const literal = new Set([...source.matchAll(/['"`](tradeUps\.[A-Za-z0-9_.]+)['"`]/g)].map((m) => m[1]));
    // chaves montadas em tempo de execução: raridade por slug, aviso por tipo, `tradeUps.nav`/título do menu (fora deste conjunto)
    const dynamicPrefixes = ['tradeUps.rarity.'];
    const unused = Object.keys(base)
      .filter((key) => key.startsWith('tradeUps.'))
      .filter((key) => !literal.has(key) && !dynamicPrefixes.some((p) => key.startsWith(p)));
    expect(unused, 'chaves tradeUps sem uso no código (confira o menu: pode ser usada por outro arquivo)').toEqual([]);
  });

  test('todo motivo `reason` do tradeUpRules do backend tem texto de erro e vice-versa', () => {
    const rules = readFileSync(resolve(__dirname, '../../../backend/src/services/operations/tradeUpRules.js'), 'utf8');
    const service = readFileSync(resolve(__dirname, '../../../backend/src/services/operations/tradeUpService.js'), 'utf8');
    const reasons = new Set([...(rules + service).matchAll(/reason: '([A-Z_]+)'/g)].map((m) => m[1]));
    // `reason: gold ? 'NO_KNIFE_CRATE' : 'NO_COLLECTION'` (ternário) não casa com a expressão acima
    for (const m of rules.matchAll(/reason: [^'\n]*\? '([A-Z_]+)' : '([A-Z_]+)'/g)) { reasons.add(m[1]); reasons.add(m[2]); }
    // motivos de datas e de resultado (CATEGORY) têm famílias de texto próprias
    for (const own of ['CATEGORY', 'FUTURE', 'BEFORE_INPUT_ACQUIRED']) reasons.delete(own);
    const textual = Object.keys(base).filter((k) => k.startsWith('errorReasons.TRADE_UP_NOT_ALLOWED_')).map((k) => k.replace('errorReasons.TRADE_UP_NOT_ALLOWED_', ''));
    for (const reason of reasons) {
      if (/^TRADE_UNLOCK_BEFORE_|^BEFORE_/.test(reason)) continue;
      expect(textual, `motivo ${reason} sem texto`).toContain(reason);
    }
    for (const reason of textual) expect([...reasons], `texto sobrando ${reason}`).toContain(reason);
  });

  test.each(Object.keys(LANGS))('%s: as 11 raridades (com a Extraordinária da 16.4 e as 3 de stickers e patches) têm nomes diferentes entre si', (lang) => {
    const names = Object.entries(flat[lang]).filter(([k]) => k.startsWith('tradeUps.rarity.')).map(([, v]) => v);
    expect(names).toHaveLength(11);
    expect(new Set(names).size, `nomes repetidos em ${lang}: ${names.join(' | ')}`).toBe(11);
  });

  test.each(Object.keys(LANGS))('%s: o texto da data é mostrado ({date}) em todo motivo que depende dela', (lang) => {
    expect(flat[lang]['errorReasons.TRADE_UP_NOT_ALLOWED_INPUT_TRADE_LOCKED']).toContain('{date}');
    expect(flat[lang]['errorReasons.OPERATION_DATE_INVALID_BEFORE_INPUT_ACQUIRED']).toContain('{date}');
  });

  test('o motivo BEFORE_SOURCE_ACQUIRED antigo não foi reaproveitado com texto de contrato (texto de "unidade aplicada" continua)', () => {
    expect(base['errorReasons.OPERATION_DATE_INVALID_BEFORE_SOURCE_ACQUIRED']).toMatch(/applied unit/);
    expect(base['errorReasons.OPERATION_DATE_INVALID_BEFORE_INPUT_ACQUIRED']).toMatch(/skins in the contract/);
  });
});
