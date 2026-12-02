// @vitest-environment jsdom
import '@/test/setupDom';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import ScrollRegion from './ScrollRegion';

afterEach(cleanup);

test('região rotulada e focável pelo teclado', () => {
  render(<ScrollRegion label="Lotes"><p>x</p></ScrollRegion>);
  const region = screen.getByRole('region', { name: 'Lotes' });
  expect(region).toHaveAttribute('tabindex', '0');
  expect(region).toHaveTextContent('x');
});
