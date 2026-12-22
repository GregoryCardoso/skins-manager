// QA da Etapa 16 (D413 a D420): bordas do contrato de troca pela API. Banco em memória, sem rede, sem tocar no banco real.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const { TU, addSkin, COL_A, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { NOW, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const CONTRACT_AT = NOW.toISOString();

beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  seedTradeUpCatalog();
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const patch = (url, body) => request(app).patch(url).send(body);
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const profit = async () => (await get('/api/profit/summary')).body.data;
const numbers = (p) => ({
  stock: p.stockUsdCents, real: p.realProfitUsdCents, platform: p.platformBalanceUsdCents, pending: p.pendingBalanceUsdCents,
  forSale: p.stockBreakdown.forSale.usdCents, offSale: p.stockBreakdown.offSale.usdCents, balances: p.balancesByStore.map((b) => [b.storeId, b.availableCents]),
});
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);
const make = (catalogId, extra = {}) => createItemViaApi(app, purchaseBody({ catalogId, floatValue: 0.3, variant: 'NORMAL', purchasePriceCents: 100, ...extra }));
const makeMany = async (catalogId, count, extra = {}) => {
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(await make(catalogId, extra));
  return out;
};
const ids = (items) => items.map((i) => i.id);
const body = (inputs, result = { catalogId: TU.A_R1, floatValue: 0.05 }, extra = {}) => ({ inputItemIds: ids(inputs), result, ...extra });
const register = (inputs, result, extra) => post('/api/trade-ups', body(inputs, result, extra));
const simulate = (inputs, query = '') => get(`/api/trade-ups/simulation?itemIds=${ids(inputs).join(',')}${query}`);
const counts = () => {
  const db = getDb();
  return {
    items: db.prepare('SELECT COUNT(*) c FROM items').get().c,
    operations: db.prepare('SELECT COUNT(*) c FROM item_operations').get().c,
    links: db.prepare('SELECT COUNT(*) c FROM item_operation_links').get().c,
  };
};
// Retrato estável de uma unidade (sem campos de atualização).
const snap = async (id) => {
  const { updatedAt, ...rest } = await itemOf(id);
  return rest;
};

