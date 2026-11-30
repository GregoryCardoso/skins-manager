import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// v2.0.1 (B5): ao clicar num campo, o anel de foco dos botões (--focus-ring: vão em --bg + 2px verde) somado à borda verde ficava
// estranho sobre cards e modais. Os campos usam agora um halo próprio e suave (--field-focus-ring), com transição.
const src = path.join(__dirname, '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');

describe('foco dos campos', () => {
  // No build, o globals.css carrega depois do CSS dos componentes; com o mesmo peso, o contorno global ganhava do `outline: none`
  // dos campos. Com :where() o peso é zero e o componente sempre decide.
  test('o contorno global de :focus-visible tem peso zero (:where)', () => {
    const css = read('app/globals.css');
    const outside = css.replace(/@media \(forced-colors: active\) \{[\s\S]*?\n\}/, '');
    expect(outside).toMatch(/:where\(:focus-visible\)\s*\{[^}]*outline:\s*2px solid var\(--focus\)/);
    expect(outside).not.toMatch(/(^|[\s}]):focus-visible\s*\{/);
  });

  test('--field-focus-ring existe e não usa o vão em --bg', () => {
    const m = read('styles/tokens.css').match(/--field-focus-ring:\s*([^;]+);/);
    expect(m).not.toBeNull();
    expect(m?.[1]).not.toMatch(/var\(--bg\)/);
    expect(m?.[1]).toMatch(/var\(--focus\)/);
  });

  test.each([
    ['components/ui/TextField.module.css', '.wrap:focus-within'],
    ['components/ui/Combobox.module.css', '.wrap:focus-within'],
    ['components/ui/Select.module.css', '.select:focus'],
  ])('%s: foco com borda --brand, halo do campo e transição no box-shadow', (file, selector) => {
    const css = read(file);
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const block = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
    expect(block).toMatch(/border-color: var\(--brand\)/);
    expect(block).toMatch(/box-shadow: var\(--field-focus-ring\)/);
    expect(css).not.toMatch(/var\(--focus-ring\)/);
    expect(css).toMatch(/transition:[^;]*box-shadow/);
  });
});
