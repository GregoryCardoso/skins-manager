'use strict';

// 15.3 (D404, E15-Q9): venda importada do CSFloat de um "Sticker Slab | X" solto casa com o slab gerado pela selagem e com o separado de
// uma arma, sem confundir com o sticker comum. Banco em memória, fetchFn falso e dados INVENTADOS. Nenhuma chamada real.
const request = require('supertest');
const { getDb, closeDb } = require('../../src/config/database');
const { createApp } = require('../../src/app');
const { freshDb } = require('../helpers/fixtures');
const { importCatalogFixture, CAT } = require('../helpers/catalog');
const { storeId } = require('../helpers/apiFixtures');
const { KEY, meBody, fakeTrade, fakeTransaction, routedFetch } = require('../helpers/csfloatFixtures');

jest.setTimeout(60000);

const JSON_TYPE = 'application/json';
const NOW = new Date('2026-11-22T15:00:00.000Z');
const CUTOFF = '2026-11-01T00:00:00.000Z';
const SLAB_NAME = 'Sticker Slab | Titan | Katowice 2014';

let app;
let state;
beforeEach(async () => {
  freshDb();
  importCatalogFixture();
  state = { me: meBody(), trades: [], transactions: [] };
  app = createApp({ now: () => new Date(NOW.getTime()), fetchFn: routedFetch(state), sleepFn: async () => {} });
  await request(app).put('/api/integrations/csfloat/api-key').set('Content-Type', JSON_TYPE).send({ apiKey: KEY }).expect(200);
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
  await request(app).put('/api/settings/fx-rate').set('Content-Type', JSON_TYPE).send({ usdBrlRate: 5 }).expect(200);
});
afterAll(() => closeDb());

const post = (url, body = {}) => request(app).post(url).set('Content-Type', JSON_TYPE).send(body);
const getItem = async (id) => (await request(app).get(`/api/items/${id}`)).body.data;
const run = () => post('/api/imports/csfloat/run', { cutoffAt: CUTOFF });
const create = async (body) => {
  const res = await post('/api/items', body);
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.data;
};
const stickerBody = (extra = {}) => ({
  catalogId: CAT.STICKER_TITAN, acquisitionType: 'COMPRA', purchaseStoreId: storeId('CSMoney'), purchasePriceCents: 200, acquiredAt: '2026-11-03T10:00:00.000Z', ...extra,
});
const sealIt = async (id, sealedAt = '2026-11-15T12:00:00.000Z') => {
  const res = await post(`/api/items/${id}/seal-slab`, { sealedAt, paidPriceCents: 1000, fxRateAtPurchase: 5 });
  expect(res.status).toBe(201);
  return res.body.data;
};
const slabSale = (id, name, extra = {}) => fakeTrade({
  id, direction: 'SELL', state: 'pending', price: 900, createdAt: '2026-11-20T10:00:00.000Z', protectionEndsAt: '2026-11-27T10:00:00.000Z', verifySaleAt: '2026-11-28T10:00:00.000Z',
  item: { market_hash_name: name, type: 'sticker', is_commodity: false, float_value: null, paint_seed: null }, ...extra,
});
const soldTx = (contractId) => fakeTransaction({ id: `tx-sold-${contractId}`, type: 'contract_sold', pendingOffset: 880, createdAt: '2026-11-20T10:00:05.000Z', details: { contract_id: contractId, fee_amount: '20' } });

describe('venda de Sticker Slab solto importada do CSFloat', () => {
  test('casa com o slab gerado pela selagem e não toca no sticker comum', async () => {
    const plain = await create(stickerBody({ acquiredAt: '2026-11-02T10:00:00.000Z' }));
    const toSeal = await create(stickerBody());
    const { slabItem } = await sealIt(toSeal.id);
    state.trades = [slabSale('2001', SLAB_NAME)];
    state.transactions = [soldTx('92001')];
    const batch = (await run()).body.data.batch;
    expect(batch.counts).toMatchObject({ salesCreated: 1, failed: 0 });
    expect(batch.entries.find((e) => e.outcome === 'CREATED').entityId).toBe(slabItem.id);
    expect(await getItem(slabItem.id)).toMatchObject({ status: 'VENDIDO', salePriceCents: 900, externalSource: 'CSFLOAT' });
    expect(await getItem(plain.id)).toMatchObject({ status: 'EM_ESTOQUE' });
    // vender o slab bloqueia o desfazer da selagem
    const ops = (await request(app).get(`/api/items/${slabItem.id}/operations`)).body.data;
    expect(ops[0]).toMatchObject({ kind: 'SEAL_SLAB', undoable: false, undoBlockedReason: 'TARGET_SOLD' });
  });

  test('o nome do sticker comum não casa com o slab (e o contrário)', async () => {
    const toSeal = await create(stickerBody());
    const { slabItem } = await sealIt(toSeal.id);
    const plain = await create(stickerBody({ acquiredAt: '2026-11-04T10:00:00.000Z' }));
    state.trades = [slabSale('2002', 'Sticker | Titan | Katowice 2014', { item: { market_hash_name: 'Sticker | Titan | Katowice 2014', type: 'sticker', is_commodity: true, float_value: null, paint_seed: null } })];
    state.transactions = [soldTx('92002')];
    const batch = (await run()).body.data.batch;
    expect(batch.counts.salesCreated).toBe(1);
    expect(batch.entries.find((e) => e.outcome === 'CREATED').entityId).toBe(plain.id);
    expect(await getItem(slabItem.id)).toMatchObject({ status: 'EM_ESTOQUE' });
  });

  test('casa com o slab separado de uma arma (GERADO por SPLIT)', async () => {
    const ak = await create({
      catalogId: CAT.AK_REDLINE, acquisitionType: 'COMPRA', purchaseStoreId: storeId('CSMoney'), purchasePriceCents: 400, acquiredAt: '2026-11-03T10:00:00.000Z',
      exterior: 'FT', floatValue: 0.2, components: [{ kind: 'STICKER_SLAB', catalogId: CAT.STICKER_TITAN, pattern: 9 }],
    });
    const slab = ak.components.find((c) => c.kind === 'STICKER_SLAB');
    const det = await post(`/api/items/${ak.id}/components/${slab.id}/detach`, { detachedAt: '2026-11-15T12:00:00.000Z', hangingShareBp: 2500 });
    expect(det.status).toBe(201);
    const separated = det.body.data.detachedItem;
    expect(separated.name).toBe(SLAB_NAME);
    state.trades = [slabSale('2003', SLAB_NAME)];
    state.transactions = [soldTx('92003')];
    const batch = (await run()).body.data.batch;
    expect(batch.counts.salesCreated).toBe(1);
    expect(batch.entries.find((e) => e.outcome === 'CREATED').entityId).toBe(separated.id);
    expect(await getItem(separated.id)).toMatchObject({ status: 'VENDIDO' });
  });

  test('sem nenhum slab no app: a venda não é inventada (sem compra) e nada é vendido', async () => {
    const plain = await create(stickerBody());
    state.trades = [slabSale('2004', SLAB_NAME)];
    state.transactions = [soldTx('92004')];
    const batch = (await run()).body.data.batch;
    expect(batch.counts.salesCreated).toBe(0);
    expect(await getItem(plain.id)).toMatchObject({ status: 'EM_ESTOQUE' });
  });
});
