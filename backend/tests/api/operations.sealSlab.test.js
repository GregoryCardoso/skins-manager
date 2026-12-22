// Etapa 15, subetapa 15.3 (D401 a D410): selar no Sticker Slab pela API: elegibilidade, pagamento do slab vazio na Steam, datas, números
// (custo, saldo da Steam, lucro real), encadeamento com o "Aplicar do estoque", desfazer e proteções. Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const ItemOperation = require('../../src/models/ItemOperation');
const { sealEligibility, slabSealView, slabNameFor, EMPTY_SLAB_NAME } = require('../../src/services/operations/slabSealRules');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const ACQUIRED = '2026-11-10T12:00:00.000Z';
const SEALED_AT = '2026-11-15T12:00:00.000Z';
const SLAB_NAME = 'Sticker Slab | Titan | Katowice 2014';

beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam')); // Steam em BRL
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const patch = (url, body) => request(app).patch(url).send(body);
const del = (url) => request(app).delete(url);
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const profit = async () => (await get('/api/profit/summary')).body.data;
const balanceOf = (p, name) => p.balancesByStore.find((b) => b.storeName === name).availableCents;
const setRate = (rate) => request(app).put('/api/settings/fx-rate').send({ usdBrlRate: rate });
const stickerBody = (extra = {}) => purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200, ...extra });
const seal = (id, body = {}) => post(`/api/items/${id}/seal-slab`, { sealedAt: SEALED_AT, paidPriceCents: 1100, fxRateAtPurchase: 5.5, ...body });
const operationsOf = async (id) => (await get(`/api/items/${id}/operations`)).body.data;
const emptySlabsOf = async () => (await get('/api/items?status=CONSUMIDO')).body.data.items.filter((i) => i.name === EMPTY_SLAB_NAME);
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);
const setSteam = (id) => request(app).put('/api/settings/steam-store').send({ storeId: id });
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, ...extra });

describe('regras puras', () => {
  const entry = { id: 'sticker-1', category: 'STICKER', name: 'Sticker | Titan | Katowice 2014' };
  test('slabNameFor e sealEligibility', () => {
    expect(slabNameFor(entry)).toBe(SLAB_NAME);
    expect(slabNameFor({ ...entry, category: 'PINGENTE' })).toBeNull();
    expect(slabNameFor({ ...entry, name: 'Titan' })).toBeNull();
    expect(slabNameFor(null)).toBeNull();
    const item = { category: 'STICKER', catalogId: 'sticker-1' };
    expect(sealEligibility(item, { catalogEntry: entry })).toEqual({ allowed: true, reason: null });
    expect(sealEligibility({ ...item, category: 'OUTRO' }, { catalogEntry: entry })).toEqual({ allowed: false, reason: 'CATEGORY' });
    expect(sealEligibility({ ...item, catalogId: null }, { catalogEntry: null })).toEqual({ allowed: false, reason: 'CATALOG_REQUIRED' });
    expect(sealEligibility(item, { catalogEntry: null })).toEqual({ allowed: false, reason: 'NAME_NOT_SUPPORTED' });
    expect(sealEligibility(item, { catalogEntry: { ...entry, name: 'Titan' } })).toEqual({ allowed: false, reason: 'NAME_NOT_SUPPORTED' });
    expect(sealEligibility(item, { catalogEntry: { ...entry, id: 'outro' } })).toEqual({ allowed: false, reason: 'NAME_NOT_SUPPORTED' });
    // Conferência do reconhecimento do nome pelo catálogo: tem de voltar para a mesma entrada.
    expect(sealEligibility(item, { catalogEntry: entry, findExactMatch: () => entry })).toEqual({ allowed: true, reason: null });
    expect(sealEligibility(item, { catalogEntry: entry, findExactMatch: () => null })).toEqual({ allowed: false, reason: 'NAME_NOT_SUPPORTED' });
    expect(sealEligibility(item, { catalogEntry: entry, findExactMatch: () => ({ id: 'duplicado' }) })).toEqual({ allowed: false, reason: 'NAME_NOT_SUPPORTED' });
  });
  test('slabSealView: nulo fora de sticker em estoque', () => {
    const item = { status: 'EM_ESTOQUE', category: 'STICKER', catalogId: 'sticker-1' };
    expect(slabSealView(item, entry)).toEqual({ allowed: true });
    expect(slabSealView({ ...item, catalogId: null }, null)).toEqual({ allowed: false, reason: 'CATALOG_REQUIRED' });
    expect(slabSealView(item, null)).toEqual({ allowed: false, reason: 'NAME_NOT_SUPPORTED' });
    expect(slabSealView({ ...item, category: 'SKIN' }, entry)).toBeNull();
    expect(slabSealView({ ...item, status: 'VENDIDO' }, entry)).toBeNull();
    expect(slabSealView({ ...item, status: 'CONSUMIDO' }, entry)).toBeNull();
  });
});

