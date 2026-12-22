// Etapa 16 (D411 a D421): contrato de troca pela API: candidatas, simulação, registro, números, trade lock, pendurados, desfazer e proteções.
// Banco em memória; sem rede. O catálogo do contrato (raridades, coleções e caixas) vem de `tradeUpCatalog`.
const request = require('supertest');
const { freshDb, wonSkin } = require('../helpers/fixtures');
const { closeDb } = require('../../src/config/database');
const Item = require('../../src/models/Item');
const { TU, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { CAT, NOW, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const CONTRACT_AT = NOW.toISOString(); // 2026-11-19T15:00:00.000Z (o relógio fixo do app)

beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  seedTradeUpCatalog();
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const patch = (url, body) => request(app).patch(url).send(body);
const del = (url) => request(app).delete(url);
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const profit = async () => (await get('/api/profit/summary')).body.data;
const numbers = (p) => ({
  stock: p.stockUsdCents, real: p.realProfitUsdCents, platform: p.platformBalanceUsdCents, pending: p.pendingBalanceUsdCents,
  forSale: p.stockBreakdown.forSale.usdCents, offSale: p.stockBreakdown.offSale.usdCents, balances: p.balancesByStore.map((b) => [b.storeId, b.availableCents]),
});
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);

// Unidade do catálogo do contrato: 100 centavos, float 0,30 (dentro de todas as faixas usadas), variante normal.
const make = (catalogId, extra = {}) => createItemViaApi(app, purchaseBody({ catalogId, floatValue: 0.3, variant: 'NORMAL', purchasePriceCents: 100, ...extra }));
const makeMany = async (catalogId, count, extra = {}) => {
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(await make(catalogId, extra));
  return out;
};
const ids = (items) => items.map((i) => i.id);
const registerBody = (inputs, result = { catalogId: TU.A_R1, floatValue: 0.05 }, extra = {}) => ({ inputItemIds: ids(inputs), result, ...extra });
const register = (inputs, result, extra) => post('/api/trade-ups', registerBody(inputs, result, extra));
const simulate = (inputs, query = '') => get(`/api/trade-ups/simulation?itemIds=${ids(inputs).join(',')}${query}`);
const outcomeOf = (sim, catalogId) => sim.outcomes.find((o) => o.catalogIds.includes(catalogId));
const reasonOf = (res) => res.body.error.params.reason;

describe('simulação', () => {
  test('3 da coleção A (3 saídas) + 7 da B: A 30 %, B 70 %, cada saída de A com 10 % e float previsto', async () => {
    const inputs = [...(await makeMany(TU.A_MS1, 3)), ...(await makeMany(TU.B_MS, 7))];
    const res = await simulate(inputs);
    expect(res.status).toBe(200);
    const sim = res.body.data;
    expect(sim).toMatchObject({
      contractKind: 'STANDARD', requiredCount: 10, complete: true, rarity: 'Mil-Spec Grade', resultRarity: 'Restricted', stattrak: false,
      totalCostUsdCents: 1000, costEstimated: false, errors: [], warnings: [], hangingLost: [],
    });
    expect(sim.groups.map((g) => [g.id, g.inputCount, g.probability])).toEqual([['collection-b', 7, 0.7], ['collection-a', 3, 0.3]]);
    for (const id of [TU.A_R1, TU.A_R2, TU.A_R3]) expect(outcomeOf(sim, id).probability).toBe(0.1);
    expect(outcomeOf(sim, TU.B_R1).probability).toBeCloseTo(0.7, 12);
    expect(sim.outcomes.reduce((t, o) => t + o.probability, 0)).toBeCloseTo(1, 12);
    // Float previsto: 0,30 na faixa 0,00-0,50 -> 0,60; saída 0,00-0,08 -> 0,048 (Nova de Fábrica).
    expect(sim.averageNormalizedFloat).toBeCloseTo(0.6, 12);
    expect(outcomeOf(sim, TU.A_R1)).toMatchObject({ name: 'AAA | Restricted One', category: 'SKIN', rarity: 'Restricted', minFloat: 0, maxFloat: 0.08, predictedExterior: 'FN' });
    expect(outcomeOf(sim, TU.A_R1).predictedFloat).toBeCloseTo(0.048, 12);
    expect(outcomeOf(sim, TU.A_R2).predictedFloat).toBeCloseTo(0.6, 12);
    expect(outcomeOf(sim, TU.A_R3)).toMatchObject({ predictedExterior: 'WW' });
  });

  test('o número de saídas de B não muda a chance da coleção (30 % / 70 %)', async () => {
    const { addSkin, COL_B } = require('../helpers/tradeUpCatalog');
    for (let i = 2; i <= 5; i += 1) addSkin(`tu-b-r${i}`, `BBB | Restricted ${i}`, { rarity: 'Restricted', collections: [COL_B] });
    const inputs = [...(await makeMany(TU.A_MS1, 3)), ...(await makeMany(TU.B_MS, 7))];
    const sim = (await simulate(inputs)).body.data;
    const totalB = sim.outcomes.filter((o) => o.name.startsWith('BBB')).reduce((t, o) => t + o.probability, 0);
    expect(totalB).toBeCloseTo(0.7, 12);
    for (const id of [TU.A_R1, TU.A_R2, TU.A_R3]) expect(outcomeOf(sim, id).probability).toBe(0.1);
    expect(outcomeOf(sim, 'tu-b-r3').probability).toBeCloseTo(0.14, 12);
  });

  test('prévia parcial (menos entradas), erros de composição como dado (200) e validação da query', async () => {
    const inputs = await makeMany(TU.A_MS1, 4);
    const partial = (await simulate(inputs)).body.data;
    expect(partial).toMatchObject({ complete: false, requiredCount: 10, errors: [] });
    expect(partial.outcomes.reduce((t, o) => t + o.probability, 0)).toBeCloseTo(1, 12);

    const mixed = [...inputs, await make(TU.A_R1, { floatValue: 0.05 })];
    expect((await simulate(mixed)).body.data.errors).toEqual([{ reason: 'MIXED_RARITY' }]);

    for (const query of ['', '?itemIds=', '?itemIds=abc', '?itemIds=1,1', `?itemIds=${Array.from({ length: 11 }, (_, i) => i + 1).join(',')}`, `?itemIds=${inputs[0].id}&contractAt=ontem`]) {
      const res = await get(`/api/trade-ups/simulation${query}`);
      expect([400]).toContain(res.status);
    }
    expectError(await get('/api/trade-ups/simulation?itemIds=99999'), 404, 'ITEM_NOT_FOUND');
    expectError(await get(`/api/trade-ups/simulation?itemIds=${inputs[0].id}&contractAt=ontem`), 400, 'INVALID_DATE');
  });

  test('StatTrak filtra as saídas; Souvenir com normais dá resultado normal; Souvenir com StatTrak é recusado', async () => {
    const st = (await simulate(await makeMany(TU.A_MS1, 10, { variant: 'STATTRAK' }))).body.data;
    expect(st.stattrak).toBe(true);
    expect(st.outcomes.map((o) => o.catalogIds[0]).sort()).toEqual([TU.A_R1, TU.A_R2]); // A_R3 não tem StatTrak
    const souvenirMix = [...(await makeMany(TU.A_MS1, 5, { variant: 'SOUVENIR' })), ...(await makeMany(TU.A_MS2, 5))];
    const mixed = (await simulate(souvenirMix)).body.data;
    expect(mixed).toMatchObject({ errors: [], stattrak: false, complete: true });
    expect(mixed.outcomes).toHaveLength(3);
    const bad = [...(await makeMany(TU.A_MS1, 5, { variant: 'SOUVENIR' })), ...(await makeMany(TU.A_MS2, 5, { variant: 'STATTRAK' }))];
    expect((await simulate(bad)).body.data.errors).toEqual([{ reason: 'MIXED_STATTRAK' }]);
  });

  test('o grau máximo da coleção (coleção de mapa) não entra; Souvenir de mapa abaixo do máximo entra', async () => {
    const top = await makeMany(TU.M_R, 10, { variant: 'SOUVENIR' });
    expect((await simulate(top)).body.data.errors[0]).toMatchObject({ reason: 'NO_HIGHER_RARITY' });
    const ok = (await simulate(await makeMany(TU.M_MS, 10, { variant: 'SOUVENIR' }))).body.data;
    expect(ok).toMatchObject({ errors: [], stattrak: false });
    expect(ok.outcomes.map((o) => o.catalogIds[0])).toEqual([TU.M_R]);
  });

  test('contrato de 5 Covert: faca e luva da caixa; StatTrak só facas; fases agrupadas; pacote sem faca e Souvenir recusados', async () => {
    const normal = (await simulate(await makeMany(TU.A_CV, 5))).body.data;
    expect(normal).toMatchObject({ contractKind: 'COVERT_GOLD', requiredCount: 5, resultRarity: null, errors: [] });
    expect(normal.outcomes.map((o) => o.catalogIds[0]).sort()).toEqual([TU.GLOVE_A, TU.KNIFE_A1, TU.KNIFE_A2].sort());
    expect(outcomeOf(normal, TU.KNIFE_A1).probability).toBeCloseTo(1 / 3, 12);
    expect(outcomeOf(normal, TU.GLOVE_A)).toMatchObject({ category: 'LUVA', minFloat: 0.06, maxFloat: 0.8 });

    const st = (await simulate(await makeMany(TU.A_CV, 5, { variant: 'STATTRAK' }))).body.data;
    expect(st.stattrak).toBe(true);
    expect(st.outcomes.map((o) => o.category)).toEqual(['FACA', 'FACA']);

    const dop = (await simulate(await makeMany(TU.B_CV, 5))).body.data;
    expect(dop.outcomes).toHaveLength(2);
    expect(dop.outcomes.find((o) => o.name === '★ Karambit | Doppler')).toMatchObject({ catalogIds: [TU.DOP_P1, TU.DOP_P2], phases: ['Phase 1', 'Phase 2'] });
    expect(outcomeOf(dop, TU.DOP_P1).probability).toBeCloseTo(0.5, 12);

    expect((await simulate(await makeMany(TU.PKG_CV, 5))).body.data.errors[0]).toMatchObject({ reason: 'NO_KNIFE_CRATE' });
    expect((await simulate(await makeMany(TU.A_CV, 5, { variant: 'SOUVENIR' }))).body.data.errors[0]).toMatchObject({ reason: 'SOUVENIR_NOT_ALLOWED' });
    expect((await simulate(await makeMany(TU.A_CV, 6))).body.data.errors).toEqual([{ reason: 'COUNT', required: 5, given: 6 }]);
  });

  test('coleção sem a raridade seguinte: NO_HIGHER_RARITY para cada entrada, sem resultados', async () => {
    const sim = (await simulate(await makeMany(TU.A_CG, 10))).body.data;
    expect(sim.rarity).toBe('Consumer Grade');
    expect(sim.errors).toHaveLength(10);
    expect(sim.errors.every((e) => e.reason === 'NO_HIGHER_RARITY' && Number.isInteger(e.itemId))).toBe(true);
    expect(sim.outcomes).toEqual([]);
  });
});

describe('candidatas', () => {
  test('todas as SKIN em estoque, com o motivo das que não entram, e o aviso do catálogo sem coleções', async () => {
    const ok = await make(TU.A_MS1);
    const top = await make(TU.M_R, { variant: 'SOUVENIR' });
    const knife = await createItemViaApi(app, purchaseBody({ catalogId: TU.KNIFE_A1, floatValue: 0.05, purchasePriceCents: 500 }));
    const contraband = await make(TU.CONTRABAND);
    const covertPkg = await make(TU.PKG_CV);
    const covert = await make(TU.A_CV);
    const covertSouvenir = await make(TU.A_CV, { variant: 'SOUVENIR' });
    const legacy = Item.create(wonSkin({ name: 'Legacy AK' }), { now: NOW });
    const locked = await make(TU.A_MS1, { tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    await make(TU.A_MS2, { purchasePriceCents: 777 });
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));

    const data = (await get('/api/trade-ups/candidates')).body.data;
    expect(data.catalogHasCollections).toBe(true);
    const byId = new Map(data.units.map((u) => [u.id, u]));
    expect(byId.has(knife.id)).toBe(false); // só SKIN
    expect(byId.has(sticker.id)).toBe(false);
    expect(byId.get(ok.id)).toMatchObject({
      name: 'AAA | Mil-Spec One', catalogId: TU.A_MS1, rarity: 'Mil-Spec Grade', variant: 'NORMAL', floatValue: 0.3, exterior: 'FT', effectiveCostUsdCents: 100,
      costEstimated: false, tradeUnlockAt: null, saleState: 'FOR_SALE', hanging: null, eligible: true, reason: null,
      groups: [{ kind: 'COLLECTION', id: 'collection-a', name: 'The A Collection' }],
    });
    const reason = (item) => byId.get(item.id).reason;
    expect(reason(top)).toBe('NO_HIGHER_RARITY');
    expect(reason(contraband)).toBe('RARITY_NOT_ALLOWED');
    expect(reason(covertPkg)).toBe('NO_KNIFE_CRATE');
    expect(byId.get(covert.id)).toMatchObject({ eligible: true, reason: null });
    expect(reason(covertSouvenir)).toBe('SOUVENIR_NOT_ALLOWED');
    expect(reason({ id: legacy.id })).toBe('CATALOG_REQUIRED');
    expect(byId.get(locked.id)).toMatchObject({ eligible: false, reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    expect(data.units.find((u) => u.effectiveCostUsdCents === 777)).toMatchObject({ eligible: true });
  });

  test('catálogo sem coleções: nenhuma candidata e o aviso', async () => {
    freshDb();
    app = makeCatalogApp();
    await createItemViaApi(app, purchaseBody({ catalogId: CAT.AWP_DLORE }));
    const data = (await get('/api/trade-ups/candidates')).body.data;
    expect(data.catalogHasCollections).toBe(false);
    expect(data.units).toHaveLength(1);
    expect(data.units[0].eligible).toBe(false);
  });
});

describe('registro: efeitos e números', () => {
  test('10 entradas viram CONSUMIDO, a nova entra GERADO com a soma dos custos, sem trade lock; lucro real, estoque e saldos idênticos; desfazer devolve tudo', async () => {
    await post('/api/deposits', { storeId: storeId('CSFloat'), amountStoreCents: 100000, depositedAt: '2026-11-01T12:00:00.000Z' });
    const inputs = [];
    for (let i = 0; i < 10; i += 1) inputs.push(await make(TU.A_MS1, { purchasePriceCents: 100 + i * 10 })); // soma 1450
    const before = numbers(await profit());

    const res = await register(inputs, { catalogId: TU.A_R1, floatValue: 0.05, paintSeed: 321 }, { note: ' sorte ' });
    expect(res.status).toBe(201);
    const { operation, resultItem, consumedIds, warnings, hangingLost } = res.body.data;
    expect(operation).toMatchObject({ kind: 'TRADE_UP', outcome: 'TRANSFERRED', occurredAt: CONTRACT_AT, undoneAt: null, note: 'sorte' });
    expect(consumedIds).toEqual(ids(inputs));
    expect(warnings).toEqual([]);
    expect(hangingLost).toEqual([]);
    expect(resultItem).toMatchObject({
      name: 'AAA | Restricted One', catalogId: TU.A_R1, category: 'SKIN', variant: 'NORMAL', floatValue: 0.05, exterior: 'FN', paintSeed: 321,
      status: 'EM_ESTOQUE', acquisitionType: 'GERADO', purchaseStoreId: null, acquiredAt: CONTRACT_AT, tradeUnlockAt: null, saleState: 'FOR_SALE',
    });
    expect(resultItem.tradeLock.isLocked).toBe(false);
    expect(resultItem.cost).toMatchObject({ effectiveUsdCents: 1450, estimated: false });
    expect(resultItem.generatedFrom).toMatchObject({ operationId: operation.id, kind: 'TRADE_UP', occurredAt: CONTRACT_AT, inputCount: 10, container: null, keyName: null });
    expect(resultItem.aging).toMatchObject({ daysForSale: 0 });

    for (const input of inputs) {
      expect(await itemOf(input.id)).toMatchObject({
        status: 'CONSUMIDO', consumedAt: CONTRACT_AT, consumedIn: { operationId: operation.id, kind: 'TRADE_UP', targetItemId: resultItem.id, lost: false },
      });
    }
    // Números: o estoque sai pela soma e entra pela mesma soma; nada é pago.
    expect(numbers(await profit())).toEqual(before);

    // Lista de contratos e histórico.
    const list = (await get('/api/trade-ups')).body.data.contracts;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      operationId: operation.id, occurredAt: CONTRACT_AT, undoneAt: null, contractKind: 'STANDARD', costUsdCents: 1450, costEstimated: false,
      result: { id: resultItem.id, name: 'AAA | Restricted One', floatValue: 0.05, status: 'EM_ESTOQUE' }, canUndo: true, undoBlockedReason: null, resultExpected: true,
    });
    expect(list[0].resultProbability).toBeCloseTo(0.3333333, 5); // 1 de 3 saídas da coleção A
    expect(list[0].predictedFloat).toBeCloseTo(0.048, 12);
    expect(list[0].inputs).toHaveLength(10);
    expect(list[0].inputs.map((i) => i.id)).toEqual(ids(inputs).sort((a, b) => a - b));
    const history = (await get(`/api/items/${resultItem.id}/operations`)).body.data;
    expect(history[0]).toMatchObject({ kind: 'TRADE_UP', role: 'CREATED', undoable: true });
    expect(history[0].detail.tradeUp).toMatchObject({
      contractKind: 'STANDARD', stattrak: false, inputCount: 10, resultExpected: true, outcomeCount: 3, result: { id: resultItem.id, floatValue: 0.05 },
    });
    expect(history[0].detail.tradeUp.predictedFloat).toBeCloseTo(0.6 * 0.08, 12);
    const inputHistory = (await get(`/api/items/${inputs[0].id}/operations`)).body.data;
    expect(inputHistory[0]).toMatchObject({ kind: 'TRADE_UP', role: 'CONSUMED' });

    // Estatísticas por item: as entradas contam como consumidas.
    const stats = (await get('/api/items/stats?name=AAA%20%7C%20Mil-Spec%20One&category=SKIN&variant=NORMAL&exterior=FT')).body.data;
    expect(stats).toMatchObject({ unitCount: 0, consumedCount: 10 });

    // Desfazer: as entradas voltam como estavam, a nova some, números iguais.
    const undone = await undo(operation.id);
    expect(undone.status).toBe(200);
    expect(undone.body.data.operation.undoneAt).not.toBeNull();
    expect(undone.body.data.removedItemIds).toEqual([resultItem.id]);
    expect(undone.body.data.items.map((i) => i.id).sort((a, b) => a - b)).toEqual(ids(inputs).sort((a, b) => a - b));
    for (const input of inputs) expect(await itemOf(input.id)).toMatchObject({ status: 'EM_ESTOQUE', consumedAt: null, consumedIn: null });
    expectError(await get(`/api/items/${resultItem.id}`), 404, 'ITEM_NOT_FOUND');
    expect(numbers(await profit())).toEqual(before);
    const after = (await get('/api/trade-ups')).body.data.contracts;
    expect(after[0]).toMatchObject({
      undoneAt: expect.any(String), result: { id: null, name: 'AAA | Restricted One', floatValue: 0.05 }, costUsdCents: null, canUndo: false, undoBlockedReason: 'ALREADY_UNDONE',
    });
    expect((await get('/api/trade-ups?includeUndone=false')).body.data.contracts).toEqual([]);
    expectError(await undo(operation.id), 409, 'OPERATION_ALREADY_UNDONE');
    // Registrar de novo as mesmas entradas depois de desfazer.
    expect((await register(inputs)).status).toBe(201);
  });

  test('entradas GANHEI (custo 0), em BRL (estimado) e StatTrak: custo do resultado, variante derivada', async () => {
    const won = await makeMany(TU.A_MS1, 4, { acquisitionType: 'GANHEI', purchasePriceCents: undefined, purchaseStoreId: undefined });
    const brl = await makeMany(TU.A_MS1, 6, { purchaseStoreId: storeId('Steam'), purchasePriceCents: 550, fxRateAtPurchase: 5.5 }); // R$ 5,50 = US$ 1,00
    const res = await register([...won, ...brl]);
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem.cost).toMatchObject({ effectiveUsdCents: 600, estimated: true });

    const stat = await makeMany(TU.A_MS2, 10, { variant: 'STATTRAK' });
    const res2 = await register(stat, { catalogId: TU.A_R2, floatValue: 0.5 });
    expect(res2.status).toBe(201);
    expect(res2.body.data.resultItem).toMatchObject({ variant: 'STATTRAK', exterior: 'BS' });
    const souv = [...(await makeMany(TU.B_MS, 4, { variant: 'SOUVENIR' })), ...(await makeMany(TU.B_MS, 6))];
    const res3 = await register(souv, { catalogId: TU.B_R1, floatValue: 0.2 });
    expect(res3.status).toBe(201);
    expect(res3.body.data.resultItem.variant).toBe('NORMAL'); // nunca Souvenir
  });

  test('o resultado vai à venda mesmo com entradas no holding; o holding volta no desfazer; cards de estoque acompanham', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    await post(`/api/items/${inputs[0].id}/off-sale`);
    await post(`/api/items/${inputs[1].id}/off-sale`);
    const before = numbers(await profit());
    expect(before).toMatchObject({ forSale: 800, offSale: 200 });
    const res = await register(inputs);
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem.saleState).toBe('FOR_SALE');
    expect(numbers(await profit())).toMatchObject({ forSale: 1000, offSale: 0, stock: before.stock, real: before.real });
    await undo(res.body.data.operation.id);
    expect(numbers(await profit())).toEqual(before);
    expect(await itemOf(inputs[0].id)).toMatchObject({ saleState: 'OFF_SALE' });
  });

  test('vender a nova: lucro = líquido - soma; desfazer fica bloqueado até desfazer a venda', async () => {
    const inputs = await makeMany(TU.A_MS1, 10, { purchasePriceCents: 120 });
    const { operation, resultItem } = (await register(inputs)).body.data;
    const sale = await post(`/api/items/${resultItem.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 5000, soldAt: CONTRACT_AT });
    expect(sale.status).toBe(200);
    expect(sale.body.data.item.saleProfitUsdCents).toBe(sale.body.data.item.netReceivedCents - 1200);
    const blocked = await undo(operation.id);
    expectError(blocked, 409, 'OPERATION_UNDO_BLOCKED');
    expect(blocked.body.error.params).toMatchObject({ reason: 'TARGET_SOLD', itemId: resultItem.id });
    expect((await get('/api/trade-ups')).body.data.contracts[0]).toMatchObject({ canUndo: false, undoBlockedReason: 'TARGET_SOLD' });
    expect((await post(`/api/items/${resultItem.id}/unsell`)).status).toBe(200);
    expect((await undo(operation.id)).status).toBe(200);
  });

  test('contrato de 5 Covert: faca (e luva) como resultado, variante e fase', async () => {
    const inputs = await makeMany(TU.A_CV, 5, { purchasePriceCents: 300 });
    const res = await register(inputs, { catalogId: TU.KNIFE_A1, floatValue: 0.03 });
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem).toMatchObject({ category: 'FACA', name: '★ Karambit | Fade', variant: 'NORMAL', exterior: 'FN', acquisitionType: 'GERADO' });
    expect(res.body.data.resultItem.cost.effectiveUsdCents).toBe(1500);
    expect((await get('/api/trade-ups')).body.data.contracts[0]).toMatchObject({ contractKind: 'COVERT_GOLD' });

    const glove = await register(await makeMany(TU.A_CV, 5), { catalogId: TU.GLOVE_A, floatValue: 0.5 });
    expect(glove.status).toBe(201);
    expect(glove.body.data.resultItem).toMatchObject({ category: 'LUVA', variant: 'NORMAL' });

    const dop = await register(await makeMany(TU.B_CV, 5), { catalogId: TU.DOP_P2, floatValue: 0.01 });
    expect(dop.status).toBe(201);
    expect(dop.body.data.resultItem).toMatchObject({ name: '★ Karambit | Doppler', phase: 'Phase 2' });

    const stat = await register(await makeMany(TU.A_CV, 5, { variant: 'STATTRAK' }), { catalogId: TU.KNIFE_A2, floatValue: 0.04 });
    expect(stat.status).toBe(201);
    expect(stat.body.data.resultItem).toMatchObject({ category: 'FACA', variant: 'STATTRAK' });
  });
});

describe('registro: resultado informado', () => {
  test('fora da lista simulada (ou de outra raridade) pede confirmação; confirmada, grava sem chance', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    for (const catalogId of [TU.B_R1, TU.A_CL]) {
      const res = await register(inputs, { catalogId, floatValue: 0.05 });
      expectError(res, 409, 'TRADE_UP_RESULT_UNEXPECTED');
      expect(res.body.error.params).toEqual({ catalogId });
    }
    expect((await itemOf(inputs[0].id)).status).toBe('EM_ESTOQUE'); // nada foi gravado
    expect((await get('/api/trade-ups')).body.data.contracts).toEqual([]);
    const res = await register(inputs, { catalogId: TU.B_R1, floatValue: 0.05 }, { confirmUnexpectedResult: true });
    expect(res.status).toBe(201);
    const contract = (await get('/api/trade-ups')).body.data.contracts[0];
    expect(contract).toMatchObject({ resultExpected: false, resultProbability: null });
    expect(contract.predictedFloat).toBeCloseTo(0.6, 12);
  });

  test('categoria impossível (TRADE_UP_RESULT_INVALID), float obrigatório, faixa do catálogo e catálogo inexistente', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    expectError(await register(inputs, { catalogId: TU.KNIFE_A1, floatValue: 0.05 }, { confirmUnexpectedResult: true }), 422, 'TRADE_UP_RESULT_INVALID');
    expectError(await register(inputs, { catalogId: CAT.STICKER_TITAN, floatValue: 0.05 }, { confirmUnexpectedResult: true }), 422, 'TRADE_UP_RESULT_INVALID');
    expectError(await register(inputs, { catalogId: TU.A_R1 }), 422, 'FLOAT_REQUIRED', { field: 'result.floatValue' });
    expectError(await register(inputs, { catalogId: TU.A_R1, floatValue: null }), 422, 'FLOAT_REQUIRED');
    expectError(await register(inputs, { catalogId: TU.A_R1, floatValue: 0.5 }), 400, 'FLOAT_OUT_OF_RANGE');
    expectError(await register(inputs, { catalogId: TU.A_R1, floatValue: 0.081 }), 400, 'FLOAT_OUT_OF_RANGE');
    expectError(await register(inputs, { catalogId: 'nao-existe', floatValue: 0.05 }), 400, 'CATALOG_ITEM_NOT_FOUND');
    expect((await itemOf(inputs[0].id)).status).toBe('EM_ESTOQUE');
    const gold = await makeMany(TU.A_CV, 5);
    expectError(await register(gold, { catalogId: TU.A_R1, floatValue: 0.05 }, { confirmUnexpectedResult: true }), 422, 'TRADE_UP_RESULT_INVALID');
    const stat = await makeMany(TU.A_CV, 5, { variant: 'STATTRAK' });
    expectError(await register(stat, { catalogId: TU.GLOVE_A, floatValue: 0.5 }, { confirmUnexpectedResult: true }), 422, 'TRADE_UP_RESULT_INVALID'); // luva nunca é StatTrak
  });

  test('float nos limites da faixa é aceito (0 e 0,08)', async () => {
    expect((await register(await makeMany(TU.A_MS1, 10), { catalogId: TU.A_R1, floatValue: 0 })).status).toBe(201);
    expect((await register(await makeMany(TU.A_MS1, 10), { catalogId: TU.A_R1, floatValue: 0.08 })).status).toBe(201);
  });

  test('forma do corpo: campos desconhecidos, tradeUnlockAt e variante no resultado, JSON obrigatório', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    expectError(await post('/api/trade-ups', { ...registerBody(inputs), extra: 1 }), 400, 'UNKNOWN_FIELD');
    expectError(await register(inputs, { catalogId: TU.A_R1, floatValue: 0.05, tradeUnlockAt: '2026-12-01T00:00:00.000Z' }), 400, 'UNKNOWN_FIELD', { field: 'tradeUnlockAt' });
    expectError(await register(inputs, { catalogId: TU.A_R1, floatValue: 0.05, variant: 'STATTRAK' }), 400, 'UNKNOWN_FIELD', { field: 'variant' });
    expectError(await register(inputs, { floatValue: 0.05 }), 400, 'REQUIRED_FIELD');
    expectError(await post('/api/trade-ups', { result: { catalogId: TU.A_R1 } }), 400, 'REQUIRED_FIELD', { field: 'inputItemIds' });
    expectError(await post('/api/trade-ups', { inputItemIds: [], result: { catalogId: TU.A_R1 } }), 400, 'INVALID_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: ['a'], result: { catalogId: TU.A_R1 } }), 400, 'INVALID_FIELD');
    expectError(await post('/api/trade-ups', { inputItemIds: ids(inputs), result: { catalogId: TU.A_R1, floatValue: 0.05 }, confirmUnexpectedResult: 'sim' }), 400, 'INVALID_FIELD');
    expectError(await register(inputs, { catalogId: TU.A_R1, floatValue: 0.05 }, { note: 'x'.repeat(501) }), 422, 'FIELD_TOO_LONG', { field: 'note' });
    const plain = await request(app).post('/api/trade-ups').type('text/plain').send('x');
    expectError(plain, 415, 'UNSUPPORTED_MEDIA_TYPE');
    const other = await request(app).get('/api/trade-ups/candidates').set('Host', 'evil.example.com');
    expect(other.status).toBeGreaterThanOrEqual(400);
    expect((await itemOf(inputs[0].id)).status).toBe('EM_ESTOQUE');
  });

  test('o item novo aceita pattern, link e asset; link inválido é recusado', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    expectError(await register(inputs, { catalogId: TU.A_R1, floatValue: 0.05, inspectLink: 'ftp://x' }), 400, 'INVALID_FIELD');
    const res = await register(inputs, { catalogId: TU.A_R1, floatValue: 0.05, inspectLink: 'steam://rungame/730/1/+csgo_econ_action_preview%20A', assetId: '9988' });
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem).toMatchObject({ inspectLink: 'steam://rungame/730/1/+csgo_econ_action_preview%20A', assetId: '9988' });
  });
});

describe('registro: regras de composição e estado das entradas', () => {
  test('quantidade, raridades, StatTrak, Souvenir, categoria, catálogo e coleção', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    const run = async (inputs) => { const res = await register(inputs); expectError(res, 422, 'TRADE_UP_NOT_ALLOWED'); return res.body.error.params; };
    expect(await run(ten.slice(0, 9))).toMatchObject({ reason: 'COUNT', required: 10, given: 9 });
    expect(await run([...ten, await make(TU.A_MS2)])).toMatchObject({ reason: 'COUNT', required: 10, given: 11 });
    expect(await run([...ten.slice(0, 9), await make(TU.A_R1, { floatValue: 0.05 })])).toEqual({ reason: 'MIXED_RARITY' });
    expect(await run([...ten.slice(0, 9), await make(TU.A_MS1, { variant: 'STATTRAK' })])).toEqual({ reason: 'MIXED_STATTRAK' });
    const knife = await createItemViaApi(app, purchaseBody({ catalogId: TU.KNIFE_A1, floatValue: 0.05 }));
    expect(await run([...ten.slice(0, 9), knife])).toMatchObject({ reason: 'CATEGORY_NOT_ALLOWED', itemId: knife.id });
    const legacy = Item.create(wonSkin({ name: 'Legacy AK' }), { now: NOW });
    expect(await run([...ten.slice(0, 9), legacy])).toMatchObject({ reason: 'CATALOG_REQUIRED', itemId: legacy.id });
    const contraband = await make(TU.CONTRABAND);
    expect(await run([contraband, ...ten.slice(0, 9)])).toMatchObject({ reason: 'RARITY_NOT_ALLOWED', itemId: contraband.id });
    const top = await makeMany(TU.M_R, 10);
    expect(await run(top)).toMatchObject({ reason: 'NO_HIGHER_RARITY' });
    const gold = await makeMany(TU.A_CV, 5);
    expect(await run([...gold.slice(0, 4), await make(TU.A_CV, { variant: 'SOUVENIR' })])).toMatchObject({ reason: 'SOUVENIR_NOT_ALLOWED' });
    expect(await run(await makeMany(TU.PKG_CV, 5))).toMatchObject({ reason: 'NO_KNIFE_CRATE' });
    expect(await run(await makeMany(TU.A_CV, 10))).toMatchObject({ reason: 'COUNT', required: 5, given: 10 });
    expect(await run([ten[0], ten[0], ...ten.slice(2)])).toEqual({ reason: 'DUPLICATE_INPUT', itemId: ten[0].id });
    for (const item of ten) expect((await itemOf(item.id)).status).toBe('EM_ESTOQUE');
    expect((await get('/api/trade-ups')).body.data.contracts).toEqual([]);
  });

  test('entrada inexistente, vendida ou já consumida', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    expectError(await post('/api/trade-ups', { inputItemIds: [...ids(ten).slice(0, 9), 99999], result: { catalogId: TU.A_R1, floatValue: 0.05 } }), 404, 'ITEM_NOT_FOUND');
    await post(`/api/items/${ten[0].id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: CONTRACT_AT });
    expectError(await register(ten), 409, 'ITEM_NOT_IN_STOCK');
    await post(`/api/items/${ten[0].id}/unsell`);
    expect((await register(ten)).status).toBe(201);
    expectError(await register(ten), 409, 'ITEM_CONSUMED');
  });

  test('data do contrato: futura, antes da aquisição, antes de operação da entrada e igual ao limite', async () => {
    const ten = await makeMany(TU.A_MS1, 10); // adquiridas em 2026-11-10T12:00Z
    const dated = (contractAt) => register(ten, undefined, { contractAt });
    expectError(await dated('2026-11-25T12:00:00.000Z'), 422, 'OPERATION_DATE_INVALID', { field: 'contractAt', params: { reason: 'FUTURE' } });
    const early = await dated('2026-11-09T12:00:00.000Z');
    expectError(early, 422, 'OPERATION_DATE_INVALID', { field: 'contractAt' });
    expect(early.body.error.params).toMatchObject({ reason: 'BEFORE_SOURCE_ACQUIRED', acquiredAt: '2026-11-10T12:00:00.000Z' });
    expectError(await dated('hoje'), 400, 'INVALID_DATE');
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    await post(`/api/items/${ten[3].id}/apply-component`, { sourceItemId: sticker.id, appliedAt: '2026-11-15T12:00:00.000Z' });
    const beforeOp = await dated('2026-11-12T12:00:00.000Z');
    expectError(beforeOp, 422, 'OPERATION_DATE_INVALID');
    expect(beforeOp.body.error.params).toMatchObject({ reason: 'BEFORE_LAST_OPERATION', occurredAt: '2026-11-15T12:00:00.000Z' });
    const exact = await dated('2026-11-15T12:00:00.000Z');
    expect(exact.status).toBe(201);
    expect(exact.body.data.resultItem.acquiredAt).toBe('2026-11-15T12:00:00.000Z');
    expect(exact.body.data.operation.occurredAt).toBe('2026-11-15T12:00:00.000Z');
    // Custo com o sticker aplicado do estoque: entra pelo custo efetivo da arma (1000 + 50).
    expect(exact.body.data.resultItem.cost.effectiveUsdCents).toBe(1050);
  });

  test('a data de contrato igual à aquisição da entrada é aceita', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    const res = await register(ten, undefined, { contractAt: '2026-11-10T12:00:00.000Z' });
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem.aging.agingBucket).toBeDefined();
  });
});

