import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// v2.0.1 (B3): "Compacta" e "Confortável" deixavam as linhas iguais, porque só mudavam a altura mínima da célula (36/44 px) e a
// imagem do item (48 px + padding) já passava das duas. Agora a densidade muda o padding vertical e o tamanho da imagem da linha.
// O jsdom não calcula layout, então a regra é conferida pelo texto do CSS e pelo uso de `fitRow` nas colunas de imagem.
const src = path.join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(path.join(src, rel), 'utf8');

function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`regra ${selector} não encontrada`);
  return m[1];
}

const remOf = (block: string, name: string): string => {
  const m = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`--${name} não encontrado`);
  return m[1].trim();
};

describe('DataTable: densidade muda a linha de fato', () => {
  const css = read('components/ui/DataTable.module.css');
  const compact = rule(css, '.table');
  const comfortable = rule(css, ".table[data-density='comfortable']");

  test('padding vertical e imagem da linha são diferentes nas duas densidades', () => {
    expect(remOf(compact, 'cell-pad-y')).not.toBe(remOf(comfortable, 'cell-pad-y'));
    expect(remOf(compact, 'row-image')).not.toBe(remOf(comfortable, 'row-image'));
    expect(parseFloat(remOf(compact, 'row-image'))).toBeLessThan(parseFloat(remOf(comfortable, 'row-image')));
  });

  test('a célula usa o padding da densidade', () => {
    expect(css).toMatch(/\.table td \{ padding: var\(--cell-pad-y\)/);
  });

  test('ItemImage fitRow segue --row-image', () => {
    expect(rule(read('components/ItemImage.module.css'), '.fitRow')).toMatch(/width: var\(--row-image/);
  });

  test.each(['lib/inventoryColumns.tsx', 'components/SaleCells.tsx'])('%s usa ItemImage com fitRow', (file) => {
    const usages = read(file).match(/<ItemImage [^>]*\/>/g) ?? [];
    expect(usages.length).toBeGreaterThan(0);
    for (const usage of usages) expect(usage).toMatch(/\bfitRow\b/);
  });
});
