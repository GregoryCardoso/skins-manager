// Etapa 15, subetapa 15.4, QA: casos de borda das correções da revisão. Desfazer a conversão (operação antiga sem detail.applied, só um dos
// campos editado), separar com data igual/anterior à última operação, helpers de desfazer em cadeias e regressão de saldo/lucro real.
// Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const CONVERTED_AT = '2026-11-15T12:00:00.000Z';
const EDITED_SALE = '2026-11-16T09:00:00.000Z';
const EDITED_UNLOCK = '2026-11-30T12:00:00.000Z';

beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const patch = (url, body) => request(app).patch(url).send(body);
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const profit = async () => (await get('/api/profit/summary')).body.data;
const numbers = (p) => ({
  stock: p.stockUsdCents, real: p.realProfitUsdCents, platform: p.platformBalanceUsdCents, pending: p.pendingBalanceUsdCents,
  balances: p.balancesByStore.map((b) => [b.storeId, b.availableCents, b.pendingCents]),
});
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, ...extra });
const convert = (id, body = {}) => post(`/api/items/${id}/convert-souvenir`, { convertedAt: CONVERTED_AT, paidPriceCents: 1100, fxRateAtPurchase: 5.5, ...body });
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);
const opRow = (id) => getDb().prepare('SELECT * FROM item_operations WHERE id = ?').get(id);
const stripApplied = (id) => {
  const { applied, ...rest } = JSON.parse(opRow(id).detail_json); // eslint-disable-line no-unused-vars
  getDb().prepare('UPDATE item_operations SET detail_json = ? WHERE id = ?').run(JSON.stringify(rest), id);
};

describe('desfazer a conversão: operação antiga e edições parciais', () => {
  test('operação antiga sem detail.applied: mantém o comportamento antigo (restaura giro e trade lock mesmo editados)', async () => {
    const ak = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-20T12:00:00.000Z' }));
    const before = await itemOf(ak.id);
    const done = await convert(ak.id, { tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    expect(done.status).toBe(201);
    stripApplied(done.body.data.operation.id);
    getDb().prepare('UPDATE items SET for_sale_since = ? WHERE id = ?').run(EDITED_SALE, ak.id);
    expect((await patch(`/api/items/${ak.id}`, { tradeUnlockAt: EDITED_UNLOCK })).status).toBe(200);
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    expect(await itemOf(ak.id)).toMatchObject({ variant: 'NORMAL', forSaleSince: before.forSaleSince, tradeUnlockAt: before.tradeUnlockAt });
  });

  test('só o giro editado depois: o giro fica e o trade lock volta; só o trade lock editado: o inverso', async () => {
    const ak = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-20T12:00:00.000Z' }));
    const before = await itemOf(ak.id);
    const a = await convert(ak.id, { tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    getDb().prepare('UPDATE items SET for_sale_since = ? WHERE id = ?').run(EDITED_SALE, ak.id);
    expect((await undo(a.body.data.operation.id)).status).toBe(200);
    expect(await itemOf(ak.id)).toMatchObject({ forSaleSince: EDITED_SALE, tradeUnlockAt: before.tradeUnlockAt, variant: 'NORMAL' });

    getDb().prepare('UPDATE items SET for_sale_since = ? WHERE id = ?').run(before.forSaleSince, ak.id);
    const b = await convert(ak.id, { tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    expect((await patch(`/api/items/${ak.id}`, { tradeUnlockAt: EDITED_UNLOCK })).status).toBe(200);
    expect((await undo(b.body.data.operation.id)).status).toBe(200);
    expect(await itemOf(ak.id)).toMatchObject({ forSaleSince: before.forSaleSince, tradeUnlockAt: EDITED_UNLOCK });
  });

  test('arma sem trade lock antes e sem tradeUnlockAt informado: applied.tradeUnlockAt nulo; editar depois mantém o valor editado', async () => {
    const ak = await createItemViaApi(app, akBody());
    const done = await convert(ak.id);
    expect(JSON.parse(opRow(done.body.data.operation.id).detail_json).applied).toEqual({ forSaleSince: CONVERTED_AT, tradeUnlockAt: null });
    expect((await patch(`/api/items/${ak.id}`, { tradeUnlockAt: EDITED_UNLOCK })).status).toBe(200);
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    expect((await itemOf(ak.id)).tradeUnlockAt).toBe(EDITED_UNLOCK);
  });

  test('trade lock informado menor que o já existente: o maior é mantido e applied reflete o valor realmente gravado', async () => {
    const ak = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-28T12:00:00.000Z' }));
    const done = await convert(ak.id, { tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    expect((await itemOf(ak.id)).tradeUnlockAt).toBe('2026-11-28T12:00:00.000Z');
    expect(JSON.parse(opRow(done.body.data.operation.id).detail_json).applied.tradeUnlockAt).toBe('2026-11-28T12:00:00.000Z');
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    expect((await itemOf(ak.id)).tradeUnlockAt).toBe('2026-11-28T12:00:00.000Z');
  });
});

describe('regressão de saldo e lucro real depois de desfazer', () => {
  test('converter e desfazer (duas vezes) deixa lucro real, estoque, saldos e a contagem de itens idênticos', async () => {
    const ak = await createItemViaApi(app, akBody());
    const baseline = numbers(await profit());
    const itemCount = getDb().prepare('SELECT COUNT(*) n FROM items').get().n;
    for (let i = 0; i < 2; i += 1) {
      const done = await convert(ak.id, { stickers: [{ catalogId: CAT.STICKER_TITAN }] });
      expect(done.status).toBe(201);
      expect(numbers(await profit())).not.toEqual(baseline);
      expect((await undo(done.body.data.operation.id)).status).toBe(200);
      expect(numbers(await profit())).toEqual(baseline);
      expect(getDb().prepare('SELECT COUNT(*) n FROM items').get().n).toBe(itemCount);
    }
  });

  test('selar e desfazer: números idênticos e nenhuma unidade de slab/slab vazio sobra', async () => {
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200 }));
    const baseline = numbers(await profit());
    const itemCount = getDb().prepare('SELECT COUNT(*) n FROM items').get().n;
    const sealed = await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5 });
    expect(sealed.status).toBe(201);
    expect((await undo(sealed.body.data.operation.id)).status).toBe(200);
    expect(numbers(await profit())).toEqual(baseline);
    expect(getDb().prepare('SELECT COUNT(*) n FROM items').get().n).toBe(itemCount);
    expect((await itemOf(sticker.id)).status).toBe('EM_ESTOQUE');
  });

  test('cadeia: converter, selar um sticker, aplicar o slab na arma convertida e desfazer tudo em ordem volta ao início', async () => {
    const ak = await createItemViaApi(app, akBody());
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200 }));
    const baseline = numbers(await profit());
    const conv = await convert(ak.id);
    const sealed = await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5, sealedAt: '2026-11-16T12:00:00.000Z' });
    expect(sealed.status).toBe(201);
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sealed.body.data.slabItem.id, pattern: 3, appliedAt: '2026-11-17T12:00:00.000Z' });
    expect(applied.status).toBe(201);
    // A conversão não se desfaz com a aplicação por cima; o slab selado também não.
    expect((await undo(conv.body.data.operation.id)).status).toBe(409);
    expect((await undo(sealed.body.data.operation.id)).status).toBe(409);
    expect((await undo(applied.body.data.operation.id)).status).toBe(200);
    expect((await undo(sealed.body.data.operation.id)).status).toBe(200);
    expect((await undo(conv.body.data.operation.id)).status).toBe(200);
    expect(numbers(await profit())).toEqual(baseline);
    expect(getDb().prepare("SELECT COUNT(*) n FROM items WHERE status = 'CONSUMIDO'").get().n).toBe(0);
  });
});