describe('trade lock das entradas (E16-Q7, E16-Q11)', () => {
  const lockedAt = (iso, ten) => patch(`/api/items/${ten[0].id}`, { tradeUnlockAt: iso });

  test('entrada em trade lock é recusada na simulação, no registro e nas candidatas; liberar a data corrige', async () => {
    const ten = await makeMany(TU.A_MS1, 9);
    const locked = await make(TU.A_MS1, { tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    const inputs = [...ten, locked];
    const sim = (await simulate(inputs)).body.data;
    expect(sim.errors).toEqual([{ reason: 'INPUT_TRADE_LOCKED', itemId: locked.id, tradeUnlockAt: '2026-11-25T12:00:00.000Z' }]);
    expect(sim.outcomes).toEqual([]);
    const res = await register(inputs);
    expectError(res, 422, 'TRADE_UP_NOT_ALLOWED');
    expect(res.body.error.params).toEqual({ reason: 'INPUT_TRADE_LOCKED', itemId: locked.id, tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    expect((await itemOf(locked.id)).status).toBe('EM_ESTOQUE');
    expect((await get('/api/trade-ups/candidates')).body.data.units.find((u) => u.id === locked.id)).toMatchObject({
      eligible: false, reason: 'INPUT_TRADE_LOCKED', tradeUnlockAt: '2026-11-25T12:00:00.000Z',
    });
    // A simulação pode avaliar numa data futura: o bloqueio já terá acabado.
    expect((await simulate(inputs, '&contractAt=2026-11-26T12:00:00.000Z')).body.data.errors).toEqual([]);
    // Corrigir a data pela edição normal do item basta.
    expect((await patch(`/api/items/${locked.id}`, { tradeUnlockAt: '2026-11-18T12:00:00.000Z' })).status).toBe(200);
    expect((await register(inputs)).status).toBe(201);
  });

  test('liberação exatamente na data do contrato é aceita; 1 ms depois é recusada; nulo é aceito', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    expect((await lockedAt(CONTRACT_AT, ten)).status).toBe(200);
    expect((await simulate(ten)).body.data.errors).toEqual([]);
    expect((await lockedAt('2026-11-19T15:00:00.001Z', ten)).status).toBe(200);
    const sim = (await simulate(ten)).body.data;
    expect(sim.errors).toEqual([{ reason: 'INPUT_TRADE_LOCKED', itemId: ten[0].id, tradeUnlockAt: '2026-11-19T15:00:00.001Z' }]);
    expectError(await register(ten), 422, 'TRADE_UP_NOT_ALLOWED');
    expect((await lockedAt(null, ten)).status).toBe(200);
    expect((await register(ten)).status).toBe(201);
  });

  test('contrato com data passada usa a data do contrato, não hoje', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    // Liberou em 15/11: já liberada hoje (19/11), mas ainda bloqueada num contrato de 12/11.
    await lockedAt('2026-11-15T12:00:00.000Z', ten);
    const past = await register(ten, undefined, { contractAt: '2026-11-12T12:00:00.000Z' });
    expectError(past, 422, 'TRADE_UP_NOT_ALLOWED');
    expect(past.body.error.params).toMatchObject({ reason: 'INPUT_TRADE_LOCKED', itemId: ten[0].id });
    expect((await simulate(ten, '&contractAt=2026-11-12T12:00:00.000Z')).body.data.errors).toHaveLength(1);
    // Liberou em 11/11: aceita no contrato de 12/11.
    await lockedAt('2026-11-11T12:00:00.000Z', ten);
    const ok = await register(ten, undefined, { contractAt: '2026-11-12T12:00:00.000Z' });
    expect(ok.status).toBe(201);
    expect(ok.body.data.resultItem).toMatchObject({ tradeUnlockAt: null, acquiredAt: '2026-11-12T12:00:00.000Z' });
  });

  test('o resultado sai sem trade lock, com giro desde a data do contrato; desfazer devolve o trade lock das entradas intacto', async () => {
    const ten = await makeMany(TU.A_MS1, 10);
    await lockedAt('2026-11-12T12:00:00.000Z', ten);
    const res = await register(ten, undefined, { contractAt: '2026-11-15T12:00:00.000Z' });
    expect(res.status).toBe(201);
    const item = res.body.data.resultItem;
    expect(item.tradeUnlockAt).toBeNull();
    expect(item.tradeLock.isLocked).toBe(false);
    expect(item.aging).toMatchObject({ daysForSale: 4 });
    await undo(res.body.data.operation.id);
    expect((await itemOf(ten[0].id)).tradeUnlockAt).toBe('2026-11-12T12:00:00.000Z');
  });
});

describe('chaveiros e Sticker Slabs pendurados (E16-Q6)', () => {
  const charmOf = (extra = {}) => ({ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 7, ...extra });

  test('arma com chaveiro que veio junto é aceita, o aviso lista o pendurado e o custo (já na arma) vai inteiro para o resultado', async () => {
    const withCharm = await make(TU.A_MS1, { purchasePriceCents: 300, components: [charmOf()] });
    const inputs = [withCharm, ...(await makeMany(TU.A_MS1, 9))];
    const sim = (await simulate(inputs)).body.data;
    expect(sim.errors).toEqual([]);
    expect(sim.hangingLost).toEqual([{ itemId: withCharm.id, itemName: 'AAA | Mil-Spec One', kind: 'CHARM', name: "Charm | Lil' Ava" }]);
    expect(sim.warnings).toContainEqual({ type: 'HANGING_COMPONENT_LOST', itemIds: [withCharm.id] });
    expect((await get('/api/trade-ups/candidates')).body.data.units.find((u) => u.id === withCharm.id).hanging).toEqual({ kind: 'CHARM', name: "Charm | Lil' Ava" });
    const res = await register(inputs);
    expect(res.status).toBe(201);
    expect(res.body.data.hangingLost).toEqual(sim.hangingLost);
    expect(res.body.data.warnings).toEqual([{ type: 'HANGING_COMPONENT_LOST', itemIds: [withCharm.id] }]);
    expect(res.body.data.resultItem.cost.effectiveUsdCents).toBe(1200);
    expect(res.body.data.resultItem.components).toEqual([]); // o item sai do contrato sem componentes
    // Desfazer devolve a arma com o chaveiro no registro.
    await undo(res.body.data.operation.id);
    expect((await itemOf(withCharm.id)).components.map((c) => c.kind)).toEqual(['CHARM']);
  });

  test('chaveiro e Sticker Slab aplicados do estoque: custo efetivo inteiro no resultado; a unidade aplicada continua consumida', async () => {
    const weapons = await makeMany(TU.A_MS1, 10);
    const charm = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CHARM_LIL_AVA, purchasePriceCents: 30 }));
    const slabBody = purchaseBody({ category: 'OUTRO', name: 'Sticker Slab | Titan | Katowice 2014', catalogId: undefined, purchasePriceCents: 70 });
    const slab = await createItemViaApi(app, slabBody);
    await post(`/api/items/${weapons[0].id}/apply-component`, { sourceItemId: charm.id, appliedAt: '2026-11-15T12:00:00.000Z', pattern: 7 });
    await post(`/api/items/${weapons[1].id}/apply-component`, { sourceItemId: slab.id, appliedAt: '2026-11-15T12:00:00.000Z' });
    const sim = (await simulate(weapons)).body.data;
    expect(sim.totalCostUsdCents).toBe(1100);
    expect(sim.hangingLost.map((h) => [h.itemId, h.kind])).toEqual([[weapons[0].id, 'CHARM'], [weapons[1].id, 'STICKER_SLAB']]);
    const before = numbers(await profit());
    const res = await register(weapons);
    expect(res.status).toBe(201);
    expect(res.body.data.resultItem.cost.effectiveUsdCents).toBe(1100);
    expect(numbers(await profit())).toEqual(before);
    expect(await itemOf(charm.id)).toMatchObject({ status: 'CONSUMIDO' });
    expect(await itemOf(slab.id)).toMatchObject({ status: 'CONSUMIDO' });
    // Enquanto o contrato está ativo, desfazer a aplicação anterior fica bloqueado (a mais recente é o contrato).
    const blocked = await undo((await itemOf(charm.id)).consumedIn.operationId);
    expectError(blocked, 409, 'OPERATION_UNDO_BLOCKED');
    expect(blocked.body.error.params.reason).toBe('NOT_LATEST');
    await undo(res.body.data.operation.id);
    expect((await undo((await itemOf(charm.id)).consumedIn.operationId)).status).toBe(200);
  });

  test('"Separar" antes do contrato tira o pendurado do aviso e o custo dele não entra no resultado', async () => {
    const withCharm = await make(TU.A_MS1, { purchasePriceCents: 400, components: [charmOf()] });
    const inputs = [withCharm, ...(await makeMany(TU.A_MS1, 9))];
    const component = (await itemOf(withCharm.id)).components[0];
    const detach = await post(`/api/items/${withCharm.id}/components/${component.id}/detach`, { detachedAt: '2026-11-15T12:00:00.000Z', hangingShareBp: 2500 });
    expect(detach.status).toBe(201);
    const sim = (await simulate(inputs)).body.data;
    expect(sim.hangingLost).toEqual([]);
    expect(sim.warnings.some((w) => w.type === 'HANGING_COMPONENT_LOST')).toBe(false);
    expect(sim.totalCostUsdCents).toBe(300 + 900); // a arma ficou com 75 % de 400
    const res = await register(inputs);
    expect(res.status).toBe(201);
    expect(res.body.data.warnings).toEqual([]);
    expect(res.body.data.resultItem.cost.effectiveUsdCents).toBe(1200);
    expect(await itemOf(detach.body.data.detachedItem.id)).toMatchObject({ status: 'EM_ESTOQUE' }); // o separado continua no estoque
  });

  test('contrato sem nenhum pendurado não traz o aviso', async () => {
    const res = await register(await makeMany(TU.A_MS1, 10));
    expect(res.body.data.warnings).toEqual([]);
    expect(res.body.data.hangingLost).toEqual([]);
  });
});