describe('selar: efeitos e números', () => {
  test('sticker vira slab, slab vazio é pago na Steam, o custo soma, o lucro real não muda; desfazer devolve tudo', async () => {
    await setRate(5.5);
    await post('/api/deposits', { storeId: storeId('CSFloat'), amountStoreCents: 100000, depositedAt: '2026-11-01T12:00:00.000Z' });
    const sticker = await createItemViaApi(app, stickerBody({ tradeUnlockAt: '2026-11-12T12:00:00.000Z' }));
    const before = await profit();
    const stickerBefore = await itemOf(sticker.id);
    expect(stickerBefore.slabSeal).toEqual({ allowed: true });

    const res = await seal(sticker.id, { tradeUnlockAt: '2026-11-22T12:00:00.000Z', note: ' meu slab ' });
    expect(res.status).toBe(201);
    const { operation, slabItem, stickerItemId, emptySlabItemId } = res.body.data;
    expect(stickerItemId).toBe(sticker.id);
    expect(operation).toMatchObject({ kind: 'SEAL_SLAB', outcome: 'TRANSFERRED', occurredAt: SEALED_AT, undoneAt: null, note: 'meu slab' });
    expect(slabItem).toMatchObject({
      name: SLAB_NAME, category: 'OUTRO', acquisitionType: 'GERADO', acquiredAt: SEALED_AT, status: 'EM_ESTOQUE', saleState: 'FOR_SALE',
      tradeUnlockAt: '2026-11-22T12:00:00.000Z', slabSeal: null,
      generatedFrom: { operationId: operation.id, kind: 'SEAL_SLAB', containerName: stickerBefore.name, keyName: null },
    });
    expect(slabItem.cost).toMatchObject({ ownUsdCents: 0, inheritedUsdCents: 400, effectiveUsdCents: 400, estimated: true, hasOperationCost: true });

    // O sticker some do estoque (consumido) e o slab vazio é uma COMPRA na Steam já consumida.
    expect(await itemOf(sticker.id)).toMatchObject({
      status: 'CONSUMIDO', consumedAt: SEALED_AT, slabSeal: null, tradeUnlockAt: '2026-11-12T12:00:00.000Z',
      consumedIn: { operationId: operation.id, kind: 'SEAL_SLAB', targetItemId: slabItem.id, targetName: SLAB_NAME, lost: false },
    });
    expect(await itemOf(emptySlabItemId)).toMatchObject({
      name: 'Sticker Slab', category: 'OUTRO', acquisitionType: 'COMPRA', purchaseStoreId: storeId('Steam'), purchasePriceCents: 1100, purchaseCurrency: 'BRL',
      fxRateAtPurchase: 5.5, acquiredAt: SEALED_AT, status: 'CONSUMIDO', consumedAt: SEALED_AT, consumedIn: { kind: 'SEAL_SLAB', targetItemId: slabItem.id },
    });
    expect((await emptySlabsOf()).map((i) => i.id)).toEqual([emptySlabItemId]);
    const inStock = (await get('/api/items')).body.data.items.map((i) => i.id);
    expect(inStock).toContain(slabItem.id);
    expect(inStock).not.toContain(sticker.id);
    expect(inStock).not.toContain(emptySlabItemId);

    // Números: a Steam cai o valor pago, o estoque sobe o custo do slab vazio (US$ 2,00) e o lucro real fica igual.
    const after = await profit();
    expect(balanceOf(after, 'Steam') - balanceOf(before, 'Steam')).toBe(-1100);
    expect(after.stockUsdCents - before.stockUsdCents).toBe(200);
    expect(after.realProfitUsdCents).toBe(before.realProfitUsdCents);
    expect(balanceOf(after, 'CSFloat')).toBe(balanceOf(before, 'CSFloat'));

    // Histórico do slab e do sticker.
    const [entry] = await operationsOf(slabItem.id);
    expect(entry).toMatchObject({ kind: 'SEAL_SLAB', role: 'CREATED', undoable: true, undoBlockedReason: null });
    expect(entry.detail.seal).toMatchObject({
      stickerItemId: sticker.id, slabItemId: slabItem.id, payment: { priceCents: 1100, currency: 'BRL', fxRate: 5.5, storeId: storeId('Steam') }, paymentUndone: false,
    });
    expect(entry.counterparts.map((c) => [c.itemId, c.role]).sort()).toEqual([[emptySlabItemId, 'CONSUMED'], [sticker.id, 'CONSUMED']].sort());
    expect((await operationsOf(sticker.id))[0]).toMatchObject({ kind: 'SEAL_SLAB', role: 'CONSUMED' });

    // Desfazer.
    const undone = await undo(operation.id);
    expect(undone.status).toBe(200);
    expect(undone.body.data.removedItemIds.sort()).toEqual([slabItem.id, emptySlabItemId].sort());
    const restored = await itemOf(sticker.id);
    expect(restored).toMatchObject({ status: 'EM_ESTOQUE', consumedAt: null, tradeUnlockAt: '2026-11-12T12:00:00.000Z', forSaleSince: stickerBefore.forSaleSince, offSaleAt: stickerBefore.offSaleAt, slabSeal: { allowed: true } });
    expect(restored.cost.effectiveUsdCents).toBe(200);
    expect((await get(`/api/items/${slabItem.id}`)).status).toBe(404);
    expect((await get(`/api/items/${emptySlabItemId}`)).status).toBe(404);
    const back = await profit();
    expect(balanceOf(back, 'Steam')).toBe(balanceOf(before, 'Steam'));
    expect(back.stockUsdCents).toBe(before.stockUsdCents);
    expect(back.realProfitUsdCents).toBe(before.realProfitUsdCents);
    const [history] = await operationsOf(sticker.id);
    expect(history.undoneAt).not.toBeNull();
    expect(history.detail.seal).toMatchObject({ payment: { priceCents: 1100, currency: 'BRL', fxRate: 5.5, storeId: storeId('Steam') }, paymentUndone: true });
    expect(history.detail.undoneGenerated).toMatchObject({ name: SLAB_NAME, acquisitionType: 'GERADO' });
    expectError(await undo(operation.id), 409, 'OPERATION_ALREADY_UNDONE');
    // Selar de novo depois do desfazer funciona.
    expect((await seal(sticker.id, { sealedAt: '2026-11-16T12:00:00.000Z' })).status).toBe(201);
  });

  test('sticker GANHEI: o custo do slab é só o do slab vazio; Steam em USD não recebe cotação; valor 0 aceito', async () => {
    await setRate(5);
    const gift = await createItemViaApi(app, { catalogId: CAT.STICKER_TITAN, acquisitionType: 'GANHEI', acquiredAt: ACQUIRED });
    const res = await seal(gift.id, { paidPriceCents: 0, fxRateAtPurchase: 5 });
    expect(res.status).toBe(201);
    expect(res.body.data.slabItem.cost).toMatchObject({ effectiveUsdCents: 0 });
    const usdSteam = await post('/api/stores', { name: 'SteamUSD', currency: 'USD', saleFeeType: 'DEDUCTED', saleFeeRate: 0.05 });
    expect((await setSteam(usdSteam.body.data.id)).status).toBe(200);
    const other = await createItemViaApi(app, stickerBody({ catalogId: CAT.STICKER_CROWN }));
    expectError(await seal(other.id, { paidPriceCents: 300, fxRateAtPurchase: 5 }), 400, 'FX_RATE_NOT_ALLOWED');
    const ok = await seal(other.id, { paidPriceCents: 300, fxRateAtPurchase: undefined });
    expect(ok.status).toBe(201);
    expect(ok.body.data.slabItem.cost).toMatchObject({ effectiveUsdCents: 500, estimated: false });
  });

  test('preço mínimo e lucro da venda do slab usam o custo efetivo; vender bloqueia o desfazer e "desfazer venda" libera', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const { operation, slabItem } = (await seal(sticker.id)).body.data;
    const view = await itemOf(slabItem.id);
    expect(view.minPrices).not.toBeNull();
    const sold = await post(`/api/items/${slabItem.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 1000, soldAt: '2026-11-18T12:00:00.000Z' });
    expect(sold.status).toBe(200);
    expect(sold.body.data.sale.saleProfitUsdCents).toBe(sold.body.data.sale.netReceivedCents - 400);
    expectError(await undo(operation.id), 409, 'OPERATION_UNDO_BLOCKED', { params: { reason: 'TARGET_SOLD', itemId: slabItem.id } });
    expect((await post(`/api/items/${slabItem.id}/unsell`, {})).status).toBe(200);
    expect((await undo(operation.id)).status).toBe(200);
  });

  test('itemStats e agrupamento: sticker no consumedCount, slab entra na chave do slab, slab vazio no consumedCount da chave "sticker slab"', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    await seal(sticker.id);
    const items = (await get('/api/items')).body.data.items;
    expect(items.map((i) => i.name)).toContain(SLAB_NAME);
    expect(items.find((i) => i.name === SLAB_NAME).stats).toMatchObject({ unitCount: 1, avgPurchaseCostUsdCents: 400 });
    expect(items.find((i) => i.name === SLAB_NAME).stats.consumedCount).toBe(0);
    const consumed = (await get('/api/items?status=CONSUMIDO')).body.data.items;
    expect(consumed.map((i) => i.name).sort()).toEqual(['Sticker Slab', 'Sticker | Titan | Katowice 2014']);
    expect(consumed.find((i) => i.name === 'Sticker Slab').stats.consumedCount).toBe(1);
    expect(consumed.find((i) => i.name === 'Sticker | Titan | Katowice 2014').stats.consumedCount).toBe(1);
  });
});

describe('seal: elegibilidade e erros', () => {
  test('opções: sticker elegível, com nome do slab, loja Steam, custo e a data mais antiga', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody({ tradeUnlockAt: '2026-11-12T12:00:00.000Z' }));
    const res = await get(`/api/items/${sticker.id}/slab-seal-options`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      eligible: true, reason: null, steamStore: { name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.5, earliestDate: ACQUIRED,
      sticker: { name: 'Sticker | Titan | Katowice 2014', effectiveCostUsdCents: 200, tradeUnlockAt: '2026-11-12T12:00:00.000Z', saleState: 'FOR_SALE' },
      slab: { name: SLAB_NAME },
    });
    expectError(await get('/api/items/99999/slab-seal-options'), 404, 'ITEM_NOT_FOUND');
  });

  test('sticker em trade lock e no holding é aceito', async () => {
    await setRate(5.5);
    const locked = await createItemViaApi(app, stickerBody({ tradeUnlockAt: '2026-11-30T12:00:00.000Z' }));
    expect((await seal(locked.id)).status).toBe(201);
    const held = await createItemViaApi(app, stickerBody({ catalogId: CAT.STICKER_CROWN }));
    expect((await post(`/api/items/${held.id}/off-sale`, {})).status).toBeLessThan(300);
    const res = await seal(held.id);
    expect(res.status).toBe(201);
    expect(res.body.data.slabItem.saleState).toBe('FOR_SALE'); // o slab nasce à venda
    expect((await itemOf(held.id)).offSaleAt).not.toBeNull();
  });

  test('categorias e estados que não podem: skin, pingente, slab, vendido, consumido, inexistente', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    expect(await itemOf(ak.id)).toMatchObject({ slabSeal: null });
    expectError(await seal(ak.id), 422, 'SLAB_SEAL_NOT_ALLOWED', { params: { reason: 'CATEGORY', itemId: ak.id } });
    const charm = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CHARM_LIL_AVA }));
    expectError(await seal(charm.id), 422, 'SLAB_SEAL_NOT_ALLOWED', { params: { reason: 'CATEGORY', itemId: charm.id } });
    const slab = await createItemViaApi(app, purchaseBody({ category: 'OUTRO', name: SLAB_NAME, catalogId: undefined }));
    expectError(await seal(slab.id), 422, 'SLAB_SEAL_NOT_ALLOWED', { params: { reason: 'CATEGORY', itemId: slab.id } });
    expect((await get(`/api/items/${ak.id}/slab-seal-options`)).body.data).toMatchObject({ eligible: false, reason: 'CATEGORY' });

    const sold = await createItemViaApi(app, stickerBody());
    await post(`/api/items/${sold.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 300, soldAt: '2026-11-18T12:00:00.000Z' });
    expectError(await seal(sold.id), 409, 'ITEM_NOT_IN_STOCK');
    expect((await get(`/api/items/${sold.id}/slab-seal-options`)).body.data).toMatchObject({ eligible: false, reason: 'NOT_IN_STOCK' });

    const done = await createItemViaApi(app, stickerBody());
    await seal(done.id);
    expectError(await seal(done.id), 409, 'ITEM_CONSUMED');
    expect((await get(`/api/items/${done.id}/slab-seal-options`)).body.data).toMatchObject({ eligible: false, reason: 'CONSUMED' });
    expectError(await seal(99999), 404, 'ITEM_NOT_FOUND');
  });

  test('sticker legado sem catálogo e catálogo removido ou com nome fora do padrão', async () => {
    await setRate(5.5);
    const legacy = await createItemViaApi(app, stickerBody({ catalogId: CAT.STICKER_CROWN }));
    getDb().prepare('UPDATE items SET catalog_id = NULL WHERE id = ?').run(legacy.id);
    expect(await itemOf(legacy.id)).toMatchObject({ slabSeal: { allowed: false, reason: 'CATALOG_REQUIRED' } });
    expectError(await seal(legacy.id), 422, 'SLAB_SEAL_NOT_ALLOWED', { params: { reason: 'CATALOG_REQUIRED', itemId: legacy.id } });
    expect((await get(`/api/items/${legacy.id}/slab-seal-options`)).body.data).toMatchObject({ eligible: false, reason: 'CATALOG_REQUIRED', slab: null });

    const odd = await createItemViaApi(app, stickerBody({ catalogId: CAT.STICKER_TITAN }));
    getDb().prepare("UPDATE catalog_items SET name = 'Titan sem prefixo' WHERE id = ?").run(CAT.STICKER_TITAN);
    expect(await itemOf(odd.id)).toMatchObject({ slabSeal: { allowed: false, reason: 'NAME_NOT_SUPPORTED' } });
    expectError(await seal(odd.id), 422, 'SLAB_SEAL_NOT_ALLOWED', { params: { reason: 'NAME_NOT_SUPPORTED', itemId: odd.id } });
    getDb().prepare('DELETE FROM catalog_items WHERE id = ?').run(CAT.STICKER_TITAN);
    expectError(await seal(odd.id), 422, 'SLAB_SEAL_NOT_ALLOWED', { params: { reason: 'NAME_NOT_SUPPORTED', itemId: odd.id } });
  });
});

