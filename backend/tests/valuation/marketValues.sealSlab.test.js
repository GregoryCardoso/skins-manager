'use strict';

// 15.3 (D391, D404): valor de mercado do Sticker Slab solto (OUTRO) criado pela selagem. Banco em memória, relógio injetado, fetchFn falso
// (nenhuma chamada de rede real) e dados INVENTADOS.
const request = require('supertest');
const { getDb, closeDb } = require('../../src/config/database');
const { createApp } = require('../../src/app');
const { freshDb } = require('../helpers/fixtures');
const { importCatalogFixture, CAT } = require('../helpers/catalog');
const { purchaseBody, storeId } = require('../helpers/apiFixtures');
const { KEY } = require('../helpers/csfloatFixtures');
const { routedListings } = require('../helpers/listingFixtures');
const marketValueService = require('../../src/services/valuation/marketValueService');
const importService = require('../../src/services/imports/importService');

jest.setTimeout(60000);

const JSON_TYPE = 'application/json';
const NOW = new Date('2026-11-24T12:00:00.000Z');
const SLAB_NAME = 'Sticker Slab | Titan | Katowice 2014';
const STICKER_NAME = 'Sticker | Titan | Katowice 2014';

let app;
let currentFetch;
beforeEach(async () => {
  freshDb();
  importCatalogFixture();
  marketValueService.resetAttemptForTests();
  importService.resetAutoForTests();
  currentFetch = routedListings({ [SLAB_NAME]: 900, [STICKER_NAME]: 40 });
  app = createApp({ now: () => new Date(NOW.getTime()), fetchFn: (...args) => currentFetch(...args), sleepFn: async () => {} });
  await request(app).put('/api/integrations/csfloat/api-key').set('Content-Type', JSON_TYPE).send({ apiKey: KEY }).expect(200);
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
  await request(app).put('/api/settings/fx-rate').set('Content-Type', JSON_TYPE).send({ usdBrlRate: 5 }).expect(200);
});
afterAll(() => closeDb());

const get = async (url) => (await request(app).get(url)).body.data;
const create = async (body) => {
  const res = await request(app).post('/api/items').set('Content-Type', JSON_TYPE).send(body);
  expect(res.status).toBe(201);
  return res.body.data;
};
const sealSticker = async (extra = {}) => {
  const sticker = await create(purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200, acquiredAt: '2026-11-10T12:00:00.000Z', ...extra }));
  const res = await request(app).post(`/api/items/${sticker.id}/seal-slab`).set('Content-Type', JSON_TYPE)
    .send({ sealedAt: '2026-11-15T12:00:00.000Z', paidPriceCents: 1000, fxRateAtPurchase: 5 });
  expect(res.status).toBe(201);
  return { sticker, ...res.body.data };
};

describe('valor de mercado do slab selado', () => {
  test('o slab solto é avaliado como OUTRO pelo nome "Sticker Slab | X"; o sticker consumido e o slab vazio saem', async () => {
    const { sticker, slabItem, emptySlabItemId } = await sealSticker();
    const res = await request(app).post('/api/market-values/refresh').set('Content-Type', JSON_TYPE).send({});
    expect(res.status).toBe(200);
    const queried = currentFetch.calls.map((c) => c.query.market_hash_name);
    expect(queried).toEqual([SLAB_NAME]); // o sticker consumido e o slab vazio não são buscados
    const view = (await get(`/api/items/${slabItem.id}`)).marketValue;
    expect(view).toMatchObject({ status: 'OK', marketValueUsdCents: 900, costUsdCents: 400, unrealizedUsdCents: 500 });
    expect((await get(`/api/items/${sticker.id}`)).marketValue).toBeNull();
    expect((await get(`/api/items/${emptySlabItemId}`)).marketValue).toBeNull();
    const sum = await get('/api/market-values/summary');
    expect(sum.totals).toMatchObject({ unitCount: 1, pricedUnits: 1 });
  });

  test('slab sem preço na fonte: NO_PRICE, sem quebrar o resumo', async () => {
    currentFetch = routedListings({});
    const { slabItem } = await sealSticker();
    await request(app).post('/api/market-values/refresh').set('Content-Type', JSON_TYPE).send({});
    const view = (await get(`/api/items/${slabItem.id}`)).marketValue;
    expect(view).toMatchObject({ marketValueUsdCents: null, costUsdCents: 400 });
    expect(['NO_PRICE', 'NOT_FOUND']).toContain(view.status);
    expect((await request(app).get('/api/market-values/summary')).status).toBe(200);
  });

  test('desfazer a selagem: o slab sai do valor de mercado e o sticker volta a ser avaliado', async () => {
    const { sticker, operation, slabItem } = await sealSticker();
    await request(app).post(`/api/operations/${operation.id}/undo`).set('Content-Type', JSON_TYPE).send({}).expect(200);
    await request(app).post('/api/market-values/refresh').set('Content-Type', JSON_TYPE).send({});
    expect(currentFetch.calls.map((c) => c.query.market_hash_name)).toEqual([STICKER_NAME]);
    expect((await get(`/api/items/${sticker.id}`)).marketValue).toMatchObject({ status: 'OK', marketValueUsdCents: 40 });
    expect((await request(app).get(`/api/items/${slabItem.id}`)).status).toBe(404);
  });
});
