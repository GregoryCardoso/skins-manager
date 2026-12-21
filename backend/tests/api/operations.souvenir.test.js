// Etapa 15 (D392 a D400): converter em lembrança (Souvenir-O-Matic) pela API: elegibilidade, pagamento em tokens na loja Steam, datas,
// componentes, números (custo, saldo da Steam, lucro real), desfazer e proteções. Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const { conversionEligibility, souvenirConversionView } = require('../../src/services/operations/souvenirRules');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const ACQUIRED = '2026-11-10T12:00:00.000Z';
const CONVERTED_AT = '2026-11-15T12:00:00.000Z';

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
const sticker = (extra = {}) => ({ kind: 'STICKER', catalogId: CAT.STICKER_TITAN, ...extra });
const charm = () => ({ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 7 });
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, ...extra });
const convert = (id, body = {}) => post(`/api/items/${id}/convert-souvenir`, { convertedAt: CONVERTED_AT, paidPriceCents: 1100, fxRateAtPurchase: 5.5, ...body });
const operationsOf = async (id) => (await get(`/api/items/${id}/operations`)).body.data;
const tokensOf = async () => (await get('/api/items?status=CONSUMIDO')).body.data.items.filter((i) => i.name === 'Souvenir-O-Matic Tokens');
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);
const createStore = (name, currency) => post('/api/stores', { name, currency, saleFeeType: 'DEDUCTED', saleFeeRate: 0.05 });
const setSteam = (id) => request(app).put('/api/settings/steam-store').send({ storeId: id });
const componentRows = (item) => item.components.map((c) => [c.kind, c.catalogId, c.slot, c.wear, c.source, c.origin]).sort((a, b) => String(a).localeCompare(String(b)));

describe('regras puras', () => {
  test('conversionEligibility e souvenirConversionView', () => {
    expect(conversionEligibility({ category: 'SKIN', variant: 'NORMAL' })).toEqual({ allowed: true, reason: null });
    expect(conversionEligibility({ category: 'SKIN', variant: 'STATTRAK' })).toEqual({ allowed: false, reason: 'STATTRAK' });
    expect(conversionEligibility({ category: 'SKIN', variant: 'SOUVENIR' })).toEqual({ allowed: false, reason: 'ALREADY_SOUVENIR' });
    expect(conversionEligibility({ category: 'SKIN', variant: null })).toEqual({ allowed: false, reason: 'VARIANT_NOT_INFORMED' });
    for (const category of ['FACA', 'LUVA', 'STICKER', 'CAIXA']) expect(conversionEligibility({ category, variant: 'NORMAL' })).toEqual({ allowed: false, reason: 'CATEGORY' });
    expect(souvenirConversionView({ status: 'EM_ESTOQUE', category: 'SKIN', variant: 'NORMAL' })).toEqual({ allowed: true });
    expect(souvenirConversionView({ status: 'EM_ESTOQUE', category: 'SKIN', variant: null })).toEqual({ allowed: false, reason: 'VARIANT_NOT_INFORMED' });
    expect(souvenirConversionView({ status: 'EM_ESTOQUE', category: 'SKIN', variant: 'STATTRAK' })).toBeNull();
    expect(souvenirConversionView({ status: 'EM_ESTOQUE', category: 'FACA', variant: 'NORMAL' })).toBeNull();
    expect(souvenirConversionView({ status: 'VENDIDO', category: 'SKIN', variant: 'NORMAL' })).toBeNull();
  });
});