describe('seal: pagamento', () => {
  test('sem loja Steam: STEAM_STORE_REQUIRED', async () => {
    const sticker = await createItemViaApi(app, stickerBody());
    await request(app).put('/api/settings/steam-store').send({ storeId: null });
    expectError(await seal(sticker.id), 409, 'STEAM_STORE_REQUIRED');
    expect((await get(`/api/items/${sticker.id}/slab-seal-options`)).body.data).toMatchObject({ eligible: true, steamStore: null });
  });

  test('Steam BRL: sem cotação informada nem nas configurações (FX_RATE_REQUIRED); com a informada ou a padrão', async () => {
    const sticker = await createItemViaApi(app, stickerBody());
    getDb().prepare('UPDATE settings SET usd_brl_rate = NULL').run();
    expect((await get(`/api/items/${sticker.id}/slab-seal-options`)).body.data.defaultFxRate).toBeNull();
    expectError(await seal(sticker.id, { fxRateAtPurchase: undefined }), 400, 'FX_RATE_REQUIRED');
    expect((await seal(sticker.id, { fxRateAtPurchase: 5 })).status).toBe(201);
    await setRate(5.2);
    const other = await createItemViaApi(app, stickerBody({ catalogId: CAT.STICKER_CROWN }));
    const res = await seal(other.id, { fxRateAtPurchase: undefined });
    expect(res.status).toBe(201);
    expect((await itemOf(res.body.data.emptySlabItemId)).fxRateAtPurchase).toBe(5.2);
  });

  test('Steam em JPY: unidade mínima; valor ausente, negativo, decimal e acima do teto', async () => {
    await setRate(5.5);
    const jpy = await post('/api/stores', { name: 'SteamJPY', currency: 'JPY', saleFeeType: 'DEDUCTED', saleFeeRate: 0.05 });
    expect(jpy.status).toBe(201);
    await setSteam(jpy.body.data.id);
    const sticker = await createItemViaApi(app, stickerBody());
    const body = (extra) => ({ sealedAt: SEALED_AT, fxRateAtPurchase: 150, ...extra });
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, body({})), 400, 'PURCHASE_PRICE_REQUIRED');
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, body({ paidPriceCents: -1 })), 400, 'INVALID_AMOUNT');
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, body({ paidPriceCents: 1.5 })), 400, 'INVALID_FIELD', { field: 'paidPriceCents' });
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, body({ paidPriceCents: 1e15 })), 400, 'INVALID_AMOUNT', { field: 'paidPriceCents' });
    expect((await post(`/api/items/${sticker.id}/seal-slab`, body({ paidPriceCents: 300 }))).status).toBe(201);
  });

  test('corpo: campo desconhecido, tipos e observação longa', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5, stickers: [] }), 400, 'UNKNOWN_FIELD');
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5, sealedAt: 5 }), 400, 'INVALID_FIELD', { field: 'sealedAt' });
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5, note: 'x'.repeat(501) }), 422, 'FIELD_TOO_LONG', { field: 'note' });
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 'x' }), 400, 'INVALID_FIELD', { field: 'fxRateAtPurchase' });
    expect(await itemOf(sticker.id)).toMatchObject({ status: 'EM_ESTOQUE' }); // nada gravado
    expect(await emptySlabsOf()).toHaveLength(0);
  });
});