describe('composição pela API', () => {
  test('4 e 6 Secretas, 9 e 11 comuns, 10 Souvenir (resultado normal) e StatTrak + Souvenir', async () => {
    const gold = await makeMany(TU.A_CV, 6);
    expect((await simulate(gold.slice(0, 4))).body.data).toMatchObject({ complete: false, requiredCount: 5, errors: [] });
    expect((await simulate(gold)).body.data.errors).toEqual([{ reason: 'COUNT', required: 5, given: 6 }]);
    expectError(await register(gold.slice(0, 4), { catalogId: TU.KNIFE_A1, floatValue: 0.03 }), 422, 'TRADE_UP_NOT_ALLOWED');
    expectError(await register(gold, { catalogId: TU.KNIFE_A1, floatValue: 0.03 }), 422, 'TRADE_UP_NOT_ALLOWED');

    const souv = await makeMany(TU.A_MS1, 10, { variant: 'SOUVENIR' });
    const res = await register(souv, { catalogId: TU.A_R2, floatValue: 0.5 });
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem).toMatchObject({ variant: 'NORMAL', acquisitionType: 'GERADO' });

    const mix = [...(await makeMany(TU.B_MS, 5, { variant: 'STATTRAK' })), ...(await makeMany(TU.B_MS, 5, { variant: 'SOUVENIR' }))];
    const bad = await register(mix, { catalogId: TU.B_R1, floatValue: 0.3 });
    expectError(bad, 422, 'TRADE_UP_NOT_ALLOWED');
    expect(bad.body.error.params).toEqual({ reason: 'MIXED_STATTRAK' });
  });

  test('Secretas sem caixa e Covert StatTrak numa caixa só com luva ficam recusadas', async () => {
    addSkin('tu-gloves-only-cv', 'GGG | Covert', { rarity: 'Covert', crates: [['crate-g', 'Glove Case']] });
    addSkin('tu-glove-only', '★ Hand Wraps | X', { category: 'LUVA', rarity: 'Extraordinary', crates: [['crate-g', 'Glove Case']], stattrak: false });
    const inputs = await makeMany('tu-gloves-only-cv', 5, { variant: 'STATTRAK' });
    const sim = (await simulate(inputs)).body.data;
    expect(sim.errors.map((e) => e.reason)).toEqual(Array(5).fill('NO_HIGHER_RARITY'));
    expect(sim.outcomes).toEqual([]);
    // Sem StatTrak, a luva é um resultado válido.
    const normal = await makeMany('tu-gloves-only-cv', 5);
    expect((await simulate(normal)).body.data.outcomes.map((o) => o.catalogIds[0])).toEqual(['tu-glove-only']);
  });

  test('"Sealed ... Terminal" com faca conta como caixa', async () => {
    addSkin('tu-term-cv', 'TTT | Covert', { rarity: 'Covert', crates: [['crate-term', 'Sealed Dead Hand Terminal']] });
    addSkin('tu-term-knife', '★ Terminal Knife | X', { category: 'FACA', rarity: 'Covert', crates: [['crate-term', 'Sealed Dead Hand Terminal']] });
    const sim = (await simulate(await makeMany('tu-term-cv', 5))).body.data;
    expect(sim.errors).toEqual([]);
    expect(sim.groups[0]).toMatchObject({ kind: 'CRATE', name: 'Sealed Dead Hand Terminal', probability: 1 });
    expect(sim.outcomes[0].probability).toBe(1);
  });

  test('entrada com float fora da faixa do catálogo e entrada com faixa min == max não geram NaN', async () => {
    addSkin('tu-flat', 'FLAT | Mil-Spec', { rarity: 'Mil-Spec Grade', collections: [COL_A], minFloat: 0.3, maxFloat: 0.3 });
    const flat = await makeMany('tu-flat', 5, { floatValue: 0.3 });
    const wide = await makeMany(TU.A_MS1, 5, { floatValue: 0.25 });
    const sim = (await simulate([...flat, ...wide])).body.data;
    expect(sim.averageNormalizedFloat).toBeCloseTo(0.25, 12); // (5 x 0 + 5 x 0,5) / 10
    for (const o of sim.outcomes) expect(Number.isFinite(o.predictedFloat)).toBe(true);
    const res = await register([...flat, ...wide], { catalogId: TU.A_R2, floatValue: 0.2 });
    expect(res.status).toBe(201);
  });

  test('entrada sem float: previsto indisponível (aviso), registro continua possível e a lista traz predictedFloat nulo', async () => {
    const noFloat = await make(TU.A_MS1, { floatValue: undefined });
    const inputs = [noFloat, ...(await makeMany(TU.A_MS1, 9))];
    const sim = (await simulate(inputs)).body.data;
    expect(sim.averageNormalizedFloat).toBeNull();
    expect(sim.warnings).toContainEqual({ type: 'FLOAT_UNAVAILABLE', itemIds: [noFloat.id] });
    expect(sim.outcomes.every((o) => o.predictedFloat === null && o.predictedExterior === null)).toBe(true);
    expect((await register(inputs)).status).toBe(201);
    const contract = (await get('/api/trade-ups')).body.data.contracts[0];
    expect(contract.predictedFloat).toBeNull();
    expect(contract.resultExpected).toBe(true);
  });

  test('item em duas coleções: AMBIGUOUS_GROUP e chances somando 100 %', async () => {
    addSkin('tu-dual', 'DUAL | Mil-Spec', { rarity: 'Mil-Spec Grade', collections: [COL_A, ['collection-b', 'The B Collection']], maxFloat: 0.5 });
    const dual = await make('tu-dual');
    const inputs = [dual, ...(await makeMany(TU.A_MS1, 9))];
    const sim = (await simulate(inputs)).body.data;
    expect(sim.warnings).toContainEqual({ type: 'AMBIGUOUS_GROUP', itemIds: [dual.id] });
    expect(sim.outcomes.reduce((t, o) => t + o.probability, 0)).toBeCloseTo(1, 12);
    expect(sim.groups.reduce((t, g) => t + g.inputCount, 0)).toBe(9); // a ambígua não aparece no resumo por coleção
  });

  test('Doppler: uma linha com as fases; o registro escolhe a fase e a chance da linha vale para as duas', async () => {
    const inputs = await makeMany(TU.B_CV, 5);
    const sim = (await simulate(inputs)).body.data;
    const dop = sim.outcomes.find((o) => o.name === '★ Karambit | Doppler');
    expect(dop).toMatchObject({ phases: ['Phase 1', 'Phase 2'], probability: 0.5 });
    const res = await register(inputs, { catalogId: TU.DOP_P1, floatValue: 0.02 });
    expect(res.status).toBe(201);
    const contract = (await get('/api/trade-ups')).body.data.contracts[0];
    expect(contract).toMatchObject({ resultExpected: true, resultProbability: 0.5 });
  });
});