describe('converter: efeitos e números', () => {
  test('troca a variante na mesma unidade, paga os tokens na Steam, sobe o custo e não muda o lucro real; desfazer devolve tudo', async () => {
    await setRate(5.5);
    await post('/api/deposits', { storeId: storeId('CSFloat'), amountStoreCents: 100000, depositedAt: '2026-11-01T12:00:00.000Z' });
    const ak = await createItemViaApi(app, akBody({
      tradeUnlockAt: '2026-11-12T12:00:00.000Z', components: [sticker({ slot: 0, wear: 0.1 }), sticker({ catalogId: CAT.STICKER_CROWN, slot: 1 }), charm()],
    }));
    const before = await profit();
    const beforeItem = await itemOf(ak.id);
    expect(beforeItem).toMatchObject({ souvenirConversion: { allowed: true }, convertedToSouvenir: null, variant: 'NORMAL' });

    const res = await convert(ak.id, {
      stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 0 }, { catalogId: CAT.STICKER_TITAN, slot: 1 }, { catalogId: CAT.STICKER_TITAN, slot: 2 }],
      tradeUnlockAt: '2026-11-22T12:00:00.000Z', note: ' major ',
    });
    expect(res.status).toBe(201);
    const { operation, item, tokenItemId } = res.body.data;
    expect(operation).toMatchObject({ kind: 'SOUVENIR_CONVERSION', outcome: 'TRANSFERRED', occurredAt: CONVERTED_AT, undoneAt: null, note: 'major' });
    expect(item).toMatchObject({
      id: ak.id, variant: 'SOUVENIR', forSaleSince: CONVERTED_AT, tradeUnlockAt: '2026-11-22T12:00:00.000Z', acquiredAt: ACQUIRED, floatValue: 0.2, exterior: 'FT',
      purchasePriceCents: 1000, acquisitionType: 'COMPRA', status: 'EM_ESTOQUE', souvenirConversion: null,
      convertedToSouvenir: { operationId: operation.id, occurredAt: CONVERTED_AT },
    });
    expect(item.componentsImportedAt).toBe(CONVERTED_AT);
    expect(item.cost).toMatchObject({ ownUsdCents: 1000, inheritedUsdCents: 200, effectiveUsdCents: 1200, estimated: true, hasOperationCost: true });
    expect(item.components.filter((c) => c.kind === 'STICKER').map((c) => [c.catalogId, c.slot, c.wear, c.source, c.origin])).toEqual([
      [CAT.STICKER_CROWN, 0, null, 'MANUAL', 'CAME_WITH'], [CAT.STICKER_TITAN, 1, null, 'MANUAL', 'CAME_WITH'], [CAT.STICKER_TITAN, 2, null, 'MANUAL', 'CAME_WITH'],
    ]);
    expect(item.components.filter((c) => c.kind === 'CHARM')).toHaveLength(1); // o pendurado fica

    // Tokens: unidade COMPRA na Steam, já consumida pela operação.
    const tokens = await itemOf(tokenItemId);
    expect(tokens).toMatchObject({
      name: 'Souvenir-O-Matic Tokens', category: 'OUTRO', acquisitionType: 'COMPRA', purchaseStoreId: storeId('Steam'), purchasePriceCents: 1100, purchaseCurrency: 'BRL',
      fxRateAtPurchase: 5.5, acquiredAt: CONVERTED_AT, status: 'CONSUMIDO', consumedAt: CONVERTED_AT,
      consumedIn: { operationId: operation.id, kind: 'SOUVENIR_CONVERSION', targetItemId: ak.id, lost: false },
    });
    expect((await tokensOf()).map((t) => t.id)).toEqual([tokenItemId]);
    expect((await get('/api/items')).body.data.items.map((i) => i.id)).not.toContain(tokenItemId);

    // Números: a Steam cai o valor pago, o estoque sobe o mesmo valor (US$ 2,00) e o lucro real fica igual.
    const after = await profit();
    expect(balanceOf(after, 'Steam') - balanceOf(before, 'Steam')).toBe(-1100);
    expect(after.stockUsdCents - before.stockUsdCents).toBe(200);
    expect(after.realProfitUsdCents).toBe(before.realProfitUsdCents);
    expect(balanceOf(after, 'CSFloat')).toBe(balanceOf(before, 'CSFloat'));

    // Histórico.
    const [entry] = await operationsOf(ak.id);
    expect(entry).toMatchObject({ kind: 'SOUVENIR_CONVERSION', role: 'TARGET', undoable: true, undoBlockedReason: null });
    expect(entry.detail.souvenir).toMatchObject({
      previousVariant: 'NORMAL', payment: { priceCents: 1100, currency: 'BRL', fxRate: 5.5, storeId: storeId('Steam') }, paymentUndone: false, tokenItemId,
    });
    expect(entry.detail.souvenir.removedStickers).toHaveLength(2);
    expect(entry.detail.souvenir.addedStickers).toHaveLength(3);
    expect(entry.counterparts).toEqual([expect.objectContaining({ itemId: tokenItemId, role: 'CONSUMED', name: 'Souvenir-O-Matic Tokens' })]);

    // Desfazer.
    const undone = await undo(operation.id);
    expect(undone.status).toBe(200);
    expect(undone.body.data.removedItemIds).toEqual([tokenItemId]);
    const restored = await itemOf(ak.id);
    expect(restored).toMatchObject({ variant: 'NORMAL', forSaleSince: beforeItem.forSaleSince, tradeUnlockAt: '2026-11-12T12:00:00.000Z', convertedToSouvenir: null, souvenirConversion: { allowed: true } });
    expect(restored.componentsImportedAt).toBe(beforeItem.componentsImportedAt);
    expect(componentRows(restored)).toEqual(componentRows(beforeItem));
    expect(restored.cost.effectiveUsdCents).toBe(1000);
    expect((await get(`/api/items/${tokenItemId}`)).status).toBe(404);
    const back = await profit();
    expect(balanceOf(back, 'Steam')).toBe(balanceOf(before, 'Steam'));
    expect(back.stockUsdCents).toBe(before.stockUsdCents);
    expect(back.realProfitUsdCents).toBe(before.realProfitUsdCents);
    const [history] = await operationsOf(ak.id);
    expect(history.undoneAt).not.toBeNull();
    expect(history.detail.souvenir).toMatchObject({ payment: { priceCents: 1100, currency: 'BRL', fxRate: 5.5, storeId: storeId('Steam') }, paymentUndone: true });
    expectError(await undo(operation.id), 409, 'OPERATION_ALREADY_UNDONE');
    // Converter de novo depois do desfazer funciona.
    expect((await convert(ak.id, { convertedAt: '2026-11-16T12:00:00.000Z' })).status).toBe(201);
  });

  test('giro recomeça na conversão; arma no holding continua fora de venda; trade lock só é substituído por um posterior', async () => {
    await setRate(5);
    const locked = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-25T12:00:00.000Z' }));
    const sooner = await convert(locked.id, { fxRateAtPurchase: 5, tradeUnlockAt: '2026-11-18T12:00:00.000Z' });
    expect(sooner.body.data.item.tradeUnlockAt).toBe('2026-11-25T12:00:00.000Z'); // o informado é anterior ao atual: não substitui
    const later = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-16T12:00:00.000Z' }));
    expect((await convert(later.id, { fxRateAtPurchase: 5, tradeUnlockAt: '2026-11-22T12:00:00.000Z' })).body.data.item.tradeUnlockAt).toBe('2026-11-22T12:00:00.000Z');
    const plain = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-12T12:00:00.000Z' }));
    expect((await convert(plain.id, { fxRateAtPurchase: 5 })).body.data.item.tradeUnlockAt).toBe('2026-11-12T12:00:00.000Z'); // sem liberação informada: mantém

    const holding = await createItemViaApi(app, akBody());
    await post(`/api/items/${holding.id}/off-sale`, {});
    const converted = (await convert(holding.id, { fxRateAtPurchase: 5 })).body.data.item;
    expect(converted).toMatchObject({ saleState: 'OFF_SALE', forSaleSince: CONVERTED_AT, souvenirConversion: null });
    expect(converted.aging.agingBucket).toBe('FORA_DE_VENDA');
    expect((await undo((await operationsOf(holding.id))[0].id)).status).toBe(200);
    expect((await itemOf(holding.id)).saleState).toBe('OFF_SALE');

    const fresh = await createItemViaApi(app, akBody());
    const view = (await convert(fresh.id, { fxRateAtPurchase: 5 })).body.data.item;
    expect(view.forSaleSince).toBe(CONVERTED_AT);
    expect(view.aging.daysForSale).toBe(4); // 15/11 a 19/11 (relógio fixo do teste)
  });

  test('grupos e estatísticas: a arma passa do grupo NORMAL para SOUVENIR; os tokens contam como consumidos', async () => {
    await setRate(5);
    const a = await createItemViaApi(app, akBody());
    await createItemViaApi(app, akBody());
    await convert(a.id, { fxRateAtPurchase: 5 });
    const groups = (await get('/api/items/groups')).body.data.groups.filter((g) => g.name === 'AK-47 | Redline');
    expect(groups.map((g) => [g.variant, g.units.length]).sort()).toEqual([['NORMAL', 1], ['SOUVENIR', 1]]);
    const stats = (await get('/api/items/stats?name=Souvenir-O-Matic%20Tokens&category=OUTRO')).body.data;
    expect(stats.consumedCount).toBe(1);
  });
});

