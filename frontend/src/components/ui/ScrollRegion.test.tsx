// @vitest-environment jsdom
import '@/test/setupDom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import ScrollRegion from './ScrollRegion';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('quando rola, é região rotulada e focável pelo teclado', () => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  render(<ScrollRegion label="Lotes"><p>x</p></ScrollRegion>);
  const region = screen.getByRole('region', { name: 'Lotes' });
  expect(region).toHaveAttribute('tabindex', '0');
  expect(region).toHaveTextContent('x');
});

test('quando o conteúdo cabe, não é região nem entra na ordem do teclado', () => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const { container } = render(<ScrollRegion label="Lotes"><p>x</p></ScrollRegion>);
  expect(screen.queryByRole('region')).toBeNull();
  expect(container.firstElementChild).not.toHaveAttribute('tabindex');
});

test('remede quando o conteúdo muda', () => {
  const height = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const { rerender } = render(<ScrollRegion label="Lotes"><p>x</p></ScrollRegion>);
  expect(screen.queryByRole('region')).toBeNull();
  height.mockReturnValue(900);
  rerender(<ScrollRegion label="Lotes"><p>x</p><p>y</p></ScrollRegion>);
  expect(screen.getByRole('region', { name: 'Lotes' })).toHaveAttribute('tabindex', '0');
});