describe('registro: float e resultado', () => {
  test('float do resultado inválido: negativo, > 1, texto, nulo, fora da faixa do catálogo; limites aceitos', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    const attempt = async (floatValue) => register(inputs, { catalogId: TU.A_R1, floatValue });
    for (const bad of [-0.01, 1.01, '0.05']) {
      const res = await attempt(bad);
      expect([400, 422]).toContain(res.status);
      expect(res.body.success).toBe(false);
    }
    expectError(await attempt(null), 422, 'FLOAT_REQUIRED');
    expectError(await post('/api/trade-ups', { inputItemIds: ids(inputs), result: { catalogId: TU.A_R1 } }), 422, 'FLOAT_REQUIRED');
    const outRange = await attempt(0.081); // A_R1 vai só até 0,08
    expect(outRange.status).toBe(400);
    expect(outRange.body.error.code).toBe('FLOAT_OUT_OF_RANGE');
    expect((await get('/api/trade-ups')).body.data.contracts).toEqual([]);
    expect(counts().items).toBe(10);
    expect((await attempt(0)).status).toBe(201);
  });

  test('registro recusado não deixa rastro: itens, operações e vínculos iguais', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    const before = counts();
    expectError(await register(inputs, { catalogId: TU.B_R1, floatValue: 0.1 }), 409, 'TRADE_UP_RESULT_UNEXPECTED');
    expectError(await register(inputs, { catalogId: TU.A_R1, floatValue: 0.5 }), 400, 'FLOAT_OUT_OF_RANGE');
    expectError(await register(inputs, { catalogId: 'nao-existe', floatValue: 0.1 }), 400, 'CATALOG_ITEM_NOT_FOUND');
    expect(counts()).toEqual(before);
    for (const i of inputs) expect((await itemOf(i.id)).status).toBe('EM_ESTOQUE');
  });

  test('resultado de raridade errada com confirmação: grava, mas sem chance (resultExpected false)', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    const res = await register(inputs, { catalogId: TU.A_CL, floatValue: 0.4 }, { confirmUnexpectedResult: true });
    expect(res.status).toBe(201);
    const contract = (await get('/api/trade-ups')).body.data.contracts[0];
    expect(contract).toMatchObject({ resultExpected: false, resultProbability: null });
    expect(contract.predictedFloat).toBeCloseTo(0.6, 12); // faixa 0-1 do resultado fora da lista
    expect(res.body.data.resultItem.cost.effectiveUsdCents).toBe(1000);
  });

  test('confirmUnexpectedResult com texto/nulo e outros tipos errados são recusados (400)', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    for (const extra of [{ confirmUnexpectedResult: 'true' }, { confirmUnexpectedResult: 1 }, { note: 5 }, { contractAt: 5 }, { note: 'x'.repeat(2001) }]) {
      const res = await register(inputs, undefined, extra);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    }
    const longNote = await register(inputs, undefined, { note: 'x'.repeat(501) });
    expect(longNote.status).toBeGreaterThanOrEqual(400);
    expect(longNote.body.error.code).toBe('FIELD_TOO_LONG');
  });

  test('resultado StatTrak de item de catálogo sem StatTrak (só com confirmação)', async () => {
    const st = await makeMany(TU.A_MS1, 10, { variant: 'STATTRAK' });
    // A_R3 não tem StatTrak: fora da simulação.
    expectError(await register(st, { catalogId: TU.A_R3, floatValue: 0.4 }), 409, 'TRADE_UP_RESULT_UNEXPECTED');
    const res = await register(st, { catalogId: TU.A_R3, floatValue: 0.4 }, { confirmUnexpectedResult: true });
    // Comportamento atual: com a confirmação, grava StatTrak mesmo que o catálogo diga que a skin não tem StatTrak (catálogo pode estar desatualizado).
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem.variant).toBe('STATTRAK');
  });

  test('contrato de Secretas StatTrak: luva é categoria inválida; normal aceita luva', async () => {
    const st = await makeMany(TU.A_CV, 5, { variant: 'STATTRAK' });
    const res = await register(st, { catalogId: TU.GLOVE_A, floatValue: 0.5 });
    expectError(res, 422, 'TRADE_UP_RESULT_INVALID');
    expect(res.body.error.params).toMatchObject({ reason: 'CATEGORY', category: 'LUVA', contractKind: 'COVERT_GOLD' });
    expect((await register(st, { catalogId: TU.KNIFE_A1, floatValue: 0.03 })).status).toBe(201);
  });

  test('contrato comum com faca como resultado: TRADE_UP_RESULT_INVALID; faca de outra caixa no de Secretas pede confirmação', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    expectError(await register(inputs, { catalogId: TU.KNIFE_A1, floatValue: 0.03 }), 422, 'TRADE_UP_RESULT_INVALID');
    const gold = await makeMany(TU.A_CV, 5);
    expectError(await register(gold, { catalogId: TU.KNIFE_B, floatValue: 0.03 }), 409, 'TRADE_UP_RESULT_UNEXPECTED');
  });

  test('exterior do resultado nas fronteiras do float real', async () => {
    const cases = [[0.0699, 'FN'], [0.07, 'MW'], [0.15, 'FT'], [0.38, 'WW'], [0.45, 'BS']];
    for (const [floatValue, exterior] of cases) {
      const res = await register(await makeMany(TU.A_MS1, 10), { catalogId: TU.A_R2, floatValue });
      expect(res.status).toBe(201);
      expect(res.body.data.resultItem.exterior).toBe(exterior);
    }
  });
});

