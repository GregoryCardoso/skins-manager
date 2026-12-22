// @vitest-environment jsdom
import '@/test/setupDom';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import GeneratedFromNote from '@/components/GeneratedFromNote';
import en from '@/i18n/en.json';
import ptBR from '@/i18n/pt-BR.json';
import { errorMessageFor } from '@/i18n/errorMessage';
import { translate } from '@/i18n/translate';
import { ApiRequestError } from '@/services/api';
import { loadMessages, renderUi } from '@/test/renderUi';
import { makeItem } from './testFixtures';

afterEach(cleanup);

const tradeUpItem = () => makeItem({
  generatedFrom: { kind: 'TRADE_UP', occurredAt: '2026-12-01T12:00:00.000Z', operationId: 7, inputCount: 10 } as never,
});

describe('origem de um item vindo de contrato de troca (16.3)', () => {
  test('inglês: "from the trade-up contract of <data>"', () => {
    renderUi(<GeneratedFromNote item={tradeUpItem()} />);
    expect(screen.getByText(/trade-up contract/i)).toBeInTheDocument();
    expect(screen.getByText(/12\/1\/26|12\/01\/2026|Dec/)).toBeInTheDocument();
  });

  test('pt-BR: "do contrato de troca de <data>"', async () => {
    renderUi(<GeneratedFromNote item={tradeUpItem()} />, { language: 'pt-BR', messages: await loadMessages('pt-BR') });
    expect(screen.getByText(/contrato de troca de 01\/12\/2026/)).toBeInTheDocument();
  });
});

describe('data antes da entrada mais recente (desvio da 16.2)', () => {
  const t = (lang: typeof ptBR) => (key: string, params?: Record<string, string | number>) => translate(lang as never, key, params);
  const error = new ApiRequestError('OPERATION_DATE_INVALID', 'm', 409, { params: { reason: 'BEFORE_INPUT_ACQUIRED', acquiredAt: '2026-11-20T10:00:00.000Z' } });

  test('o texto fala em "skins do contrato", não em "unidade aplicada", e cita a data', () => {
    expect(errorMessageFor(error, t(ptBR), 'pt-BR')).toMatch(/antes .*skins do contrato.*20\/11\/2026/);
    expect(errorMessageFor(error, t(en), 'en')).toMatch(/before you got one of the skins in the contract.*\(11\/20\/26/);
  });
});
