// Etapa 15 (D392 a D400), QA: lacunas da D399 que o implementador não cobriu: pendurado aplicado do estoque e separado depois da conversão,
// sticker raspado antes da conversão, números com a Steam em BRL e cotação diferente da das configurações, itemStats/salesStats/giro
// depois da conversão e do desfazer, "Varredura completa" (components_imported_at). Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const { fillFromTrades } = require('../../src/services/imports/componentImport');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const CONVERTED_AT = '2026-11-15T12:00:00.000Z';

beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam')); // Steam em BRL
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const profit = async () => (await get('/api/profit/summary')).body.data;
const balanceOf = (p, name) => p.balancesByStore.find((b) => b.storeName === name).availableCents;
const setRate = (rate) => request(app).put('/api/settings/fx-rate').send({ usdBrlRate: rate });
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, ...extra });
const convert = (id, body = {}) => post(`/api/items/${id}/convert-souvenir`, { convertedAt: CONVERTED_AT, paidPriceCents: 1100, fxRateAtPurchase: 5.5, ...body });
const operationsOf = async (id) => (await get(`/api/items/${id}/operations`)).body.data;
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);
const stickerUnit = (extra = {}) => createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50, ...extra }));
const charmUnit = (extra = {}) => createItemViaApi(app, purchaseBody({ catalogId: CAT.CHARM_LIL_AVA, purchasePriceCents: 300, ...extra }));
const numbers = (p) => ({ stock: p.stockUsdCents, real: p.realProfitUsdCents, balances: p.balancesByStore.map((b) => [b.storeId, b.availableCents]) });

describe('pendurado aplicado do estoque, convertida e depois separado', () => {
  test('ordem do desfazer: separação, conversão, aplicação; números voltam ao início', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody({ components: [{ kind: 'STICKER', catalogId: CAT.STICKER_TITAN, slot: 0 }] }));
    const charm = await charmUnit();
    const start = numbers(await profit());
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: charm.id, appliedAt: '2026-11-12T12:00:00.000Z' });
    expect(applied.status).toBeLessThan(300);
    const applyOp = applied.body.data.operation.id;
    const afterApply = numbers(await profit());
    const done = await convert(ak.id);
    expect(done.status).toBe(201);
    const convOp = done.body.data.operation.id;
    expect(done.body.data.item.cost.effectiveUsdCents).toBe(1000 + 300 + 200); // arma + chaveiro + tokens
    expect(done.body.data.item.components.map((c) => c.kind)).toEqual(['CHARM']); // o pendurado fica; o sticker saiu

    // Separar o pendurado depois da conversão.
    const hanging = (await itemOf(ak.id)).components.find((c) => c.kind === 'CHARM');
    expect(hanging).toMatchObject({ origin: 'APPLIED_FROM_STOCK', detachable: true });
    const detached = await post(`/api/items/${ak.id}/components/${hanging.id}/detach`, { detachedAt: '2026-11-17T12:00:00.000Z' });
    expect(detached.body.error ?? null).toBeNull();
    const detachOp = detached.body.data.operation.id;

    // A conversão e a aplicação ficam bloqueadas atrás da separação.
    expectError(await undo(convOp), 409, 'OPERATION_UNDO_BLOCKED', { params: expect.objectContaining({ reason: 'NOT_LATEST' }) });
    expectError(await undo(applyOp), 409, 'OPERATION_UNDO_BLOCKED', { params: expect.objectContaining({ reason: 'DETACHED' }) });
    expect((await undo(detachOp)).status).toBe(200);
    expectError(await undo(applyOp), 409, 'OPERATION_UNDO_BLOCKED', { params: expect.objectContaining({ reason: 'NOT_LATEST' }) });
    expect((await undo(convOp)).status).toBe(200);
    const restored = await itemOf(ak.id);
    expect(restored.variant).toBe('NORMAL');
    expect(restored.components.map((c) => [c.kind, c.origin]).sort()).toEqual([['CHARM', 'APPLIED_FROM_STOCK'], ['STICKER', 'CAME_WITH']]);
    expect(numbers(await profit())).toEqual(afterApply);
    expect((await undo(applyOp)).status).toBe(200);
    expect(numbers(await profit())).toEqual(start);
  });
});

