const request = require('supertest');
const { closeDb } = require('../../src/config/database');
const Setting = require('../../src/models/Setting');
const Store = require('../../src/models/Store');
const { freshDb } = require('../helpers/fixtures');
const { CAT, makeCatalogApp, storeId, purchaseBody, createItemViaApi, expectError } = require('../helpers/apiFixtures');

let app;
beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
});
afterAll(() => closeDb());

const sell = (id, body) => request(app).post(`/api/items/${id}/sell`).send(body);
const salesStats = (q) => request(app).get('/api/items/sales-stats').query(q);
const sales = (q) => request(app).get('/api/items/sales').query(q);

async function sellItem(overrides = {}, saleOverrides = {}) {
  const item = await createItemViaApi(app, purchaseBody(overrides));
  const res = await sell(item.id, {
    saleStoreId: storeId('CSFloat'), salePriceCents: 125, soldAt: '2026-11-18T12:00:00.000Z', ...saleOverrides,
  });
  if (res.status !== 200) throw new Error(JSON.stringify(res.body));
  return item.id;
}

describe('GET /api/items/sales-stats', () => {
  test('sem vendas: groups vazio, resumo zerado e meta padrão', async () => {
    await createItemViaApi(app);
    const res = await salesStats({});
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.groups).toEqual([]);
    expect(res.body.data.summary.count).toBe(0);
    expect(res.body.data.meta).toMatchObject({
      groupCount: 0, soldCount: 0, sortBy: 'soldCount', order: 'desc', saleStoreId: null, soldFrom: null, soldTo: null,
    });
    expect(typeof res.body.data.meta.generatedAt).toBe('string');
  });

  test('200 sem filtros: agrupa, calcula médias, margem e history; não é capturada por /:id', async () => {
    await sellItem({}, { soldAt: '2026-11-15T12:00:00.000Z' });
    await sellItem({ purchasePriceCents: 300 }, { salePriceCents: 400, soldAt: '2026-11-18T12:00:00.000Z' });
    await sellItem({ catalogId: CAT.AWP_DLORE, exterior: 'FT' });
    await createItemViaApi(app); // estoque do mesmo item: fora das vendas, fora do custo médio
    const res = await salesStats({});
    expect(res.status).toBe(200);
    const { groups, summary, meta } = res.body.data;
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      name: 'AK-47 | Redline', soldCount: 2, soldOffSaleCount: 0, soldWithFxCount: 0, avgPurchaseCostUsdCents: 200,
      totalPurchaseCostUsdCents: 400, approx: { avgSalePrice: null, avgPurchaseCost: null, avgProfit: null, totalProfit: null },
    });
    expect(groups[0].marginPercent).toBe(Math.round((groups[0].totalProfitUsdCents / 400) * 1000) / 10);
    expect(groups[0].catalog).toMatchObject({ id: CAT.AK_REDLINE });
    expect(groups[0].history).toMatchObject({ soldCount: 2, unitCount: 3 });
    expect(meta).toMatchObject({ groupCount: 2, soldCount: 3, approxCurrency: expect.anything() });
    expect(summary.count).toBe(3);
  });

  test('componente aplicado do estoque: o consumido não aparece e o custo médio inclui o custo herdado', async () => {
    const ak = await createItemViaApi(app);
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    const applied = await request(app).post(`/api/items/${ak.id}/apply-component`).send({ sourceItemId: sticker.id, slot: 1, appliedAt: '2026-11-15T12:00:00.000Z' });
    expect(applied.status).toBe(201);
    const sale = await sell(ak.id, { saleStoreId: storeId('CSFloat'), salePriceCents: 400, soldAt: '2026-11-18T12:00:00.000Z' });
    expect(sale.status).toBe(200);
    const { groups, summary, meta } = (await salesStats({})).body.data;
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: 'AK-47 | Redline', soldCount: 1, avgPurchaseCostUsdCents: 150, totalPurchaseCostUsdCents: 150 });
    expect(groups.map((g) => g.name)).not.toContain('Sticker | Titan | Katowice 2014');
    expect(groups[0].history).toMatchObject({ consumedCount: 0, soldCount: 1 });
    expect(meta).toMatchObject({ groupCount: 1, soldCount: 1 });
    expect(summary.count).toBe(1);
    expect(summary.totalPurchaseCostUsdCents).toBe(150);
  });

  test('soma dos grupos e summary iguais ao /sales com os mesmos filtros', async () => {
    Setting.update({ usdBrlRate: 5 });
    await sellItem({}, { soldAt: '2026-11-15T12:00:00.000Z' });
    await sellItem({ catalogId: CAT.AWP_DLORE }, { saleStoreId: storeId('Steam'), salePriceCents: 115, soldAt: '2026-11-18T12:00:00.000Z' });
    await sellItem({}, { soldAt: '2026-11-18T14:00:00.000Z' });
    for (const q of [{}, { saleStoreId: storeId('Steam') }, { soldFrom: '2026-11-17' }, { soldFrom: '2026-11-15', soldTo: '2026-11-15' }]) {
      const stats = (await salesStats(q)).body.data;
      const list = (await sales(q)).body.data;
      expect(stats.summary).toEqual(list.summary);
      expect(stats.groups.reduce((a, g) => a + g.soldCount, 0)).toBe(list.summary.count);
      expect(stats.groups.reduce((a, g) => a + g.totalProfitUsdCents, 0)).toBe(list.summary.totalProfitUsdCents);
      expect(stats.groups.reduce((a, g) => a + g.soldWithFxCount, 0)).toBe(list.summary.soldWithFxCount);
    }
  });

  test('filtro de loja de venda (≠ loja de compra) e loja inativa; loja inexistente -> vazio', async () => {
    Setting.update({ usdBrlRate: 5 });
    await sellItem();
    await sellItem({}, { saleStoreId: storeId('Steam'), salePriceCents: 115 });
    const steam = await salesStats({ saleStoreId: storeId('Steam') });
    expect(steam.body.data.summary.count).toBe(1);
    expect(steam.body.data.meta).toMatchObject({ saleStoreId: storeId('Steam'), soldCount: 1 });
    Store.update(storeId('Steam'), { isActive: false });
    expect((await salesStats({ saleStoreId: storeId('Steam') })).body.data.summary.count).toBe(1);
    const none = await salesStats({ saleStoreId: 999 });
    expect(none.status).toBe(200);
    expect(none.body.data.groups).toEqual([]);
  });

  test('período: fronteira do dia em São Paulo, só soldFrom, só soldTo, from = to', async () => {
    // 23:30 de SP do dia 17 = 02:30Z do dia 18
    await sellItem({}, { soldAt: '2026-11-18T02:30:00.000Z' });
    await sellItem({ catalogId: CAT.AWP_DLORE }, { soldAt: '2026-11-18T12:00:00.000Z' });
    const day17 = await salesStats({ soldFrom: '2026-11-17', soldTo: '2026-11-17' });
    expect(day17.body.data.groups.map((g) => g.name)).toEqual(['AK-47 | Redline']);
    const day18 = await salesStats({ soldFrom: '2026-11-18', soldTo: '2026-11-18' });
    expect(day18.body.data.groups.map((g) => g.name)).toEqual(['AWP | Dragon Lore']);
    expect((await salesStats({ soldFrom: '2026-11-18' })).body.data.summary.count).toBe(1);
    expect((await salesStats({ soldTo: '2026-11-17' })).body.data.summary.count).toBe(1);
    expect((await salesStats({ soldTo: '2026-11-18' })).body.data.summary.count).toBe(2);
    expect((await salesStats({ soldFrom: '2026-11-19' })).body.data.groups).toEqual([]);
    expect((await salesStats({ soldFrom: '2026-11-17', soldTo: '2026-11-17' })).body.data.meta)
      .toMatchObject({ soldFrom: '2026-11-17', soldTo: '2026-11-17' });
  });

  test('ordenação: padrão soldCount desc; sortBy aceita todas as chaves, inclusive margin; order sem sortBy é erro', async () => {
    await sellItem();
    await sellItem();
    await sellItem({ catalogId: CAT.AWP_DLORE }, { salePriceCents: 500 });
    const def = await salesStats({});
    expect(def.body.data.groups.map((g) => g.soldCount)).toEqual([2, 1]);
    const asc = await salesStats({ sortBy: 'soldCount', order: 'asc' });
    expect(asc.body.data.groups.map((g) => g.soldCount)).toEqual([1, 2]);
    expect(asc.body.data.meta).toMatchObject({ sortBy: 'soldCount', order: 'asc' });
    for (const sortBy of ['soldCount', 'avgDaysToSell', 'avgSalePrice', 'avgPurchaseCost', 'avgProfit', 'totalProfit', 'margin']) {
      const r = await salesStats({ sortBy });
      expect(r.status).toBe(200);
      expect(r.body.data.meta).toMatchObject({ sortBy, order: 'desc' });
    }
    const byProfit = await salesStats({ sortBy: 'avgProfit' });
    expect(byProfit.body.data.groups[0].name).toBe('AWP | Dragon Lore');
  });

  test('GANHEI: margem nula e no fim da ordenação por margem', async () => {
    await sellItem();
    const won = await createItemViaApi(app, { catalogId: CAT.AWP_DLORE, acquisitionType: 'GANHEI', acquiredAt: '2026-11-10T12:00:00.000Z' });
    await sell(won.id, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: '2026-11-18T12:00:00.000Z' }).expect(200);
    for (const order of ['asc', 'desc']) {
      const r = await salesStats({ sortBy: 'margin', order });
      expect(r.body.data.groups.map((g) => g.marginPercent === null)).toEqual([false, true]);
    }
  });

  test('SEM_GIRO: tempo médio nulo quando todas as vendas do grupo saíram do holding; contagem mantida', async () => {
    const item = await createItemViaApi(app, purchaseBody());
    await request(app).post(`/api/items/${item.id}/off-sale`).send({}).expect(200);
    await sell(item.id, { saleStoreId: storeId('CSFloat'), salePriceCents: 125, soldAt: '2026-11-18T12:00:00.000Z' }).expect(200);
    const r = await salesStats({});
    expect(r.body.data.groups[0]).toMatchObject({ soldCount: 1, soldOffSaleCount: 1, avgDaysToSell: null });
    await sellItem();
    const mixed = await salesStats({});
    expect(mixed.body.data.groups[0]).toMatchObject({ soldCount: 2, soldOffSaleCount: 1 });
    expect(typeof mixed.body.data.groups[0].avgDaysToSell).toBe('number');
  });

  test('cotação gravada: venda em BRL conta em soldWithFxCount e approx usa a moeda de conversão', async () => {
    Setting.update({ usdBrlRate: 5 });
    await sellItem({}, { saleStoreId: storeId('Steam'), salePriceCents: 540 });
    const r = await salesStats({});
    expect(r.body.data.groups[0].soldWithFxCount).toBe(1);
    expect(r.body.data.groups[0].approx.totalProfit).toEqual(expect.any(Number));
    expect(r.body.data.meta.approxCurrency).toBe(r.body.data.summary.approxCurrency);
  });

  test('history igual ao /api/items/stats da mesma chave', async () => {
    await sellItem();
    await sellItem();
    const g = (await salesStats({})).body.data.groups[0];
    const stats = await request(app).get('/api/items/stats').query(
      Object.fromEntries(Object.entries({ name: g.name, category: g.category, variant: g.variant, exterior: g.exterior, phase: g.phase }).filter(([, v]) => v !== null && v !== undefined))
    );
    expect(stats.status).toBe(200);
    const { key, ...rest } = stats.body.data;
    expect(key).toBe(g.key);
    expect(g.history).toEqual(rest);
  });

  test('validação de query: 400 INVALID_QUERY com field', async () => {
    for (const v of ['abc', '0', '-1', '1.5']) {
      expectError(await salesStats({ saleStoreId: v }), 400, 'INVALID_QUERY', { field: 'saleStoreId' });
    }
    for (const v of ['2026-02-30', '2026-1-5', '2026-11-17T10:00:00Z']) {
      expectError(await salesStats({ soldFrom: v }), 400, 'INVALID_QUERY', { field: 'soldFrom' });
      expectError(await salesStats({ soldTo: v }), 400, 'INVALID_QUERY', { field: 'soldTo' });
    }
    expectError(await salesStats({ soldFrom: '2026-11-18', soldTo: '2026-11-17' }), 400, 'INVALID_QUERY', { field: 'soldTo' });
    expectError(await salesStats({ sortBy: 'age' }), 400, 'INVALID_QUERY', { field: 'sortBy' });
    expectError(await salesStats({ sortBy: 'turnaround' }), 400, 'INVALID_QUERY', { field: 'sortBy' });
    expectError(await salesStats({ sortBy: 'soldCount', order: 'up' }), 400, 'INVALID_QUERY', { field: 'order' });
    expectError(await salesStats({ order: 'asc' }), 400, 'INVALID_QUERY', { field: 'order' });
  });

  test('/sales-stats não cai em /:id e a /sales continua igual', async () => {
    const res = await salesStats({});
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('groups');
    expect(res.body.error).toBeUndefined();
    await sellItem();
    expect((await sales({})).body.data.items).toHaveLength(1);
  });
});
