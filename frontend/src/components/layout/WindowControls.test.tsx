// @vitest-environment jsdom
import '@/test/setupDom';
import * as RadixDialog from '@radix-ui/react-dialog';
import { act, cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { WindowState } from '@/lib/desktop';
import { renderUi } from '@/test/renderUi';
import WindowControls from './WindowControls';

const host = window as unknown as { skinsDesktop?: unknown };

function installBridge() {
  let emit: (state: WindowState) => void = () => {};
  const controls = {
    minimize: vi.fn(async () => true),
    toggleMaximize: vi.fn(async () => true),
    close: vi.fn(async () => true),
    getState: vi.fn(async () => ({ maximized: false })),
    onState: vi.fn((callback: (state: WindowState) => void) => {
      emit = callback;
      return () => {};
    }),
  };
  host.skinsDesktop = { isDesktop: true, getAppInfo: vi.fn(), checkForUpdates: vi.fn(), windowControls: controls };
  return { controls, emit: (state: WindowState) => act(() => emit(state)) };
}

afterEach(() => {
  cleanup();
  delete host.skinsDesktop;
});

describe('WindowControls (D447)', () => {
  test('no navegador não aparece', () => {
    renderUi(<WindowControls />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('cada botão chama a sua ação, e maximizar vira restaurar', async () => {
    const { controls, emit } = installBridge();
    renderUi(<WindowControls />);
    await userEvent.click(await screen.findByRole('button', { name: 'Minimize' }));
    await userEvent.click(screen.getByRole('button', { name: 'Maximize' }));
    emit({ maximized: true });
    expect(screen.queryByRole('button', { name: 'Maximize' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(controls.minimize).toHaveBeenCalledTimes(1);
    expect(controls.toggleMaximize).toHaveBeenCalledTimes(2);
    expect(controls.close).toHaveBeenCalledTimes(1);
  });

  test('minimizar com um modal aberto não fecha o modal nem tira o foco do campo', async () => {
    const { controls } = installBridge();
    const onOpenChange = vi.fn();
    renderUi(
      <>
        <WindowControls />
        <RadixDialog.Root open onOpenChange={onOpenChange}>
          <RadixDialog.Portal>
            <RadixDialog.Content aria-describedby={undefined}>
              <RadixDialog.Title>Form</RadixDialog.Title>
              <input aria-label="field" />
            </RadixDialog.Content>
          </RadixDialog.Portal>
        </RadixDialog.Root>
      </>,
    );
    const field = screen.getByLabelText('field');
    field.focus();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(screen.getByRole('button', { name: 'Minimize', hidden: true }));
    expect(controls.minimize).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(field).toHaveFocus();
  });
});