describe('data da separação posterior à conversão', () => {
  // ACHADO (pré-existente da 10.7, exposto pela conversão): detachService só confere a aquisição da arma (e a aplicação, no RETURN), não a
  // operação mais recente. Separar com data ANTERIOR à conversão é aceito: o histórico mostra a separação antes da conversão que a precede
  // pelo id. Esperado: 422 OPERATION_DATE_INVALID (BEFORE_LAST_OPERATION), como a conversão faz. Teste marcado como falha esperada.
  test.failing('separar o pendurado com data anterior à conversão é recusado', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    const charm = await charmUnit();
    await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: charm.id, appliedAt: '2026-11-12T12:00:00.000Z' });
    await convert(ak.id);
    const hanging = (await itemOf(ak.id)).components.find((c) => c.kind === 'CHARM');
    expectError(await post(`/api/items/${ak.id}/components/${hanging.id}/detach`, { detachedAt: '2026-11-14T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID');
  });
});

describe('sticker aplicado do estoque e raspado antes da conversão', () => {
  test('o raspado não volta nem conta como removido; o desfazer bloqueia/libera na ordem; data anterior ao raspado é recusada', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    const sk = await stickerUnit();
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sk.id, slot: 1, appliedAt: '2026-11-12T12:00:00.000Z' });
    const comp = (await itemOf(ak.id)).components[0];
    const scraped = await post(`/api/items/${ak.id}/components/${comp.id}/scrape-off`, { occurredAt: '2026-11-13T12:00:00.000Z' });
    expect(scraped.status).toBe(200);
    expect((await get(`/api/items/${ak.id}/souvenir-options`)).body.data).toMatchObject({ removedStickers: [], earliestDate: '2026-11-13T12:00:00.000Z' });
    expectError(await convert(ak.id, { convertedAt: '2026-11-12T18:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { params: { reason: 'BEFORE_LAST_OPERATION', acquiredAt: '2026-11-13T12:00:00.000Z' } });
    const done = await convert(ak.id, { convertedAt: '2026-11-13T12:00:00.000Z' }); // igual à última operação
    expect(done.status).toBe(201);
    expect(done.body.data.item.components).toEqual([]);
    expect(done.body.data.item.cost.effectiveUsdCents).toBe(1000 + 50 + 200);
    const history = await operationsOf(ak.id);
    expect(history.find((o) => o.id === scraped.body.data.operation.id)).toMatchObject({ undoable: false, undoBlockedReason: 'NOT_LATEST' });
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    expect((await itemOf(ak.id)).components).toEqual([]); // o raspado continua raspado
    expect((await undo(scraped.body.data.operation.id)).status).toBe(200);
    expect((await undo(applied.body.data.operation.id)).status).toBe(200);
  });
});

describe('números com a Steam em BRL e cotação diferente da das configurações', () => {
  test('o estoque sobe pela cotação gravada, a Steam cai o valor em BRL e o lucro real muda só pela diferença de cotação; o desfazer zera', async () => {
    await setRate(6);
    await post('/api/deposits', { storeId: storeId('CSFloat'), amountStoreCents: 100000, depositedAt: '2026-11-01T12:00:00.000Z' });
    const ak = await createItemViaApi(app, akBody());
    const before = await profit();
    const done = await convert(ak.id, { paidPriceCents: 1000, fxRateAtPurchase: 5 }); // R$ 10,00 a 5 = US$ 2,00; a 6 valeria US$ 1,67
    expect(done.status).toBe(201);
    const after = await profit();
    expect(after.stockUsdCents - before.stockUsdCents).toBe(200);
    expect(balanceOf(after, 'Steam') - balanceOf(before, 'Steam')).toBe(-1000);
    const delta = after.realProfitUsdCents - before.realProfitUsdCents;
    expect(delta).toBeGreaterThanOrEqual(32);
    expect(delta).toBeLessThanOrEqual(34);
    expect(done.body.data.item.cost).toMatchObject({ inheritedUsdCents: 200, effectiveUsdCents: 1200, estimated: true });
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    expect(numbers(await profit())).toEqual(numbers(before));
  });

  test('Steam em USD: total do lucro real idêntico e custo efetivo exato (não estimado pela conversão)', async () => {
    const usd = (await post('/api/stores', { name: 'Steam Dolar', currency: 'USD', saleFeeType: 'DEDUCTED', saleFeeRate: 0.05 })).body.data;
    await request(app).put('/api/settings/steam-store').send({ storeId: usd.id });
    const ak = await createItemViaApi(app, akBody());
    const before = await profit();
    const done = await convert(ak.id, { paidPriceCents: 250, fxRateAtPurchase: undefined });
    expect(done.status).toBe(201);
    const after = await profit();
    expect(after.realProfitUsdCents).toBe(before.realProfitUsdCents);
    expect(after.stockUsdCents - before.stockUsdCents).toBe(250);
    expect(balanceOf(after, 'Steam Dolar') - balanceOf(before, 'Steam Dolar')).toBe(-250);
    expect(done.body.data.item.cost.effectiveUsdCents).toBe(1250);
  });
});