describe('elegibilidade e estado da arma', () => {
  test('recusa StatTrak, Souvenir, faca, luva e não-skin; vendida, consumida e inexistente têm erros próprios', async () => {
    const stat = await createItemViaApi(app, akBody({ variant: 'STATTRAK' }));
    expectError(await convert(stat.id), 422, 'SOUVENIR_CONVERSION_NOT_ALLOWED', { params: { reason: 'STATTRAK', itemId: stat.id } });
    const souv = await createItemViaApi(app, purchaseBody({ catalogId: CAT.DEAGLE_DDPAT, variant: 'SOUVENIR', exterior: 'FT', floatValue: 0.2 }));
    expectError(await convert(souv.id), 422, 'SOUVENIR_CONVERSION_NOT_ALLOWED', { params: { reason: 'ALREADY_SOUVENIR', itemId: souv.id } });
    const knife = await createItemViaApi(app, purchaseBody({ catalogId: CAT.KARAMBIT_FADE, variant: 'NORMAL' }));
    expectError(await convert(knife.id), 422, 'SOUVENIR_CONVERSION_NOT_ALLOWED', { params: { reason: 'CATEGORY', itemId: knife.id } });
    const glove = await createItemViaApi(app, purchaseBody({ catalogId: CAT.SPORT_GLOVES_PANDORA, variant: 'NORMAL' }));
    expectError(await convert(glove.id), 422, 'SOUVENIR_CONVERSION_NOT_ALLOWED', { params: { reason: 'CATEGORY', itemId: glove.id } });
    const st = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN }));
    expectError(await convert(st.id), 422, 'SOUVENIR_CONVERSION_NOT_ALLOWED', { params: { reason: 'CATEGORY', itemId: st.id } });
    for (const unit of [stat, souv, knife, glove, st]) expect((await itemOf(unit.id)).souvenirConversion).toBeNull();
    expect((await get(`/api/items/${stat.id}/souvenir-options`)).body.data).toMatchObject({ eligible: false, reason: 'STATTRAK', removedStickers: [] });

    await setRate(5.5);
    const sold = await createItemViaApi(app, akBody());
    await post(`/api/items/${sold.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 2000, soldAt: '2026-11-18T12:00:00.000Z' });
    expectError(await convert(sold.id), 409, 'ITEM_NOT_IN_STOCK');
    expect((await get(`/api/items/${sold.id}/souvenir-options`)).body.data).toMatchObject({ eligible: false, reason: 'NOT_IN_STOCK' });
    const target = await createItemViaApi(app, akBody());
    const sk = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    await post(`/api/items/${target.id}/apply-component`, { sourceItemId: sk.id, appliedAt: '2026-11-12T12:00:00.000Z' });
    expectError(await convert(sk.id), 409, 'ITEM_CONSUMED');
    expect((await get(`/api/items/${sk.id}/souvenir-options`)).body.data).toMatchObject({ eligible: false, reason: 'CONSUMED' });
    expectError(await convert(999999), 404, 'ITEM_NOT_FOUND');
    expectError(await get('/api/items/999999/souvenir-options'), 404, 'ITEM_NOT_FOUND');
  });

  test('aceita arma em trade lock; item legado sem catalogId (só a variante muda)', async () => {
    await setRate(5.5);
    const locked = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-25T12:00:00.000Z' }));
    expect((await convert(locked.id)).status).toBe(201);
    const legacy = await createItemViaApi(app, akBody());
    getDb().prepare('UPDATE items SET catalog_id = NULL WHERE id = ?').run(legacy.id);
    const res = await convert(legacy.id);
    expect(res.status).toBe(201);
    expect(res.body.data.item).toMatchObject({ variant: 'SOUVENIR', catalogId: null });
  });
});

describe('pagamento na loja Steam', () => {
  test('sem loja Steam; preço ausente, negativo, decimal e acima do teto; valor 0 é aceito e não mexe no saldo', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    getDb().prepare('UPDATE settings SET steam_store_id = NULL').run();
    expectError(await convert(ak.id), 409, 'STEAM_STORE_REQUIRED');
    getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
    expectError(await post(`/api/items/${ak.id}/convert-souvenir`, { convertedAt: CONVERTED_AT }), 400, 'PURCHASE_PRICE_REQUIRED', { field: 'purchasePriceCents' });
    expectError(await convert(ak.id, { paidPriceCents: -1 }), 400, 'INVALID_AMOUNT');
    expectError(await convert(ak.id, { paidPriceCents: 10.5 }), 400, 'INVALID_FIELD', { field: 'paidPriceCents' });
    expectError(await convert(ak.id, { paidPriceCents: 1e15 }), 400, 'INVALID_AMOUNT');
    expect((await itemOf(ak.id)).variant).toBe('NORMAL'); // nada foi gravado pelos erros
    expect(await tokensOf()).toHaveLength(0);

    const before = await profit();
    const zero = await convert(ak.id, { paidPriceCents: 0 });
    expect(zero.status).toBe(201);
    expect(await itemOf(zero.body.data.tokenItemId)).toMatchObject({ purchasePriceCents: 0, status: 'CONSUMIDO', purchaseStoreId: storeId('Steam') });
    expect(zero.body.data.item.cost.effectiveUsdCents).toBe(1000);
    expect(balanceOf(await profit(), 'Steam')).toBe(balanceOf(before, 'Steam'));
  });

  test('cotação: BRL usa a informada ou a das configurações (senão FX_RATE_REQUIRED); Steam em USD recusa cotação; JPY exige a unidade mínima; Steam inativa vale', async () => {
    const ak = await createItemViaApi(app, akBody());
    expectError(await convert(ak.id, { fxRateAtPurchase: undefined }), 400, 'FX_RATE_REQUIRED', { field: 'fxRateAtPurchase' });
    await setRate(5);
    const options = (await get(`/api/items/${ak.id}/souvenir-options`)).body.data;
    expect(options).toMatchObject({ steamStore: { id: storeId('Steam'), currency: 'BRL' }, defaultFxRate: 5 });
    const usingSettings = await convert(ak.id, { fxRateAtPurchase: undefined });
    expect(usingSettings.status).toBe(201);
    expect(await itemOf(usingSettings.body.data.tokenItemId)).toMatchObject({ fxRateAtPurchase: 5, purchaseCurrency: 'BRL' });

    const usd = (await createStore('Steam Dolar', 'USD')).body.data;
    expect((await setSteam(usd.id)).status).toBe(200);
    const second = await createItemViaApi(app, akBody());
    expectError(await convert(second.id), 400, 'FX_RATE_NOT_ALLOWED');
    const ok = await convert(second.id, { fxRateAtPurchase: undefined });
    expect(ok.status).toBe(201);
    expect(await itemOf(ok.body.data.tokenItemId)).toMatchObject({ purchaseCurrency: 'USD', fxRateAtPurchase: null, purchaseStoreId: usd.id });
    expect((await get(`/api/items/${second.id}/souvenir-options`)).body.data).toMatchObject({ steamStore: { currency: 'USD' }, defaultFxRate: null });

    const jpy = (await createStore('Steam Iene', 'JPY')).body.data;
    await setSteam(jpy.id);
    const third = await createItemViaApi(app, akBody());
    expectError(await convert(third.id, { paidPriceCents: 150, fxRateAtPurchase: 150 }), 400, 'AMOUNT_PRECISION_INVALID');
    expect((await convert(third.id, { paidPriceCents: 300, fxRateAtPurchase: 150 })).status).toBe(201);

    await patch(`/api/stores/${jpy.id}`, { isActive: false });
    const fourth = await createItemViaApi(app, akBody());
    expect((await convert(fourth.id, { paidPriceCents: 300, fxRateAtPurchase: 150 })).status).toBe(201);
  });
});

describe('datas', () => {
  test('futura, antes da aquisição, antes da operação anterior; igual à aquisição vale; liberação anterior à conversão', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    expectError(await convert(ak.id, { convertedAt: '2026-11-25T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'convertedAt', params: { reason: 'FUTURE' } });
    expectError(await convert(ak.id, { convertedAt: '2026-11-09T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'convertedAt', params: { reason: 'BEFORE_TARGET_ACQUIRED', acquiredAt: ACQUIRED } });
    expectError(await convert(ak.id, { tradeUnlockAt: '2026-11-14T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'tradeUnlockAt', params: { reason: 'TRADE_UNLOCK_BEFORE_CONVERTED', tradeUnlockAt: '2026-11-14T12:00:00.000Z' } });

    const sk = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sk.id, appliedAt: '2026-11-13T12:00:00.000Z' });
    expectError(await convert(ak.id, { convertedAt: '2026-11-12T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', {
      field: 'convertedAt', params: { reason: 'BEFORE_LAST_OPERATION', acquiredAt: '2026-11-13T12:00:00.000Z' },
    });
    expect((await get(`/api/items/${ak.id}/souvenir-options`)).body.data.earliestDate).toBe('2026-11-13T12:00:00.000Z');
    expect((await convert(ak.id, { convertedAt: '2026-11-13T12:00:00.000Z' })).status).toBe(201);

    const same = await createItemViaApi(app, akBody());
    expect((await convert(same.id, { convertedAt: ACQUIRED })).status).toBe(201);
  });
});

describe('componentes', () => {
  test('arma com 5 stickers que vieram junto, chaveiro e slab ficam; 0, 5 e 6 stickers dourados', async () => {
    await setRate(5.5);
    const five = await createItemViaApi(app, akBody({ components: [0, 1, 2, 3, 4].map((slot) => sticker({ slot })) }));
    const zero = await convert(five.id);
    expect(zero.body.data.item.components).toEqual([]);
    expect(zero.body.data.item.variant).toBe('SOUVENIR');

    const slab = await createItemViaApi(app, akBody({ components: [sticker({ slot: 0 }), { kind: 'STICKER_SLAB', catalogId: CAT.STICKER_CROWN, pattern: 3 }] }));
    const kept = await convert(slab.id, { stickers: [0, 1, 2, 3, 4].map((slot) => ({ catalogId: CAT.STICKER_CROWN, slot })) });
    expect(kept.status).toBe(201);
    expect(kept.body.data.item.components.map((c) => c.kind).sort()).toEqual(['STICKER', 'STICKER', 'STICKER', 'STICKER', 'STICKER', 'STICKER_SLAB']);

    const six = await createItemViaApi(app, akBody());
    const tooMany = await convert(six.id, { stickers: [0, 1, 2, 3, 4, 4].map((slot) => ({ catalogId: CAT.STICKER_CROWN, slot })) });
    expectError(tooMany, 400, 'COMPONENT_LIMIT_EXCEEDED');
    expect((await itemOf(six.id)).variant).toBe('NORMAL');
    expect(await tokensOf()).toHaveLength(2);
  });

  test('só stickers do catálogo: outro tipo, campo desconhecido, catálogo de não sticker e id inexistente', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    expectError(await convert(ak.id, { stickers: [{ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA }] }), 422, 'INVALID_OPERATION_INPUT', { field: 'stickers', params: { reason: 'COMPONENT_KIND_NOT_ALLOWED', index: 0, kind: 'CHARM' } });
    expectError(await convert(ak.id, { stickers: [{ catalogId: CAT.STICKER_CROWN, wear: 0.1 }] }), 422, 'INVALID_OPERATION_INPUT', { params: { reason: 'FIELD_NOT_ALLOWED', index: 0, field: 'wear' } });
    expectError(await convert(ak.id, { stickers: [{ catalogId: CAT.CHARM_LIL_AVA }] }), 400, 'COMPONENT_CATALOG_MISMATCH');
    expectError(await convert(ak.id, { stickers: [{ catalogId: 'nao-existe' }] }), 400, 'COMPONENT_CATALOG_REQUIRED');
    expectError(await convert(ak.id, { stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 9 }] }), 400, 'INVALID_COMPONENT_FIELD');
    expectError(await convert(ak.id, { stickers: 'x' }), 400, 'INVALID_FIELD', { field: 'stickers' });
    expect((await itemOf(ak.id)).variant).toBe('NORMAL');
    expect(await tokensOf()).toHaveLength(0);
  });

  test('sticker aplicado do estoque: o custo continua, o desfazer da aplicação fica bloqueado e volta depois de desfazer a conversão', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    const sk = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sk.id, slot: 2, wear: 0.05, appliedAt: '2026-11-12T12:00:00.000Z' });
    const applyOp = applied.body.data.operation.id;
    expect((await itemOf(ak.id)).cost.effectiveUsdCents).toBe(1050);

    const done = await convert(ak.id, { stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 0 }] });
    expect(done.body.data.item.components.map((c) => [c.catalogId, c.origin])).toEqual([[CAT.STICKER_CROWN, 'CAME_WITH']]);
    expect(done.body.data.item.cost.effectiveUsdCents).toBe(1250); // 1000 + sticker 50 + tokens 200
    const history = await operationsOf(ak.id);
    expect(history.find((o) => o.id === applyOp)).toMatchObject({ undoable: false, undoBlockedReason: 'NOT_LATEST' });
    expectError(await undo(applyOp), 409, 'OPERATION_UNDO_BLOCKED', { params: { reason: 'NOT_LATEST', operationId: done.body.data.operation.id, itemId: ak.id } });

    expect((await undo(done.body.data.operation.id)).status).toBe(200);
    const back = await itemOf(ak.id);
    expect(back.components).toHaveLength(1);
    expect(back.components[0]).toMatchObject({ kind: 'STICKER', origin: 'APPLIED_FROM_STOCK', sourceItemId: sk.id, operationId: applyOp, slot: 2, wear: 0.05, undoable: true });
    expect(back.cost.effectiveUsdCents).toBe(1050);
    expect((await undo(applyOp)).status).toBe(200);
  });

  test('components_imported_at (Varredura completa do CSFloat) é marcado se nulo, mantido se já preenchido e restaurado no desfazer', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody({ components: [sticker({ slot: 0 })] }));
    getDb().prepare('UPDATE items SET components_imported_at = NULL WHERE id = ?').run(ak.id);
    const res = await convert(ak.id);
    expect(res.body.data.item.componentsImportedAt).toBe(CONVERTED_AT);
    await undo(res.body.data.operation.id);
    expect((await itemOf(ak.id)).componentsImportedAt).toBeNull();
    const kept = await createItemViaApi(app, akBody());
    getDb().prepare("UPDATE items SET components_imported_at = '2026-11-11T00:00:00.000Z' WHERE id = ?").run(kept.id);
    expect((await convert(kept.id)).body.data.item.componentsImportedAt).toBe('2026-11-11T00:00:00.000Z');
  });

  test('prévia: stickers que saem, pendurado que fica, custo e estado da arma', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody({ tradeUnlockAt: '2026-11-25T12:00:00.000Z', components: [sticker({ slot: 0 }), charm()] }));
    const options = (await get(`/api/items/${ak.id}/souvenir-options`)).body.data;
    expect(options).toMatchObject({
      eligible: true, reason: null, steamStore: { name: 'Steam', currency: 'BRL' }, defaultFxRate: 5.5, earliestDate: ACQUIRED, keptHanging: { kind: 'CHARM' },
      weapon: { effectiveCostUsdCents: 1000, costEstimated: false, tradeUnlockAt: '2026-11-25T12:00:00.000Z', saleState: 'FOR_SALE' },
    });
    expect(options.removedStickers).toHaveLength(1);
    expect(options.removedStickers[0]).toMatchObject({ catalogId: CAT.STICKER_TITAN, origin: 'CAME_WITH' });
    expect(options.removedStickers[0]).toHaveProperty('imageUrl');
  });
});

describe('desfazer: bloqueios', () => {
  test('arma vendida bloqueia; desfazer a venda libera; dourados editados à mão saem mesmo assim; operação posterior bloqueia', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody({ components: [sticker({ slot: 0 })] }));
    const done = await convert(ak.id, { stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 0 }] });
    const opId = done.body.data.operation.id;
    await post(`/api/items/${ak.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 3000, soldAt: '2026-11-18T12:00:00.000Z' });
    expectError(await undo(opId), 409, 'OPERATION_UNDO_BLOCKED', { params: { reason: 'TARGET_SOLD', itemId: ak.id } });
    expect((await operationsOf(ak.id))[0]).toMatchObject({ undoable: false, undoBlockedReason: 'TARGET_SOLD' });
    await post(`/api/items/${ak.id}/unsell`, {});
    const edited = await patch(`/api/items/${ak.id}`, { components: [{ kind: 'STICKER', catalogId: CAT.STICKER_TITAN, slot: 3 }, { kind: 'STICKER', catalogId: CAT.STICKER_TITAN, slot: 4 }] });
    expect(edited.status).toBe(200);
    expect((await undo(opId)).status).toBe(200);
    expect((await itemOf(ak.id)).components.map((c) => [c.catalogId, c.slot])).toEqual([[CAT.STICKER_TITAN, 0]]);

    const second = await createItemViaApi(app, akBody());
    const conv = await convert(second.id);
    const sk = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50 }));
    await post(`/api/items/${second.id}/apply-component`, { sourceItemId: sk.id, appliedAt: '2026-11-16T12:00:00.000Z' });
    const blocked = await undo(conv.body.data.operation.id);
    expectError(blocked, 409, 'OPERATION_UNDO_BLOCKED');
    expect(blocked.body.error.params.reason).toBe('NOT_LATEST');
  });

  test('não desfaz se os stickers antigos não cabem mais na arma (COMPONENT_LIMIT)', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody({ components: [0, 1, 2, 3, 4].map((slot) => sticker({ slot })) }));
    const done = await convert(ak.id, { stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 0 }] });
    // O desfazer remove os dourados antes de conferir: com 1 chaveiro novo o limite dos stickers ainda cabe; para estourar, simula-se
    // uma linha de sticker aplicado que sobrou (não deveria existir, mas a conferência protege o registro).
    getDb().prepare('PRAGMA foreign_keys = OFF').run();
    const applyOp = Number(getDb().prepare(
      "INSERT INTO item_operations (kind, outcome, occurred_at, created_at, undone_at) VALUES ('APPLY_COMPONENT', 'TRANSFERRED', '2026-11-11T00:00:00.000Z', 'c', '2026-11-11T01:00:00.000Z')"
    ).run().lastInsertRowid);
    getDb().prepare(
      `INSERT INTO item_components (item_id, kind, catalog_id, name, slot, source, origin, source_item_id, operation_id, created_at, updated_at)
       VALUES (?, 'STICKER', ?, 'Sticker | X', 1, 'MANUAL', 'APPLIED_FROM_STOCK', ?, ?, 'c', 'u')`
    ).run(ak.id, CAT.STICKER_TITAN, ak.id, applyOp);
    getDb().prepare('PRAGMA foreign_keys = ON').run();
    const blocked = await undo(done.body.data.operation.id);
    expectError(blocked, 409, 'OPERATION_UNDO_BLOCKED');
    expect(blocked.body.error.params).toMatchObject({ reason: 'COMPONENT_LIMIT', itemId: ak.id });
  });
});

