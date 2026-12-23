'use strict';

// Etapa 17.1: a conta pura do craft (D437, D438). Sem banco.
const math = require('../../src/services/crafts/craftMath');

const store = (extra = {}) => ({
  id: 1, currency: 'USD', saleFeeType: 'DEDUCTED', saleFeeRate: 0.02, saleFeeRounding: 'CEIL', saleMinFeeCents: null, saleFixedFeeCents: 0, ...extra,
});
const fx = { displayCurrency: 'BRL', rates: { BRL: 5 } };
const row = (cents, extra = {}) => ({ status: 'OK', basePriceCents: cents, pricedAt: '2026-11-19T00:00:00.000Z', ...extra });

describe('netUsd', () => {
  test('DEDUCTED, ADDED e loja em BRL ou JPY', () => {
    expect(math.netUsd(1000, 'USD', store(), fx)).toEqual({ netUsdCents: 980, reason: null, converted: false });
    expect(math.netUsd(1020, 'USD', store({ saleFeeType: 'ADDED' }), fx).netUsdCents).toBe(1000);
    // US$ 10,00 -> R$ 50,00, menos 2 % = R$ 49,00 -> US$ 9,80
    expect(math.netUsd(1000, 'USD', store({ currency: 'BRL' }), fx)).toEqual({ netUsdCents: 980, reason: null, converted: true });
    expect(math.netUsd(1000, 'USD', store({ currency: 'JPY' }), { rates: { JPY: 150 } }).netUsdCents).toBe(980);
  });

  test('falhas viram motivo, na ordem, e nunca zero', () => {
    expect(math.netUsd(1000, 'USD', null, fx).reason).toBe('NO_SALE_STORE');
    expect(math.netUsd(1000, 'EUR', store({ saleFeeType: null }), fx).reason).toBe('FX_NOT_CONFIGURED');
    expect(math.netUsd(1000, 'USD', store({ saleFeeType: null }), fx).reason).toBe('FEES_NOT_CONFIGURED');
    expect(math.netUsd(1, 'USD', store({ saleFixedFeeCents: 500 }), fx)).toMatchObject({ netUsdCents: null, reason: 'NET_NOT_COMPUTABLE' });
  });
});

describe('preço sugerido', () => {
  const phase = (p, r, notPriceable = null) => ({ phase: p, row: r, notPriceable });
  test('fases: não buscada, mais barata, nenhuma com preço e sem nome de mercado', () => {
    expect(math.suggestPrice([phase('P1', row(10)), phase('P2', null)]).reason).toBe('NOT_FETCHED');
    expect(math.suggestPrice([phase('P1', row(30)), phase('P2', row(20)), phase('P3', row(0))])).toMatchObject({ phase: 'P2', phasesWithoutPrice: ['P3'] });
    expect(math.suggestPrice([phase('P1', row(null, { status: 'NOT_FOUND', pricedAt: null }))]).reason).toBe('NOT_FOUND');
    expect(math.suggestPrice([phase('P1', null, 'PHASE_UNMAPPED'), phase('P2', null, 'PHASE_REQUIRED')]).reason).toBe('PHASE_UNMAPPED');
    expect(math.suggestPrice([phase('P1', null, 'PHASE_UNMAPPED'), phase('P2', row(5))])).toMatchObject({ phase: 'P2', phasesWithoutPrice: ['P1'] });
  });

  test('fronteira de exterior: menos de 0,0005', () => {
    expect(math.isNearExteriorBoundary(0.0696)).toBe(true);
    expect(math.isNearExteriorBoundary(0.0695)).toBe(false);
    expect(math.isNearExteriorBoundary(0.4504)).toBe(true);
    expect(math.isNearExteriorBoundary(null)).toBe(false);
  });

  test('preço digitado casa por catálogo, exterior e StatTrak; o primeiro vence', () => {
    const outcome = { catalogIds: ['a', 'b'], predictedExterior: 'FT' };
    const list = [{ catalogId: 'b', exterior: 'MW', stattrak: false }, { catalogId: 'b', exterior: 'FT', stattrak: false, n: 1 }, { catalogId: 'a', exterior: 'FT', stattrak: false, n: 2 }];
    expect(math.findOutcomePrice(list, outcome, false).n).toBe(1);
    expect(math.findOutcomePrice(list, outcome, true)).toBeNull();
    expect(math.outcomeKey(outcome, true)).toBe('a|FT|1');
  });
});

describe('totais e status', () => {
  const input = (cost, sale, extra = {}) => ({ inputKey: 'i0', source: 'STOCK', costUsdCents: cost, saleUsdCents: sale, costEstimated: false, ...extra });
  const out = (key, probability, net) => ({ outcomeKey: key, probability, netUsdCents: net, missingReason: net === null ? 'NOT_FETCHED' : null });

  test('completo: esperado sem arredondar parcelas, chance de lucro estrita, empates pelo primeiro', () => {
    const { status, totals } = math.computeResult({
      blocked: false, requiredCount: 2, inputs: [input(50, 40), input(50, 40)], outcomes: [out('a', 0.3, 100), out('b', 0.3, 150), out('c', 0.4, 150)],
    });
    expect(status).toBe('COMPLETE');
    expect(totals).toMatchObject({
      costUsdCents: 100, expectedNetUsdCents: 135, expectedProfitUsdCents: 35, profitChance: 0.7, sellInputsUsdCents: 80, advantageUsdCents: 55,
      coveredProbability: 1, comparisonComplete: true,
    });
    expect(totals.best.outcomeKey).toBe('b');
    expect(totals.worst).toMatchObject({ outcomeKey: 'a', profitUsdCents: 0 });
  });

  test('preço faltando nunca é zero; comparação incompleta não muda o status', () => {
    const incomplete = math.computeResult({ blocked: false, requiredCount: 1, inputs: [input(50, 40)], outcomes: [out('a', 0.25, 100), out('b', 0.75, null)] });
    expect(incomplete.status).toBe('INCOMPLETE');
    expect(incomplete.totals).toMatchObject({ costUsdCents: 50, coveredProbability: 0.25, expectedNetUsdCents: null, profitChance: null, sellInputsUsdCents: 40 });
    const noSale = math.computeResult({ blocked: false, requiredCount: 1, inputs: [input(50, null)], outcomes: [out('a', 1, 100)] });
    expect(noSale.status).toBe('COMPLETE');
    expect(noSale.totals).toMatchObject({ advantageUsdCents: null, comparisonComplete: false, expectedProfitUsdCents: 50 });
    const partial = math.computeResult({ blocked: false, requiredCount: 2, inputs: [input(null, 40)], outcomes: [out('a', 1, 100)] });
    expect(partial).toMatchObject({ status: 'PARTIAL', totals: { costUsdCents: null, coveredProbability: null } });
    expect(partial.missing.map((m) => m.scope)).toEqual(['INPUT_COST']);
    expect(math.computeResult({ blocked: true, requiredCount: null, inputs: [input(5, 4)], outcomes: [] })).toMatchObject({ status: 'BLOCKED', missing: [] });
  });
});