describe('proteções da unidade gerada e das consumidas', () => {
  test('resultado: variante, tipo, loja, data e custo travados; float e pattern editáveis; não exclui; entradas consumidas não se editam, vendem nem excluem', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    const { operation, resultItem } = (await register(inputs)).body.data;
    expectError(await patch(`/api/items/${resultItem.id}`, { variant: 'STATTRAK' }), 409, 'GENERATED_FIELD_LOCKED', { field: 'variant' });
    expectError(await patch(`/api/items/${resultItem.id}`, { acquisitionType: 'COMPRA' }), 409, 'GENERATED_FIELD_LOCKED');
    expectError(await patch(`/api/items/${resultItem.id}`, { acquiredAt: '2026-11-12T12:00:00.000Z' }), 409, 'GENERATED_FIELD_LOCKED');
    expectError(await patch(`/api/items/${resultItem.id}`, { purchaseStoreId: storeId('CSFloat') }), 409, 'GENERATED_FIELD_LOCKED');
    expectError(await patch(`/api/items/${resultItem.id}`, { purchasePriceCents: 5 }), 422, 'GENERATED_COST_NOT_ALLOWED');
    expect((await patch(`/api/items/${resultItem.id}`, { variant: 'NORMAL', floatValue: 0.06, paintSeed: 9 })).status).toBe(200); // mesma variante não trava
    expectError(await del(`/api/items/${resultItem.id}`), 409, 'ITEM_IN_OPERATION');
    expectError(await del(`/api/items/${inputs[0].id}`), 409, 'ITEM_IN_OPERATION');
    expectError(await patch(`/api/items/${inputs[0].id}`, { floatValue: 0.2 }), 409, 'ITEM_CONSUMED');
    expectError(await post(`/api/items/${inputs[0].id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: CONTRACT_AT }), 409, 'ITEM_CONSUMED');
    expectError(await post(`/api/items/${inputs[0].id}/off-sale`), 409, 'ITEM_CONSUMED');
    // Depois de desfazer, a edição volta ao normal.
    await undo(operation.id);
    expect((await patch(`/api/items/${inputs[0].id}`, { floatValue: 0.2 })).status).toBe(200);
  });

  test('desfazer com operação posterior do resultado (aplicar sticker) é bloqueado (NOT_LATEST)', async () => {
    const inputs = await makeMany(TU.A_MS1, 10);
    const { operation, resultItem } = (await register(inputs)).body.data;
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    expect((await post(`/api/items/${resultItem.id}/apply-component`, { sourceItemId: sticker.id, appliedAt: CONTRACT_AT })).status).toBe(201);
    const blocked = await undo(operation.id);
    expectError(blocked, 409, 'OPERATION_UNDO_BLOCKED');
    expect(blocked.body.error.params.reason).toBe('NOT_LATEST');
  });

  test('a lista de contratos vem do mais recente ao mais antigo e a rota aceita só os parâmetros previstos', async () => {
    const first = (await register(await makeMany(TU.A_MS1, 10))).body.data.operation.id;
    const second = (await register(await makeMany(TU.B_MS, 10), { catalogId: TU.B_R1, floatValue: 0.3 })).body.data.operation.id;
    expect((await get('/api/trade-ups')).body.data.contracts.map((c) => c.operationId)).toEqual([second, first]);
    expectError(await get('/api/trade-ups?includeUndone=talvez'), 400, 'INVALID_QUERY');
    expect((await get('/api/trade-ups?includeUndone=true')).body.data.contracts).toHaveLength(2);
  });
});
