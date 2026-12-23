'use strict';

// 16.5 (D430, D432): números (custo ao centavo, lucro real, saldos, estoque, holding x à venda, itemStats, Estatísticas), encadeamento
// selar -> retirar -> selar -> retirar -> aplicar, desfazer (restauração exata e bloqueios) e origens do slab. Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const ACQUIRED = '2026-11-10T12:00:00.000Z';
const day = (d) => `2026-11-${d}T12:00:00.000Z`;
const STICKER_NAME = 'Sticker | Titan | Katowice 2014';
const SLAB_NAME = 'Sticker Slab | Titan | Katowice 2014';

beforeEach(async () => {
  freshDb();
  app = makeCatalogApp();
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam')); // Steam em BRL
  await request(app).put('/api/settings/fx-rate').send({ usdBrlRate: 5.5 });
  await request(app).post('/api/deposits').send({ storeId: storeId('CSFloat'), amountStoreCents: 100000, depositedAt: day('01') });
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const profit = async () => (await get('/api/profit/summary')).body.data;
const balances = (p) => p.balancesByStore.map((b) => [b.storeId, b.availableCents, b.pendingCents]);
const numbers = async () => {
  const p = await profit();
  return {
    real: p.realProfitUsdCents, stock: p.stockUsdCents, forSale: p.stockBreakdown.forSale.usdCents, holding: p.stockBreakdown.offSale.usdCents,
    estimated: p.estimated, balances: balances(p),
  };
};
// Retrato do banco sem carimbos de atualização.
const snapshot = () => ({
  items: getDb().prepare('SELECT * FROM items ORDER BY id').all().map(({ updated_at: _u, ...row }) => row),
  components: getDb().prepare('SELECT item_id, kind, name, pattern, origin FROM item_components ORDER BY id').all(),
});
const unseal = async (id, body) => {
  const res = await post(`/api/items/${id}/unseal-slab`, body);
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data;
};
const seal = async (id, sealedAt) => {
  const res = await post(`/api/items/${id}/seal-slab`, { sealedAt, paidPriceCents: 1100, fxRateAtPurchase: 5.5 });
  expect([res.status, res.body.error]).toEqual([201, undefined]);
  return res.body.data;
};
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);
const slabBody = (extra = {}) => purchaseBody({ catalogId: undefined, category: 'OUTRO', name: SLAB_NAME, purchasePriceCents: 500, ...extra });
const makeSlab = (extra = {}) => createItemViaApi(app, slabBody(extra));
const sticker = (extra = {}) => createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200, ...extra }));
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, ...extra });
const sell = (id, price, soldAt) => post(`/api/items/${id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: price, soldAt });

describe('números não mudam', () => {
  test('custo em BRL (estimado) ao centavo; lucro real, saldos e estoque iguais antes, depois e após desfazer', async () => {
    const slab = await makeSlab({ purchaseStoreId: storeId('Steam'), purchasePriceCents: 1001, fxRateAtPurchase: 5.5 });
    const before = await numbers();
    const state = snapshot();
    const { operation, stickerItem } = await unseal(slab.id, { unsealedAt: day('17') });
    expect(stickerItem.cost.effectiveUsdCents).toBe(slab.cost.effectiveUsdCents);
    expect(stickerItem.cost.estimated).toBe(true);
    expect(slab.cost.estimated).toBe(true);
    expect(stickerItem.minPrices).not.toBeNull();
    expect(await numbers()).toEqual(before);
    expect((await undo(operation.id)).status).toBe(200);
    expect(await numbers()).toEqual(before);
    expect(snapshot()).toEqual(state);
    expect((await get(`/api/items/${stickerItem.id}`)).status).toBe(404);
  });

  test('slab no holding: o valor passa do card "holding" para "à venda"; o total e o lucro real não mudam; desfazer devolve', async () => {
    const slab = await makeSlab();
    expect((await post(`/api/items/${slab.id}/off-sale`, {})).status).toBe(200);
    const beforeView = await itemOf(slab.id);
    const before = await numbers();
    expect(before.holding).toBe(500);
    const { operation } = await unseal(slab.id, {});
    const after = await numbers();
    expect(after).toEqual({ ...before, holding: 0, forSale: before.forSale + 500 });
    expect((await undo(operation.id)).status).toBe(200);
    expect(await numbers()).toEqual(before);
    const back = await itemOf(slab.id);
    expect(back).toMatchObject({ status: 'EM_ESTOQUE', consumedAt: null, offSaleAt: beforeView.offSaleAt, saleState: 'OFF_SALE', slabUnseal: { allowed: true } });
    expect(back.aging).toEqual(beforeView.aging);
  });

  test('desfazer devolve trade lock, giro e custo do slab como estavam; histórico com undoneGenerated', async () => {
    const slab = await makeSlab({ tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    const beforeView = await itemOf(slab.id);
    const { operation, stickerItem } = await unseal(slab.id, { unsealedAt: day('17') });
    const res = await undo(operation.id);
    expect(res.status).toBe(200);
    expect(res.body.data.removedItemIds).toEqual([stickerItem.id]);
    const back = await itemOf(slab.id);
    expect(back).toMatchObject({ tradeUnlockAt: beforeView.tradeUnlockAt, forSaleSince: beforeView.forSaleSince, offSaleAt: null, consumedAt: null });
    expect(back.aging).toEqual(beforeView.aging);
    expect(back.cost).toEqual(beforeView.cost);
    const [history] = (await get(`/api/items/${slab.id}/operations`)).body.data;
    expect(history.undoneAt).not.toBeNull();
    expect(history.undoable).toBe(false);
    expect(history.detail.undoneGenerated).toMatchObject({
      name: STICKER_NAME, category: 'STICKER', catalogId: CAT.STICKER_TITAN, acquisitionType: 'GERADO', acquiredAt: day('17'), tradeUnlockAt: day('24'),
    });
    expectError(await undo(operation.id), 409, 'OPERATION_ALREADY_UNDONE');
    expect((await post(`/api/items/${slab.id}/unseal-slab`, {})).status).toBe(201); // dá para retirar de novo
  });

  test('itemStats: slab no consumedCount da chave dele, sticker no estoque da chave do sticker (sem contagem dupla); venda em Estatísticas', async () => {
    const original = await sticker();
    const { slabItem } = await seal(original.id, day('12'));
    const { stickerItem } = await unseal(slabItem.id, { unsealedAt: day('13'), tradeUnlockAt: day('13') });
    const stock = (await get('/api/items')).body.data.items;
    expect(stock.map((i) => i.name)).toEqual([STICKER_NAME]);
    expect(stock[0].stats).toMatchObject({ consumedCount: 1, avgPurchaseCostUsdCents: 400 });
    const consumed = (await get('/api/items?status=CONSUMIDO')).body.data.items;
    expect(consumed.find((i) => i.name === SLAB_NAME).stats.consumedCount).toBe(1);

    const sold = await sell(stickerItem.id, 1000, day('18'));
    expect(sold.status).toBe(200);
    expect(sold.body.data.sale.saleProfitUsdCents).toBe(sold.body.data.sale.netReceivedCents - 400);
    const sales = (await get('/api/items/sales')).body.data;
    expect(sales.items.map((i) => i.id)).toEqual([stickerItem.id]);
    expect(sales.summary.totalPurchaseCostUsdCents).toBe(400);
    const stats = (await get('/api/items/sales-stats')).body.data;
    expect(stats.groups.map((g) => [g.name, g.soldCount, g.avgPurchaseCostUsdCents])).toEqual([[STICKER_NAME, 1, 400]]);
  });
});

describe('origens do slab', () => {
  test('o slab vazio consumido pela selagem não é retirado (ITEM_CONSUMED)', async () => {
    const original = await sticker();
    const { emptySlabItemId } = await seal(original.id, day('12'));
    expectError(await post(`/api/items/${emptySlabItemId}/unseal-slab`, {}), 409, 'ITEM_CONSUMED');
    expect((await itemOf(emptySlabItemId)).slabUnseal).toBeNull();
  });

  const detachFrom = async (weaponId, componentId, body) => {
    const res = await post(`/api/items/${weaponId}/components/${componentId}/detach`, body);
    expect([res.status, res.body.error]).toEqual([201, undefined]);
    return res.body.data;
  };

  test('separado da arma que "veio junto" (SPLIT, divisão ímpar): custo da parte; a separação fica bloqueada enquanto a retirada vale', async () => {
    const ak = await createItemViaApi(app, akBody({ purchasePriceCents: 1001, components: [{ kind: 'STICKER_SLAB', catalogId: CAT.STICKER_TITAN, pattern: 9 }] }));
    const component = ak.components.find((c) => c.kind === 'STICKER_SLAB');
    const split = await detachFrom(ak.id, component.id, { detachedAt: day('15'), hangingShareBp: 3333 });
    const slab = split.detachedItem;
    expect(slab.slabUnseal).toEqual({ allowed: true });
    const before = await numbers();
    const { operation, stickerItem } = await unseal(slab.id, { unsealedAt: day('16') });
    expect(stickerItem.cost.effectiveUsdCents).toBe(slab.cost.effectiveUsdCents);
    expect(stickerItem.cost.effectiveUsdCents + (await itemOf(ak.id)).cost.effectiveUsdCents).toBe(1001);
    expect(await numbers()).toEqual(before);
    expectError(await undo(split.operation.id), 409, 'OPERATION_UNDO_BLOCKED', { params: { reason: 'NOT_LATEST', operationId: operation.id, itemId: slab.id } });
    expect((await undo(operation.id)).status).toBe(200);
    expect((await undo(split.operation.id)).status).toBe(200);
  });

  test('aplicado do estoque e separado (RETURN): a mesma unidade é retirada, com o custo dela', async () => {
    const slab = await makeSlab({ purchasePriceCents: 777 });
    const ak = await createItemViaApi(app, akBody());
    const applied = (await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: slab.id, pattern: 4, appliedAt: day('14') })).body.data;
    const component = applied.item.components.find((c) => c.kind === 'STICKER_SLAB');
    const back = await detachFrom(ak.id, component.id, { detachedAt: day('15') });
    expect(back.detachedItem.id).toBe(slab.id);
    const { operation, stickerItem } = await unseal(slab.id, { unsealedAt: day('16') });
    expect(stickerItem.cost.effectiveUsdCents).toBe(777);
    expect((await itemOf(ak.id)).cost.effectiveUsdCents).toBe(1000);
    expectError(await undo(back.operation.id), 409, 'OPERATION_UNDO_BLOCKED', { params: { reason: 'NOT_LATEST', operationId: operation.id, itemId: slab.id } });
    expect((await undo(operation.id)).status).toBe(200);
    expect((await undo(back.operation.id)).status).toBe(200);
    expect((await undo(applied.operation.id)).status).toBe(200);
  });

  test('pendurado na arma não é retirado (é componente; a unidade consumida responde ITEM_CONSUMED)', async () => {
    const slab = await makeSlab();
    const ak = await createItemViaApi(app, akBody());
    await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: slab.id, pattern: 4, appliedAt: day('14') }).expect(201);
    expectError(await post(`/api/items/${slab.id}/unseal-slab`, {}), 409, 'ITEM_CONSUMED');
    expect((await itemOf(ak.id)).slabUnseal).toBeNull();
  });
});

describe('encadeamento e desfazer da mais recente para a mais antiga', () => {
  test('selar -> retirar -> selar -> retirar -> aplicar numa arma; custo acumula os dois slabs vazios; tudo volta ao estado inicial', async () => {
    const original = await sticker();
    const ak = await createItemViaApi(app, akBody());
    const initial = snapshot();
    const initialNumbers = await numbers();

    const s1 = await seal(original.id, day('12'));
    const u1 = await unseal(s1.slabItem.id, { unsealedAt: day('13'), tradeUnlockAt: day('13') });
    expect(u1.stickerItem.cost.effectiveUsdCents).toBe(200 + 200);
    const s2 = await seal(u1.stickerItem.id, day('14'));
    const u2 = await unseal(s2.slabItem.id, { unsealedAt: day('15'), tradeUnlockAt: day('15') });
    expect(u2.stickerItem.cost.effectiveUsdCents).toBe(200 + 200 + 200);
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: u2.stickerItem.id, slot: 0, appliedAt: day('16') });
    expect(applied.status).toBe(201);
    expect(applied.body.data.item.cost.effectiveUsdCents).toBe(1000 + 600);
    const chainNumbers = await numbers();
    expect(chainNumbers.real).toBe(initialNumbers.real);
    expect(chainNumbers.stock).toBe(initialNumbers.stock + 400); // os dois slabs vazios pagos na Steam

    // Fora de ordem: bloqueado.
    for (const op of [s1.operation, u1.operation, s2.operation, u2.operation]) {
      expectError(await undo(op.id), 409, 'OPERATION_UNDO_BLOCKED');
    }
    for (const op of [applied.body.data.operation, u2.operation, s2.operation, u1.operation, s1.operation]) {
      expect([(await undo(op.id)).status, op.kind]).toEqual([200, op.kind]);
    }
    expect(snapshot()).toEqual(initial);
    expect(await numbers()).toEqual(initialNumbers);
  });

  test('bloqueios: sticker vendido (TARGET_SOLD; "desfazer venda" libera), selado de novo (NOT_LATEST)', async () => {
    const slab = await makeSlab();
    const first = await unseal(slab.id, { unsealedAt: day('15'), tradeUnlockAt: day('15') });
    expect((await sell(first.stickerItem.id, 900, day('18'))).status).toBe(200);
    expectError(await undo(first.operation.id), 409, 'OPERATION_UNDO_BLOCKED', { params: { reason: 'TARGET_SOLD', itemId: first.stickerItem.id } });
    expect((await post(`/api/items/${first.stickerItem.id}/unsell`, {})).status).toBe(200);
    const sealed = await seal(first.stickerItem.id, day('16'));
    expectError(await undo(first.operation.id), 409, 'OPERATION_UNDO_BLOCKED', {
      params: { reason: 'NOT_LATEST', operationId: sealed.operation.id, itemId: first.stickerItem.id },
    });
    const [history] = (await get(`/api/items/${first.stickerItem.id}/operations`)).body.data.filter((o) => o.id === first.operation.id);
    expect(history).toMatchObject({ undoable: false, undoBlockedReason: 'NOT_LATEST' });
    expect((await undo(sealed.operation.id)).status).toBe(200);
    expect((await undo(first.operation.id)).status).toBe(200);
  });

  test('a selagem que criou o slab fica bloqueada com a retirada ativa e é desfeita depois de a retirada ser desfeita', async () => {
    const original = await sticker({ acquiredAt: ACQUIRED });
    const sealed = await seal(original.id, day('12'));
    const opened = await unseal(sealed.slabItem.id, { unsealedAt: day('13') });
    expectError(await undo(sealed.operation.id), 409, 'OPERATION_UNDO_BLOCKED', {
      params: { reason: 'NOT_LATEST', operationId: opened.operation.id, itemId: sealed.slabItem.id },
    });
    expect((await undo(opened.operation.id)).status).toBe(200);
    expect((await undo(sealed.operation.id)).status).toBe(200);
    expect((await itemOf(original.id)).status).toBe('EM_ESTOQUE');
    expect((await get(`/api/items/${sealed.slabItem.id}`)).status).toBe(404);
  });
});
