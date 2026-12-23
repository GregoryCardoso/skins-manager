'use strict';

// 16.5 (D430, "Importação do CSFloat: sem mudança no código"): slab comprado pela importação, venda importada do sticker retirado, venda
// antes do fim do trade lock, venda de um slab já retirado e desfazer o lote do slab. Banco em memória, fetchFn falso, dados INVENTADOS.
const request = require('supertest');
const { getDb, closeDb } = require('../../src/config/database');
const { createApp } = require('../../src/app');
const { freshDb } = require('../helpers/fixtures');
const { importCatalogFixture, CAT } = require('../helpers/catalog');
const { storeId } = require('../helpers/apiFixtures');
const { KEY, meBody, fakeTrade, fakeTransaction, purchaseTx, routedFetch } = require('../helpers/csfloatFixtures');

jest.setTimeout(60000);

const JSON_TYPE = 'application/json';
const NOW = new Date('2026-11-22T15:00:00.000Z');
const CUTOFF = '2026-11-01T00:00:00.000Z';
const SLAB_NAME = 'Sticker Slab | Titan | Katowice 2014';
const STICKER_NAME = 'Sticker | Titan | Katowice 2014';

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
const get = async (url) => (await request(app).get(url)).body.data;
const getItem = (id) => get(`/api/items/${id}`);
const run = async () => (await post('/api/imports/csfloat/run', { cutoffAt: CUTOFF })).body.data.batch;
const create = async (body) => {
  const res = await post('/api/items', body);
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.data;
};
const slabBody = (extra = {}) => ({
  name: SLAB_NAME, category: 'OUTRO', acquisitionType: 'COMPRA', purchaseStoreId: storeId('CSMoney'), purchasePriceCents: 300,
  acquiredAt: '2026-11-03T10:00:00.000Z', ...extra,
});
const unseal = async (id, body) => {
  const res = await post(`/api/items/${id}/unseal-slab`, body);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data;
};
const slabItem = { market_hash_name: SLAB_NAME, type: 'sticker', is_commodity: false, float_value: null, paint_seed: null };
const stickerItem = { market_hash_name: STICKER_NAME, type: 'sticker', is_commodity: true, float_value: null, paint_seed: null };
const sale = (id, item, createdAt = '2026-11-20T10:00:00.000Z') => fakeTrade({
  id, direction: 'SELL', state: 'pending', price: 900, createdAt, protectionEndsAt: '2026-11-27T10:00:00.000Z', verifySaleAt: '2026-11-28T10:00:00.000Z', item,
});
const soldTx = (contractId) => fakeTransaction({
  id: `tx-sold-${contractId}`, type: 'contract_sold', pendingOffset: 880, createdAt: '2026-11-20T10:00:05.000Z', details: { contract_id: contractId, fee_amount: '20' },
});
const buySlab = () => {
  state.trades = [fakeTrade({ id: '1001', price: 450, createdAt: '2026-11-05T10:00:00.000Z', protectionEndsAt: '2026-11-12T10:00:00.000Z', state: 'verified', item: slabItem })];
  state.transactions = [purchaseTx('91001', 450, { createdAt: '2026-11-05T10:00:01.000Z' })];
};

describe('slab importado do CSFloat', () => {
  test('o slab comprado pela importação pode ser retirado; o sticker leva o preço pago; desfazer o lote fica bloqueado (ITEM_IN_OPERATION)', async () => {
    buySlab();
    const batch = await run();
    const created = batch.entries.find((e) => e.outcome === 'CREATED' && e.entityType === 'ITEM_PURCHASE');
    const slab = await getItem(created.entityId);
    expect(slab).toMatchObject({ name: SLAB_NAME, category: 'OUTRO', externalSource: 'CSFLOAT', slabUnseal: { allowed: true } });
    const { stickerItem: sticker, operation } = await unseal(slab.id, { unsealedAt: '2026-11-15T12:00:00.000Z' });
    expect(sticker.cost.effectiveUsdCents).toBe(450);

    const preview = await get(`/api/imports/batches/${batch.id}/undo-preview`);
    expect(JSON.stringify(preview)).toContain('ITEM_IN_OPERATION');
    const blocked = await post(`/api/imports/batches/${batch.id}/undo`, {});
    expect(blocked.status).toBe(409);
    expect(await getItem(slab.id)).toMatchObject({ status: 'CONSUMIDO' });

    await post(`/api/operations/${operation.id}/undo`).expect(200);
    await post(`/api/imports/batches/${batch.id}/undo`, {}).expect(200);
    expect((await request(app).get(`/api/items/${slab.id}`)).status).toBe(404);
  });
});

describe('venda importada depois da retirada', () => {
  test('a venda do sticker casa com a unidade gerada; o custo da venda é o do slab; o desfazer da retirada fica TARGET_SOLD', async () => {
    const slab = await create(slabBody());
    const { stickerItem: sticker } = await unseal(slab.id, { unsealedAt: '2026-11-10T12:00:00.000Z' });
    state.trades = [sale('2001', stickerItem)];
    state.transactions = [soldTx('92001')];
    const batch = await run();
    expect(batch.counts).toMatchObject({ salesCreated: 1, failed: 0 });
    expect(batch.entries.find((e) => e.outcome === 'CREATED').entityId).toBe(sticker.id);
    expect(await getItem(sticker.id)).toMatchObject({ status: 'VENDIDO', salePriceCents: 900 });
    const sales = await get('/api/items/sales');
    expect(sales.summary.totalPurchaseCostUsdCents).toBe(300);
    const [history] = await get(`/api/items/${sticker.id}/operations`);
    expect(history).toMatchObject({ kind: 'UNSEAL_SLAB', undoable: false, undoBlockedReason: 'TARGET_SOLD' });
  });

  test('venda antes do fim do trade lock: ITEM_TRADE_LOCKED, nada vendido', async () => {
    const slab = await create(slabBody());
    const { stickerItem: sticker } = await unseal(slab.id, { unsealedAt: '2026-11-17T12:00:00.000Z' }); // livre em 24/11
    state.trades = [sale('2001', stickerItem)];
    state.transactions = [soldTx('92001')];
    const batch = await run();
    expect(batch.counts.salesCreated).toBe(0);
    expect(batch.entries[0]).toMatchObject({ outcome: 'FAILED', reasonCode: 'ITEM_TRADE_LOCKED', entityId: sticker.id });
    expect(await getItem(sticker.id)).toMatchObject({ status: 'EM_ESTOQUE' });
  });

  test('venda de um slab já retirado não acha unidade: nada é vendido e o sticker gerado fica intacto', async () => {
    const slab = await create(slabBody());
    const { stickerItem: sticker } = await unseal(slab.id, { unsealedAt: '2026-11-10T12:00:00.000Z' });
    state.trades = [sale('2001', slabItem)];
    state.transactions = [soldTx('92001')];
    const batch = await run();
    expect(batch.counts.salesCreated).toBe(0);
    // Vai para "Para conferir", sem unidade para casar.
    expect(batch.counts.withoutPurchase).toBe(1);
    expect(batch.entries).toEqual([expect.objectContaining({ outcome: 'FAILED', reasonCode: 'PURCHASE_NOT_FOUND', entityId: null, candidateIds: [] })]);
    expect(await getItem(sticker.id)).toMatchObject({ status: 'EM_ESTOQUE' });
    expect(await getItem(slab.id)).toMatchObject({ status: 'CONSUMIDO' });
  });
});