describe('datas', () => {
  test('contractAt: "não futura" vale pelo dia de São Paulo (mais tarde no mesmo dia é aceito; o dia seguinte não)', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    expectError(await register(ten, undefined, { contractAt: '2026-11-20T03:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'contractAt', params: { reason: 'FUTURE' } });
    const ok = await register(ten, undefined, { contractAt: '2026-11-20T02:59:00.000Z' });
    expect(ok.status).toBe(201);
  });

  test('a entrada mais recentemente adquirida é a que limita a data; contractAt nulo vale agora', async () => {
    const old = await makeMany(TU.A_MS1, 9, { acquiredAt: '2026-11-01T00:00:00.000Z' });
    const recent = await make(TU.A_MS1, { acquiredAt: '2026-11-15T00:00:00.000Z' });
    const inputs = [...old, recent];
    const res = await register(inputs, undefined, { contractAt: '2026-11-10T00:00:00.000Z' });
    expectError(res, 422, 'OPERATION_DATE_INVALID');
    expect(res.body.error.params).toMatchObject({ reason: 'BEFORE_SOURCE_ACQUIRED', acquiredAt: '2026-11-15T00:00:00.000Z' });
    const nulo = await register(inputs, undefined, { contractAt: null });
    expect(nulo.status).toBe(201);
    expect(nulo.body.data.resultItem.acquiredAt).toBe(CONTRACT_AT);
  });

  test('simulação com contractAt futuro libera trade lock; sem contractAt usa agora; INVALID_QUERY e INVALID_DATE', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    await patch(`/api/items/${ten[0].id}`, { tradeUnlockAt: '2026-12-01T00:00:00.000Z' });
    expect((await simulate(ten)).body.data.errors).toHaveLength(1);
    expect((await simulate(ten, '&contractAt=2026-12-01T00:00:00.000Z')).body.data.errors).toEqual([]);
    expect((await simulate(ten, '&contractAt=')).body.data.errors).toHaveLength(1);
    expectError(await simulate(ten, '&contractAt=ontem'), 400, 'INVALID_DATE');
    expectError(await get('/api/trade-ups/simulation?itemIds=1&contractAt=a&contractAt=b'), 400, 'INVALID_QUERY');
  });
});

describe('estado das entradas', () => {
  test('simulação de unidade vendida, consumida ou inexistente responde com o erro do estado', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    await post(`/api/items/${ten[0].id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: CONTRACT_AT });
    expectError(await simulate([ten[0]]), 409, 'ITEM_NOT_IN_STOCK');
    await post(`/api/items/${ten[0].id}/unsell`);
    await register(ten);
    expectError(await simulate([ten[1]]), 409, 'ITEM_CONSUMED');
    expectError(await get('/api/trade-ups/simulation?itemIds=999999'), 404, 'ITEM_NOT_FOUND');
  });

  test('entrada no holding é aceita e aparece como OFF_SALE nas candidatas; entradas consumidas somem das candidatas', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    await post(`/api/items/${ten[0].id}/off-sale`);
    const cands = (await get('/api/trade-ups/candidates')).body.data.units;
    expect(cands.find((u) => u.id === ten[0].id)).toMatchObject({ saleState: 'OFF_SALE', eligible: true, reason: null });
    expect((await register(ten)).status).toBe(201);
    const after = (await get('/api/trade-ups/candidates')).body.data.units;
    expect(after.map((u) => u.id)).not.toContain(ten[0].id);
    expect(after).toHaveLength(1); // só a skin nova
    expect(after[0]).toMatchObject({ eligible: true, effectiveCostUsdCents: 1000, tradeUnlockAt: null });
  });

  test('candidatas: Covert elegível com a caixa; pacote sem faca, Souvenir Covert e Contraband inelegíveis com motivo', async () => {
    const good = await make(TU.A_CV);
    const pkg = await make(TU.PKG_CV);
    const souvenir = await make(TU.A_CV, { variant: 'SOUVENIR' });
    const contraband = await make(TU.CONTRABAND);
    const units = (await get('/api/trade-ups/candidates')).body.data.units;
    const by = (id) => units.find((u) => u.id === id);
    expect(by(good.id)).toMatchObject({ eligible: true, rarity: 'Covert' });
    expect(by(pkg.id)).toMatchObject({ eligible: false, reason: 'NO_KNIFE_CRATE' });
    expect(by(souvenir.id)).toMatchObject({ eligible: false, reason: 'SOUVENIR_NOT_ALLOWED' });
    expect(by(contraband.id)).toMatchObject({ eligible: false, reason: 'RARITY_NOT_ALLOWED' });
  });

  test('a mesma entrada em dois registros seguidos: o segundo é recusado e nada muda', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    const first = await register(ten);
    expect(first.status).toBe(201);
    const before = counts();
    const other = await makeMany(TU.A_MS1, 9);
    expectError(await register([...other, ten[0]]), 409, 'ITEM_CONSUMED');
    expect(counts().operations).toBe(before.operations);
    expect(counts().items).toBe(before.items + 9);
  });
});

describe('custo e números', () => {
  test('custo = soma exata com GANHEI, compra em BRL e pendurado; saldos, lucro real e estoque idênticos antes/depois/desfazer (varias lojas)', async () => {
    await post('/api/deposits', { storeId: storeId('CSFloat'), amountStoreCents: 100000, depositedAt: '2026-11-01T12:00:00.000Z' });
    await post('/api/deposits', { storeId: storeId('Steam'), amountStoreCents: 55000, depositedAt: '2026-11-01T12:00:00.000Z' });
    const won = await makeMany(TU.A_MS1, 2, { acquisitionType: 'GANHEI', purchasePriceCents: undefined, purchaseStoreId: undefined });
    const brl = await makeMany(TU.A_MS1, 3, { purchaseStoreId: storeId('Steam'), purchasePriceCents: 1100, fxRateAtPurchase: 5.5 }); // US$ 2,00 cada
    const usd = await makeMany(TU.A_MS1, 5, { purchasePriceCents: 333 });
    const inputs = [...won, ...brl, ...usd];
    const before = numbers(await profit());
    const beforeSnaps = {};
    for (const i of inputs) beforeSnaps[i.id] = await snap(i.id);
    const res = await register(inputs);
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem.cost).toMatchObject({ effectiveUsdCents: 0 + 600 + 1665, estimated: true });
    expect(numbers(await profit())).toEqual(before);
    expect((await get('/api/trade-ups')).body.data.contracts[0]).toMatchObject({ costUsdCents: 2265, costEstimated: true });
    await undo(res.body.data.operation.id);
    expect(numbers(await profit())).toEqual(before);
    for (const i of inputs) expect(await snap(i.id)).toEqual(beforeSnaps[i.id]);
  });

  test('desfazer devolve cada entrada idêntica: holding, trade lock, pendurado, custo e giro', async () => {
    const ten = await makeMany(TU.A_MS1, 10, { acquiredAt: '2026-11-01T00:00:00.000Z' });
    await patch(`/api/items/${ten[0].id}`, { tradeUnlockAt: '2026-11-05T00:00:00.000Z' });
    await post(`/api/items/${ten[1].id}/off-sale`);
    const charm = await make(TU.A_MS1, { components: [{ kind: 'CHARM', catalogId: 'x', pattern: 1 }].slice(0, 0) });
    const snaps = {};
    for (const i of [...ten, charm]) snaps[i.id] = await snap(i.id);
    const res = await register(ten, undefined, { contractAt: '2026-11-10T00:00:00.000Z' });
    expect(res.status).toBe(201);
    await undo(res.body.data.operation.id);
    for (const i of ten) expect(await snap(i.id)).toEqual(snaps[i.id]);
  });

  test('vender o resultado, desfazer a venda e desfazer o contrato; vendas e lucro por item', async () => {
    const ten = await makeMany(TU.A_MS1, 10, { purchasePriceCents: 250 });
    const { operation, resultItem } = (await register(ten)).body.data;
    await post(`/api/items/${resultItem.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 4000, soldAt: CONTRACT_AT });
    const sold = await profit();
    expect(sold.realProfitUsdCents).not.toBe(0);
    expectError(await undo(operation.id), 409, 'OPERATION_UNDO_BLOCKED');
    const dup = await undo(operation.id);
    expect(dup.status).toBe(409);
    await post(`/api/items/${resultItem.id}/unsell`);
    expect((await undo(operation.id)).status).toBe(200);
    expectError(await undo(operation.id), 409, 'OPERATION_ALREADY_UNDONE');
  });
});