describe('seal: datas', () => {
  test('futura, antes da aquisição, igual à aquisição, antes da operação ativa do sticker e trade lock antes da selagem', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    expectError(await seal(sticker.id, { sealedAt: '2026-11-25T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'sealedAt', params: { reason: 'FUTURE' } });
    expectError(await seal(sticker.id, { sealedAt: '2026-11-09T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'sealedAt', params: { reason: 'BEFORE_SOURCE_ACQUIRED', acquiredAt: ACQUIRED } });
    expectError(await seal(sticker.id, { tradeUnlockAt: '2026-11-14T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'tradeUnlockAt', params: { reason: 'TRADE_UNLOCK_BEFORE_SEALED', tradeUnlockAt: '2026-11-14T12:00:00.000Z' } });
    expect((await seal(sticker.id, { sealedAt: ACQUIRED, tradeUnlockAt: ACQUIRED })).status).toBe(201);
    expect(await emptySlabsOf()).toHaveLength(1);
  });

  test('sticker com operação ativa anterior: a data não pode ser anterior a ela (BEFORE_LAST_OPERATION) e as opções trazem a data mais antiga', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    // Operação ativa do sticker em 14/11 (como a de uma unidade gerada por uma cápsula), criada direto pelo model.
    const op = ItemOperation.createOperation({ kind: 'APPLY_COMPONENT', outcome: 'TRANSFERRED', occurredAt: '2026-11-14T12:00:00.000Z' }, { now: new Date('2026-11-14T12:00:00.000Z') });
    ItemOperation.createLink({ operationId: op.id, itemId: sticker.id, role: 'TARGET', costShareBp: null });
    expect((await get(`/api/items/${sticker.id}/slab-seal-options`)).body.data.earliestDate).toBe('2026-11-14T12:00:00.000Z');
    expectError(await seal(sticker.id, { sealedAt: '2026-11-12T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', {
      field: 'sealedAt', params: { reason: 'BEFORE_LAST_OPERATION', occurredAt: '2026-11-14T12:00:00.000Z' },
    });
    expect((await seal(sticker.id, { sealedAt: '2026-11-14T12:00:00.000Z' })).status).toBe(201);
  });
});

describe('seal: encadeamento com o "Aplicar do estoque"', () => {
  test('o slab selado é candidato, pendura na arma, o custo sobe; desfazer a selagem fica bloqueado até desfazer a aplicação; separar devolve a unidade', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const { operation, slabItem } = (await seal(sticker.id)).body.data;
    const ak = await createItemViaApi(app, akBody());
    const candidates = (await get(`/api/items/${ak.id}/apply-candidates`)).body.data;
    expect(candidates.candidates.map((c) => c.itemId)).toContain(slabItem.id);
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: slabItem.id, pattern: 7, appliedAt: '2026-11-16T12:00:00.000Z' });
    expect(applied.status).toBe(201);
    expect(applied.body.data.item.components.find((c) => c.kind === 'STICKER_SLAB')).toMatchObject({ name: SLAB_NAME, pattern: 7 });
    expect(applied.body.data.item.cost.effectiveUsdCents).toBe(1000 + 400);
    expectError(await undo(operation.id), 409, 'OPERATION_UNDO_BLOCKED', { params: { reason: 'NOT_LATEST', operationId: applied.body.data.operation.id, itemId: slabItem.id } });
    expect((await undo(applied.body.data.operation.id)).status).toBe(200);
    expect((await undo(operation.id)).status).toBe(200);
    expect((await get(`/api/items/${slabItem.id}`)).status).toBe(404);
  });

  test('arma com pendurado ocupado recusa o slab (COMPONENT_LIMIT)', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const { slabItem } = (await seal(sticker.id)).body.data;
    const ak = await createItemViaApi(app, akBody({ components: [{ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 7 }] }));
    const res = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: slabItem.id, pattern: 3 });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.error.code).toMatch(/COMPONENT_LIMIT/);
  });
});

describe('seal: proteções', () => {
  test('slab gerado não troca tipo, loja nem data; sticker e slab vazio consumidos não se editam, vendem nem excluem; excluir o slab é ITEM_IN_OPERATION', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const { slabItem, emptySlabItemId } = (await seal(sticker.id)).body.data;
    expectError(await patch(`/api/items/${slabItem.id}`, { acquisitionType: 'GANHEI' }), 409, 'GENERATED_FIELD_LOCKED', { field: 'acquisitionType' });
    expectError(await patch(`/api/items/${slabItem.id}`, { purchaseStoreId: storeId('CSFloat') }), 409, 'GENERATED_FIELD_LOCKED', { field: 'purchaseStoreId' });
    expectError(await patch(`/api/items/${slabItem.id}`, { purchasePriceCents: 10 }), 422, 'GENERATED_COST_NOT_ALLOWED');
    expectError(await del(`/api/items/${slabItem.id}`), 409, 'ITEM_IN_OPERATION');
    for (const id of [sticker.id, emptySlabItemId]) {
      expectError(await patch(`/api/items/${id}`, { name: 'Outro' }), 409, 'ITEM_CONSUMED');
      expectError(await post(`/api/items/${id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 100, soldAt: '2026-11-18T12:00:00.000Z' }), 409, 'ITEM_CONSUMED');
      expect((await del(`/api/items/${id}`)).status).toBe(409);
    }
    expect((await patch(`/api/items/${slabItem.id}`, { name: 'Slab renomeado' })).status).toBe(200);
  });

  test('trocar a loja Steam e excluí-la com a selagem ativa: STORE_IN_USE', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    await seal(sticker.id);
    const res = await del(`/api/stores/${storeId('Steam')}`);
    expect(res.status).toBe(409);
  });
});
