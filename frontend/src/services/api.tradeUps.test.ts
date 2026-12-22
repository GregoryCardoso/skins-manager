import { afterEach, describe, expect, test, vi } from 'vitest';
import { getTradeUpCandidates, getTradeUpSimulation, listTradeUps, registerTradeUp, undoOperation } from './api';

function ok(data: unknown): Response {
  return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
function stubFetch(data: unknown = {}) {
  const fn = vi.fn().mockImplementation(() => Promise.resolve(ok(data)));
  vi.stubGlobal('fetch', fn);
  return fn;
}
const urlOf = (fn: ReturnType<typeof vi.fn>) => new URL(fn.mock.calls[0][0] as string);

afterEach(() => vi.unstubAllGlobals());

describe('API dos contratos de troca (16.3, D418)', () => {
  test('candidatas: GET /trade-ups/candidates', async () => {
    const fn = stubFetch({ units: [], catalogHasCollections: true });
    await getTradeUpCandidates();
    expect(urlOf(fn).pathname).toBe('/api/trade-ups/candidates');
    expect(fn.mock.calls[0][1].method).toBe('GET');
  });

  test('simulação: ids separados por vírgula e contractAt só quando existe', async () => {
    const fn = stubFetch({});
    await getTradeUpSimulation([3, 1, 2], null);
    expect(urlOf(fn).pathname).toBe('/api/trade-ups/simulation');
    expect(Object.fromEntries(urlOf(fn).searchParams)).toEqual({ itemIds: '3,1,2' });
    const fn2 = stubFetch({});
    await getTradeUpSimulation([1], '2026-12-01T10:00:00.000Z');
    expect(Object.fromEntries(urlOf(fn2).searchParams)).toEqual({ itemIds: '1', contractAt: '2026-12-01T10:00:00.000Z' });
  });

  test('registro: POST /trade-ups com JSON', async () => {
    const fn = stubFetch({});
    const body = { inputItemIds: [1, 2], result: { catalogId: 'x', floatValue: 0.1 }, confirmUnexpectedResult: true };
    await registerTradeUp(body);
    expect(urlOf(fn).pathname).toBe('/api/trade-ups');
    expect(fn.mock.calls[0][1].method).toBe('POST');
    expect(fn.mock.calls[0][1].headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(fn.mock.calls[0][1].body as string)).toEqual(body);
  });

  test('lista: includeUndone sempre explícito', async () => {
    const fn = stubFetch({ contracts: [] });
    await listTradeUps(false);
    expect(Object.fromEntries(urlOf(fn).searchParams)).toEqual({ includeUndone: 'false' });
    const fn2 = stubFetch({ contracts: [] });
    await listTradeUps(true);
    expect(Object.fromEntries(urlOf(fn2).searchParams)).toEqual({ includeUndone: 'true' });
  });

  test('desfazer usa a rota genérica das operações', async () => {
    const fn = stubFetch({});
    await undoOperation(7);
    expect(urlOf(fn).pathname).toBe('/api/operations/7/undo');
    expect(fn.mock.calls[0][1].method).toBe('POST');
  });
});

describe('API da aba Abertura de caixas (16.4)', () => {
  test('recipientes: GET /openings/containers', async () => {
    const { getOpeningContainers } = await import('./api');
    const fn = stubFetch({ containers: [], steamStore: null });
    await getOpeningContainers();
    expect(urlOf(fn).pathname).toBe('/api/openings/containers');
    expect(fn.mock.calls[0][1].method).toBe('GET');
  });

  test('conteúdo: catalogId na query', async () => {
    const { getOpeningContents } = await import('./api');
    const fn = stubFetch({});
    await getOpeningContents('crate-4001');
    expect(urlOf(fn).pathname).toBe('/api/openings/contents');
    expect(Object.fromEntries(urlOf(fn).searchParams)).toEqual({ catalogId: 'crate-4001' });
  });

  test('histórico: includeUndone e type na query', async () => {
    const { listOpenings } = await import('./api');
    const fn = stubFetch({ openings: [], summary: {} });
    await listOpenings(false, 'ALL');
    expect(urlOf(fn).pathname).toBe('/api/openings');
    expect(Object.fromEntries(urlOf(fn).searchParams)).toEqual({ includeUndone: 'false', type: 'ALL' });
    const fn2 = stubFetch({ openings: [], summary: {} });
    await listOpenings(true, 'TERMINAL');
    expect(Object.fromEntries(urlOf(fn2).searchParams)).toEqual({ includeUndone: 'true', type: 'TERMINAL' });
  });
});