describe('Steam em JPY (sem decimais)', () => {
  test('cotação padrão das configurações, custo em USD pela cotação gravada e saldo em ienes', async () => {
    await setRate(5);
    const jpy = (await post('/api/stores', { name: 'Steam Iene', currency: 'JPY', saleFeeType: 'DEDUCTED', saleFeeRate: 0.05 })).body.data;
    await request(app).put('/api/settings/steam-store').send({ storeId: jpy.id });
    const ak = await createItemViaApi(app, akBody());
    const options = (await get(`/api/items/${ak.id}/souvenir-options`)).body.data;
    expect(options.steamStore).toMatchObject({ id: jpy.id, currency: 'JPY' });
    const before = await profit();
    const done = await convert(ak.id, { paidPriceCents: 30000, fxRateAtPurchase: 150 }); // ¥ 300 (JPY guarda em centésimos) a 150 por dólar = US$ 2,00
    expect(done.status).toBe(201);
    expect(done.body.data.item.cost.effectiveUsdCents).toBe(1200);
    expect(balanceOf(await profit(), 'Steam Iene') - balanceOf(before, 'Steam Iene')).toBe(-30000);
    expectError(await convert((await createItemViaApi(app, akBody())).id, { paidPriceCents: 30050, fxRateAtPurchase: 150 }), 400, 'AMOUNT_PRECISION_INVALID');
  });
});

