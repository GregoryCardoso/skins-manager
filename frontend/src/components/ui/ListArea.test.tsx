// @vitest-environment jsdom
import '@/test/setupDom';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import ListArea from './ListArea';

afterEach(cleanup);

describe('ListArea', () => {
  test('marca a página como de lista (data-fill-page) e repassa o estado ocupado', () => {
    const { container } = render(
      <ListArea busy>
        <p>conteúdo</p>
      </ListArea>,
    );
    const area = container.firstElementChild as HTMLElement;
    expect(area).toHaveAttribute('data-fill-page');
    expect(area).toHaveAttribute('aria-busy', 'true');
    expect(area).toHaveTextContent('conteúdo');
  });

  test('esmaece só quando pedido', () => {
    const dimmed = render(<ListArea dim>x</ListArea>);
    expect((dimmed.container.firstElementChild as HTMLElement).className).toMatch(/dim/);
    cleanup();
    const normal = render(<ListArea>x</ListArea>);
    expect((normal.container.firstElementChild as HTMLElement).className).not.toMatch(/dim/);
  });
});