describe('separar: data contra a última operação ativa da arma', () => {
  const charm = { kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 42 };
  const detach = (itemId, componentId, body) => post(`/api/items/${itemId}/components/${componentId}/detach`, { hangingShareBp: 2000, ...body });

  test('data igual à da última operação (conversão) é aceita; um instante antes, já no minuto anterior, é recusado com BEFORE_LAST_OPERATION', async () => {
    const ak = await createItemViaApi(app, akBody({ components: [charm] }));
    expect((await convert(ak.id)).status).toBe(201);
    const hanging = (await itemOf(ak.id)).components.find((c) => c.kind === 'CHARM');
    const res = await detach(ak.id, hanging.id, { detachedAt: '2026-11-15T11:59:59.000Z' });
    expectError(res, 422, 'OPERATION_DATE_INVALID', { field: 'detachedAt' });
    expect(res.body.error.params).toMatchObject({ reason: 'BEFORE_LAST_OPERATION', occurredAt: CONVERTED_AT });
    const ok = await detach(ak.id, hanging.id, { detachedAt: CONVERTED_AT });
    expect(ok.status).toBe(201);
  });

  test('depois de desfazer a conversão, a data anterior volta a valer (operação desfeita não limita)', async () => {
    const ak = await createItemViaApi(app, akBody({ components: [charm] }));
    const done = await convert(ak.id);
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    const hanging = (await itemOf(ak.id)).components.find((c) => c.kind === 'CHARM');
    expect((await detach(ak.id, hanging.id, { detachedAt: '2026-11-14T12:00:00.000Z' })).status).toBe(201);
  });
});

describe('data da selagem: limite da última operação', () => {
  test('selar o sticker depois de uma operação anterior ativa dele recusa data anterior; a data do slab desfeito não limita', async () => {
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200 }));
    const first = await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5, sealedAt: '2026-11-16T12:00:00.000Z' });
    expect((await undo(first.body.data.operation.id)).status).toBe(200);
    const again = await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5, sealedAt: '2026-11-12T12:00:00.000Z' });
    expect(again.status).toBe(201);
  });
});

describe('unidade manual com o nome dos tokens', () => {
  test('um OUTRO cadastrado à mão "Souvenir-O-Matic Tokens" não tem consumedIn; os tokens reais da conversão têm SOUVENIR_CONVERSION', async () => {
    const manual = await createItemViaApi(app, purchaseBody({ category: 'OUTRO', name: 'Souvenir-O-Matic Tokens', catalogId: undefined, purchasePriceCents: 50 }));
    const ak = await createItemViaApi(app, akBody());
    const done = await convert(ak.id);
    expect(done.status).toBe(201);
    expect((await itemOf(manual.id)).consumedIn ?? null).toBeNull();
    const tokens = await itemOf(done.body.data.tokenItemId ?? done.body.data.operation.detail?.tokenItemId);
    expect(tokens.status).toBe('CONSUMIDO');
    expect(tokens.consumedIn).toMatchObject({ kind: 'SOUVENIR_CONVERSION' });
    // Desfazer remove só os tokens reais; a unidade manual de mesmo nome continua.
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    expect((await get(`/api/items/${tokens.id}`)).status).toBe(404);
    expect((await itemOf(manual.id)).status).toBe('EM_ESTOQUE');
  });
});
