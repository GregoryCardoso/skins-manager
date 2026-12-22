// Etapa 15, subetapa 15.4 (correções da revisão): aplicação retroativa em arma convertida (limite da última operação), menu "Selar" com nome
// de catálogo duplicado (lote), desfazer a conversão preservando giro e trade lock editados depois, erro de sticker remapeado e de preço
// remapeado na abertura do terminal. Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const CONVERTED_AT = '2026-11-15T12:00:00.000Z';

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
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, ...extra });
const convert = (id, body = {}) => post(`/api/items/${id}/convert-souvenir`, { convertedAt: CONVERTED_AT, paidPriceCents: 1100, fxRateAtPurchase: 5.5, ...body });
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);

describe('limite da última operação nas operações antigas', () => {
  test('aplicar do estoque em arma convertida com data anterior à conversão é recusado (BEFORE_LAST_OPERATION); data igual vale', async () => {
    const ak = await createItemViaApi(app, akBody());
    expect((await convert(ak.id)).status).toBe(201);
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    expectError(
      await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sticker.id, slot: 0, appliedAt: '2026-11-14T12:00:00.000Z' }),
      422, 'OPERATION_DATE_INVALID', { field: 'appliedAt', params: { reason: 'BEFORE_LAST_OPERATION', occurredAt: CONVERTED_AT } }
    );
    const ok = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sticker.id, slot: 0, appliedAt: CONVERTED_AT });
    expect(ok.status).toBe(201);
  });
});

describe('menu "Selar no Sticker Slab" com nome de catálogo duplicado', () => {
  test('o item mostra slabSeal recusado quando o nome do slab volta para outra entrada do catálogo', async () => {
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200 }));
    expect(await itemOf(sticker.id)).toMatchObject({ slabSeal: { allowed: true } });
    const columns = getDb().prepare('PRAGMA table_info(catalog_items)').all().map((c) => c.name);
    const others = columns.filter((c) => c !== 'id').join(', ');
    getDb().prepare(`INSERT INTO catalog_items (id, ${others}) SELECT 'a-duplicado', ${others} FROM catalog_items WHERE id = ?`).run(CAT.STICKER_TITAN);
    expect(await itemOf(sticker.id)).toMatchObject({ slabSeal: { allowed: false, reason: 'NAME_NOT_SUPPORTED' } });
    const list = (await get('/api/items?status=EM_ESTOQUE')).body.data.items.find((i) => i.id === sticker.id);
    expect(list.slabSeal).toEqual({ allowed: false, reason: 'NAME_NOT_SUPPORTED' });
    expectError(
      await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5 }), 422, 'SLAB_SEAL_NOT_ALLOWED', { params: { reason: 'NAME_NOT_SUPPORTED', itemId: sticker.id } }
    );
  });
});

describe('desfazer a conversão com giro e trade lock editados depois', () => {
  test('o que o usuário mudou depois da conversão é mantido; o que não mudou volta ao de antes', async () => {
    const ak = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-20T12:00:00.000Z' }));
    const before = await itemOf(ak.id);
    const done = await convert(ak.id, { tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    expect(done.status).toBe(201);
    expect((await itemOf(ak.id)).forSaleSince).toBe(CONVERTED_AT);
    // Sem edições: tudo volta.
    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    expect(await itemOf(ak.id)).toMatchObject({ variant: 'NORMAL', forSaleSince: before.forSaleSince, tradeUnlockAt: before.tradeUnlockAt });

    // Com edições depois da conversão: o giro e o trade lock editados ficam.
    const again = await convert(ak.id, { tradeUnlockAt: '2026-11-25T12:00:00.000Z' });
    expect(again.status).toBe(201);
    getDb().prepare('UPDATE items SET for_sale_since = ? WHERE id = ?').run('2026-11-16T09:00:00.000Z', ak.id);
    expect((await patch(`/api/items/${ak.id}`, { tradeUnlockAt: '2026-11-30T12:00:00.000Z' })).status).toBe(200);
    expect((await undo(again.body.data.operation.id)).status).toBe(200);
    expect(await itemOf(ak.id)).toMatchObject({ variant: 'NORMAL', forSaleSince: '2026-11-16T09:00:00.000Z', tradeUnlockAt: '2026-11-30T12:00:00.000Z' });
  });
});

describe('erros remapeados para o nome de campo do corpo', () => {
  test('stickers da conversão (components -> stickers) e preço da abertura do terminal (purchasePriceCents -> paidPriceCents)', async () => {
    const ak = await createItemViaApi(app, akBody());
    const six = Array.from({ length: 6 }, () => ({ catalogId: CAT.STICKER_TITAN }));
    expectError(await convert(ak.id, { stickers: six }), 400, 'COMPONENT_LIMIT_EXCEEDED', { field: 'stickers' });
    expectError(await convert(ak.id, { paidPriceCents: undefined }), 400, 'PURCHASE_PRICE_REQUIRED', { field: 'paidPriceCents' });
  });
});