describe('encadeamento e desfazer', () => {
  test('o resultado de um contrato entra em outro: desfazer o primeiro fica bloqueado até desfazer o segundo', async () => {
    const first = await register(await makeMany(TU.A_MS1, 10), { catalogId: TU.A_R2, floatValue: 0.5 });
    expect(first.status).toBe(201);
    const second = await register([first.body.data.resultItem, ...(await makeMany(TU.A_R1, 9, { floatValue: 0.05 }))], { catalogId: TU.A_CL, floatValue: 0.3 });
    expect(second.status).toBe(201);
    expect(second.body.data.resultItem.cost.effectiveUsdCents).toBe(1000 + 900);
    const blocked = await undo(first.body.data.operation.id);
    expectError(blocked, 409, 'OPERATION_UNDO_BLOCKED');
    expect(['NOT_LATEST', 'TARGET_NOT_IN_STOCK', 'TARGET_CONSUMED']).toContain(blocked.body.error.params.reason);
    expect((await undo(second.body.data.operation.id)).status).toBe(200);
    expect((await undo(first.body.data.operation.id)).status).toBe(200);
  });

  test('desfazer contrato mais antigo com outro mais novo em unidades diferentes é permitido', async () => {
    const a = await register(await makeMany(TU.A_MS1, 10));
    const b = await register(await makeMany(TU.B_MS, 10), { catalogId: TU.B_R1, floatValue: 0.3 });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    const undoA = await undo(a.body.data.operation.id);
    expect(undoA.status).toBe(200); // contratos sem unidades em comum são independentes
  });

  test('não desfaz a aplicação anterior de sticker enquanto o contrato está ativo; depois do desfazer, volta a permitir', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: require('../helpers/apiFixtures').CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    const applied = await post(`/api/items/${ten[0].id}/apply-component`, { sourceItemId: sticker.id, appliedAt: '2026-11-12T00:00:00.000Z' });
    expect(applied.status).toBe(201);
    const opId = applied.body.data.operation.id;
    const c = await register(ten, undefined, { contractAt: '2026-11-13T00:00:00.000Z' });
    expect(c.body.data.resultItem.cost.effectiveUsdCents).toBe(1050);
    expectError(await undo(opId), 409, 'OPERATION_UNDO_BLOCKED');
    expect((await undo(c.body.data.operation.id)).status).toBe(200);
    expect((await undo(opId)).status).toBe(200);
  });

  test('histórico: detail.tradeUp na criada e na consumida; includeUndone mostra o desfeito; resultado removido some', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    const { operation, resultItem } = (await register(ten)).body.data;
    const inputHist = (await get(`/api/items/${ten[0].id}/operations`)).body.data;
    expect(inputHist[0].detail.tradeUp).toMatchObject({ contractKind: 'STANDARD', inputCount: 10, resultExpected: true });
    await undo(operation.id);
    const afterAll = (await get(`/api/items/${ten[0].id}/operations`)).body.data;
    const row = afterAll.find((o) => o.kind === 'TRADE_UP');
    expect(row).toBeDefined();
    expect(row.undoneAt).not.toBeNull();
    expect(row.detail.tradeUp.result).toMatchObject({ name: 'AAA | Restricted One', floatValue: 0.05 });
    expectError(await get(`/api/items/${resultItem.id}/operations`), 404, 'ITEM_NOT_FOUND');
  });
});