describe('proteções', () => {
  test('variante travada na edição; float, stickers dourados e a mesma variante podem mudar; aquisição depois da conversão é recusada', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    await convert(ak.id, { stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 0 }] });
    expectError(await patch(`/api/items/${ak.id}`, { variant: 'NORMAL' }), 409, 'CONVERTED_FIELD_LOCKED', { field: 'variant', params: { field: 'variant' } });
    expectError(await patch(`/api/items/${ak.id}`, { variant: 'STATTRAK' }), 409, 'CONVERTED_FIELD_LOCKED');
    expect((await patch(`/api/items/${ak.id}`, { variant: 'SOUVENIR', floatValue: 0.25 })).body.data).toMatchObject({ variant: 'SOUVENIR', floatValue: 0.25 });
    expect((await patch(`/api/items/${ak.id}`, { components: [{ kind: 'STICKER', catalogId: CAT.STICKER_TITAN, slot: 0 }] })).status).toBe(200);
    const late = await patch(`/api/items/${ak.id}`, { acquiredAt: '2026-11-16T12:00:00.000Z' });
    expectError(late, 422, 'OPERATION_DATE_INVALID', { field: 'acquiredAt' });
    expect(late.body.error.params.reason).toBe('ACQUIRED_AFTER_OPERATION');
  });

  test('a variante volta a ser editável depois de desfazer a conversão', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    const done = await convert(ak.id);
    await undo(done.body.data.operation.id);
    expect((await patch(`/api/items/${ak.id}`, { variant: 'STATTRAK' })).body.data.variant).toBe('STATTRAK');
  });

  test('excluir a arma e os tokens; editar, vender e pôr os tokens no holding são recusados', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    const done = await convert(ak.id);
    const tokenId = done.body.data.tokenItemId;
    expectError(await del(`/api/items/${ak.id}`), 409, 'ITEM_IN_OPERATION');
    expectError(await del(`/api/items/${tokenId}`), 409, 'ITEM_IN_OPERATION');
    expectError(await patch(`/api/items/${tokenId}`, { name: 'Outro' }), 409, 'ITEM_CONSUMED');
    expectError(await post(`/api/items/${tokenId}/sell`, { saleStoreId: storeId('Steam'), salePriceCents: 500, soldAt: '2026-11-18T12:00:00.000Z' }), 409, 'ITEM_CONSUMED');
    expectError(await post(`/api/items/${tokenId}/off-sale`, {}), 409, 'ITEM_CONSUMED');
    expectError(await convert(tokenId), 409, 'ITEM_CONSUMED');
    await undo(done.body.data.operation.id); // depois do desfazer a arma pode ser excluída
    expect((await del(`/api/items/${ak.id}`)).status).toBe(200);
  });

  test('vender a Souvenir convertida: lucro usa o custo efetivo (tokens inclusos)', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    await convert(ak.id);
    expect((await itemOf(ak.id)).minPrices).not.toBeNull();
    const sold = await post(`/api/items/${ak.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 2000, soldAt: '2026-11-18T12:00:00.000Z' });
    expect(sold.status).toBe(200);
    const { netReceivedCents, saleProfitUsdCents } = sold.body.data.sale;
    expect(saleProfitUsdCents).toBe(netReceivedCents - 1200);
    const { groups } = (await get('/api/items/sales-stats')).body.data;
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: 'AK-47 | Redline', variant: 'SOUVENIR', soldCount: 1, avgPurchaseCostUsdCents: 1200 });
  });
});

describe('forma da requisição', () => {
  test('corpo inválido, campo desconhecido, id inválido e Content-Type', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    expect((await post(`/api/items/${ak.id}/convert-souvenir`, { paidPriceCents: 1, foo: 1 })).status).toBe(400);
    expectError(await post(`/api/items/${ak.id}/convert-souvenir`, { paidPriceCents: '1' }), 400, 'INVALID_FIELD', { field: 'paidPriceCents' });
    expectError(await post(`/api/items/${ak.id}/convert-souvenir`, { paidPriceCents: 1, convertedAt: 5 }), 400, 'INVALID_FIELD', { field: 'convertedAt' });
    expectError(await post('/api/items/abc/convert-souvenir', { paidPriceCents: 1 }), 400, 'INVALID_ID');
    expectError(await get('/api/items/abc/souvenir-options'), 400, 'INVALID_ID');
    const wrongType = await request(app).post(`/api/items/${ak.id}/convert-souvenir`).set('Content-Type', 'text/plain').send('x');
    expect(wrongType.status).toBeGreaterThanOrEqual(400);
  });
});