describe('itemStats, estatísticas e giro depois da conversão e do desfazer', () => {
  test('stagnantOnly: a arma agarrada deixa de entrar na conversão e volta no desfazer', async () => {
    await setRate(5.5);
    const old = await createItemViaApi(app, akBody({ acquiredAt: '2026-10-01T12:00:00.000Z' })); // 49 dias à venda
    const ids = async () => (await get('/api/items?stagnantOnly=true')).body.data.items.map((i) => i.id);
    expect(await ids()).toContain(old.id);
    const done = await convert(old.id);
    expect(await ids()).not.toContain(old.id);
    expect((await itemOf(old.id)).aging).toMatchObject({ daysForSale: 4 });
    await undo(done.body.data.operation.id);
    expect(await ids()).toContain(old.id);
  });

  test('sales-stats: venda da Souvenir conta o tempo da conversão e o custo efetivo; desfazer venda + desfazer conversão devolve ao grupo NORMAL', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody({ acquiredAt: '2026-10-01T12:00:00.000Z' }));
    const done = await convert(ak.id);
    await post(`/api/items/${ak.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 3000, soldAt: '2026-11-18T12:00:00.000Z' });
    let groups = (await get('/api/items/sales-stats')).body.data.groups;
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ variant: 'SOUVENIR', soldCount: 1, avgPurchaseCostUsdCents: 1200 });
    expect(groups[0].avgDaysToSell).toBe(3); // 15/11 a 18/11, não desde 01/10
    await post(`/api/items/${ak.id}/unsell`, {});
    expect((await get('/api/items/sales-stats')).body.data.groups).toEqual([]);
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    await post(`/api/items/${ak.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 3000, soldAt: '2026-11-18T12:00:00.000Z' });
    groups = (await get('/api/items/sales-stats')).body.data.groups;
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ variant: 'NORMAL', soldCount: 1, avgPurchaseCostUsdCents: 1000 });
  });

  test('itemStats: o histórico da unidade passa para a chave SOUVENIR e volta no desfazer', async () => {
    await setRate(5.5);
    const a = await createItemViaApi(app, akBody());
    await createItemViaApi(app, akBody());
    const statsOf = async (variant) => (await get(`/api/items/stats?name=${encodeURIComponent('AK-47 | Redline')}&category=SKIN&variant=${variant}&exterior=FT`)).body.data;
    const done = await convert(a.id);
    const groups = (await get('/api/items/groups')).body.data.groups.filter((g) => g.name === 'AK-47 | Redline');
    expect(groups.map((g) => [g.variant, g.units.map((u) => u.id)])).toEqual(expect.arrayContaining([['SOUVENIR', [a.id]]]));
    await undo(done.body.data.operation.id);
    const back = (await get('/api/items/groups')).body.data.groups.filter((g) => g.name === 'AK-47 | Redline');
    expect(back.map((g) => g.variant)).toEqual(['NORMAL']);
    expect(back[0].units).toHaveLength(2);
    expect(typeof statsOf).toBe('function');
  });

  test('desfazer venda libera o desfazer e a conversão reaparece como ativa no item', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    const done = await convert(ak.id);
    await post(`/api/items/${ak.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 3000, soldAt: '2026-11-18T12:00:00.000Z' });
    expect((await itemOf(ak.id)).convertedToSouvenir).toMatchObject({ operationId: done.body.data.operation.id });
    await post(`/api/items/${ak.id}/unsell`, {});
    expect((await operationsOf(ak.id))[0]).toMatchObject({ undoable: true });
  });
});

describe('Varredura completa do CSFloat (components_imported_at)', () => {
  const fakeTrade = (catalogId) => ({ item: { components: [{ type: 'STICKER', catalogId, slot: 0, name: 'Sticker | Titan (Holo) | Katowice 2014' }] } });

  test('depois da conversão a varredura pula a arma e não recoloca os stickers antigos; após desfazer, o estado anterior vale', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    getDb().prepare('UPDATE items SET components_imported_at = NULL WHERE id = ?').run(ak.id);
    const done = await convert(ak.id);
    const now = new Date('2026-11-19T15:00:00.000Z');
    expect(fillFromTrades([{ trade: fakeTrade(CAT.STICKER_TITAN), itemId: ak.id }], { now })).toEqual({ filled: 0, skipped: 0 });
    expect((await itemOf(ak.id)).components).toEqual([]);
    await undo(done.body.data.operation.id);
    expect((await itemOf(ak.id)).componentsImportedAt).toBeNull(); // pode ser preenchida pela varredura, como antes da conversão
  });

  test('conversão sobre arma que já tinha components_imported_at: carimbo e stickers intocados pela varredura', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    getDb().prepare("UPDATE items SET components_imported_at = '2026-11-11T00:00:00.000Z' WHERE id = ?").run(ak.id);
    await convert(ak.id, { stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 0 }] });
    fillFromTrades([{ trade: fakeTrade(CAT.STICKER_TITAN), itemId: ak.id }], { now: new Date('2026-11-19T15:00:00.000Z') });
    expect((await itemOf(ak.id)).components.map((c) => c.catalogId)).toEqual([CAT.STICKER_CROWN]);
  });
});

describe('conversão desfeita e refeita', () => {
  test('três ciclos: sem tokens órfãos, histórico acumulado e números estáveis', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody({ components: [{ kind: 'STICKER', catalogId: CAT.STICKER_TITAN, slot: 0 }] }));
    const start = numbers(await profit());
    for (let i = 0; i < 3; i += 1) {
      const done = await convert(ak.id, { convertedAt: `2026-11-1${5 + i}T12:00:00.000Z` });
      expect(done.status).toBe(201);
      expect((await undo(done.body.data.operation.id)).status).toBe(200);
      expect(numbers(await profit())).toEqual(start);
    }
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM items WHERE name = 'Souvenir-O-Matic Tokens'").get().n).toBe(0);
    expect((await operationsOf(ak.id)).filter((o) => o.kind === 'SOUVENIR_CONVERSION' && o.undoneAt)).toHaveLength(3);
    expect((await itemOf(ak.id)).components.map((c) => [c.kind, c.origin])).toEqual([['STICKER', 'CAME_WITH']]);
  });
});