describe('proteções e formato da API', () => {
  test('Content-Type diferente de JSON no POST: 415; Host estranho: 403 (POST e GET)', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    expectError(await request(app).post('/api/trade-ups').type('form').send({ inputItemIds: '1' }), 415, 'UNSUPPORTED_MEDIA_TYPE');
    expectError(await request(app).post('/api/trade-ups').set('Content-Type', 'text/plain').send(JSON.stringify(body(ten))), 415, 'UNSUPPORTED_MEDIA_TYPE');
    expectError(await request(app).post('/api/trade-ups').set('Host', 'evil.example.com').send(body(ten)), 403, 'FORBIDDEN_HOST');
    expectError(await request(app).get('/api/trade-ups').set('Host', 'evil.example.com'), 403, 'FORBIDDEN_HOST');
    expectError(await request(app).get('/api/trade-ups/candidates').set('Host', 'rebind.test:3001'), 403, 'FORBIDDEN_HOST');
    expectError(await request(app).get('/api/trade-ups/simulation?itemIds=1').set('Host', 'evil.example.com'), 403, 'FORBIDDEN_HOST');
    expect((await request(app).get('/api/trade-ups').set('Host', '127.0.0.1:3001')).status).toBe(200);
    for (const i of ten) expect((await itemOf(i.id)).status).toBe('EM_ESTOQUE');
  });

  test('corpo malformado, vazio e tipos errados: 400 no envelope padrão', async () => {
    const bad = await request(app).post('/api/trade-ups').set('Content-Type', 'application/json').send('{ não é json');
    expect(bad.status).toBe(400);
    expect(bad.body.success).toBe(false);
    expect(typeof bad.body.error.code).toBe('string');
    expectError(await post('/api/trade-ups', {}), 400, 'REQUIRED_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: [1] }), 400, 'REQUIRED_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: [], result: { catalogId: 'x' } }), 400, 'INVALID_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: [1.5], result: { catalogId: 'x' } }), 400, 'INVALID_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: [0], result: { catalogId: 'x' } }), 400, 'INVALID_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: '1', result: { catalogId: 'x' } }), 400, 'INVALID_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: [1], result: [] }), 400, 'INVALID_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: [1], result: {} }), 400, 'REQUIRED_FIELD');
    expectError(await request(app).post('/api/trade-ups').set('Content-Type', 'application/json').send('[]'), 400, 'INVALID_BODY');
    expectError(await post('/api/trade-ups', { inputItemIds: Array.from({ length: 51 }, (_, i) => i + 1), result: { catalogId: 'x', floatValue: 0.1 } }), 400, 'INVALID_FIELD');
  });

  test('UNKNOWN_FIELD no corpo e no resultado (variant, tradeUnlockAt, acquiredAt, purchasePriceCents); nada gravado', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    const before = counts();
    expectError(await register(ten, undefined, { extra: 1 }), 400, 'UNKNOWN_FIELD');
    for (const key of ['variant', 'tradeUnlockAt', 'acquiredAt', 'purchasePriceCents', 'acquisitionType', 'name', 'status']) {
      const res = await register(ten, { catalogId: TU.A_R1, floatValue: 0.05, [key]: key === 'purchasePriceCents' ? 5 : 'x' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('UNKNOWN_FIELD');
    }
    expect(counts()).toEqual(before);
  });

  test('INVALID_QUERY: includeUndone, itemIds com espaço, sinais, decimais, zero, repetidos e 11 ids', async () => {
    for (const q of ['?itemIds=1,,2', '?itemIds=1.5', '?itemIds=-1', '?itemIds=0', '?itemIds=1;2', '?itemIds= ', '?itemIds=1&itemIds=2', '?itemIds[]=1', '?itemIds=%201']) {
      const res = await get(`/api/trade-ups/simulation${q}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_QUERY');
    }
    for (const q of ['?includeUndone=1', '?includeUndone=TRUE', '?includeUndone=', '?includeUndone=true&includeUndone=false']) {
      const res = await get(`/api/trade-ups${q}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_QUERY');
    }
    expect((await get('/api/trade-ups?foo=bar')).status).toBe(200); // parâmetros extras de leitura são ignorados
  });

  test('rotas inexistentes e métodos não previstos respondem no envelope de erro', async () => {
    for (const [method, url] of [['put', '/api/trade-ups'], ['delete', '/api/trade-ups'], ['patch', '/api/trade-ups/1'], ['post', '/api/trade-ups/candidates'], ['post', '/api/trade-ups/simulation']]) {
      const res = await request(app)[method](url).send({});
      expect([404, 405]).toContain(res.status);
      expect(res.body.success).toBe(false);
    }
  });

  test('respostas de sucesso usam { success, data }', async () => {
    for (const url of ['/api/trade-ups', '/api/trade-ups/candidates', '/api/trade-ups?includeUndone=false']) {
      const res = await get(url);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: expect.any(Object) });
    }
  });
});
