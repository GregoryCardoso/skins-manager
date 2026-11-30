import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// v2.0.1 (B1): a lista do autocompletar abria atrás do modal "Novo item". Os popovers vão por portal para o body e também abrem
// dentro de modais, então a camada deles precisa ficar acima do modal (e abaixo do toast e do tooltip).
const src = path.join(__dirname, '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');

function token(css: string, name: string): number {
  const m = css.match(new RegExp(`--${name}:\\s*(-?\\d+);`));
  if (!m) throw new Error(`token --${name} não encontrado`);
  return Number(m[1]);
}

describe('camadas (z-index) dos popovers', () => {
  const tokens = read('styles/tokens.css');

  test('--z-popover fica acima do modal e abaixo do toast e do tooltip', () => {
    const popover = token(tokens, 'z-popover');
    expect(popover).toBeGreaterThan(token(tokens, 'z-modal'));
    expect(popover).toBeLessThan(token(tokens, 'z-toast'));
    expect(popover).toBeLessThan(token(tokens, 'z-tooltip'));
  });

  test.each([
    'components/ui/Combobox.module.css',
    'components/ui/Menu.module.css',
    'components/ui/HelpTip.module.css',
    'components/layout/NavPreferences.module.css',
  ])('%s usa --z-popover', (file) => {
    const css = read(file);
    expect(css).toMatch(/z-index:\s*var\(--z-popover\)/);
    expect(css).not.toMatch(/--z-dropdown/);
  });
});
