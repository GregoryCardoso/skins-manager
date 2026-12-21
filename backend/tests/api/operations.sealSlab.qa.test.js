// Etapa 15, 15.3 (QA, D408): lacunas da cobertura de "Selar no Sticker Slab": sticker aplicado numa arma, sticker vindo de outra operação
// (cápsula, desfazer), custo herdado, Steam em várias moedas, datas, encadeamento (aplicar, separar, converter em lembrança), stats.
// Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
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
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const profit = async () => (await get('/api/profit/summary')).body.data;
const balanceOf = (p, name) => p.balancesByStore.find((b) => b.storeName === name).availableCents;
const setRate = (rate) => request(app).put('/api/settings/fx-rate').send({ usdBrlRate: rate });
const stickerBody = (extra = {}) => purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200, ...extra });
const seal = (id, body = {}) => post(`/api/items/${id}/seal-slab`, { sealedAt: SEALED_AT, paidPriceCents: 1100, fxRateAtPurchase: 5.5, ...body });
const undo = (operationId) => post(`/api/operations/${operationId}/undo`);
const operationsOf = async (id) => (await get(`/api/items/${id}/operations`)).body.data;
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, ...extra });
const setSteam = (id) => request(app).put('/api/settings/steam-store').send({ storeId: id });
const newStore = async (currency, name = `Steam${currency}`) => (await post('/api/stores', { name, currency, saleFeeType: 'DEDUCTED', saleFeeRate: 0.05 })).body.data;

describe('sticker aplicado numa arma ou vindo de outra operação', () => {
  test('sticker aplicado numa arma (consumido) é recusado com ITEM_CONSUMED; o "veio junto" não é unidade', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody({ components: [{ kind: 'STICKER', catalogId: CAT.STICKER_CROWN, slot: 0 }] }));
    const sticker = await createItemViaApi(app, stickerBody());
    expect((await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sticker.id, appliedAt: SEALED_AT, slot: 1 })).status).toBe(201);
    expectError(await seal(sticker.id, { sealedAt: '2026-11-16T12:00:00.000Z' }), 409, 'ITEM_CONSUMED');
    expect((await get(`/api/items/${sticker.id}/slab-seal-options`)).body.data).toMatchObject({ eligible: false, reason: 'CONSUMED' });
    expect((await itemOf(sticker.id)).slabSeal).toBeNull();
    // Nada gravado: nenhum slab vazio nem slab.
    const names = getDb().prepare('SELECT name FROM items').all().map((r) => r.name);
    expect(names).not.toContain('Sticker Slab');
    expect(names).not.toContain(SLAB_NAME);
  });

  test('sticker devolvido por um desfazer: a operação desfeita não limita a data', async () => {
    await setRate(5.5);
    const ak = await createItemViaApi(app, akBody());
    const sticker = await createItemViaApi(app, stickerBody());
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sticker.id, appliedAt: '2026-11-14T12:00:00.000Z', slot: 0 });
    expect(applied.status).toBe(201);
    expect((await undo(applied.body.data.operation.id)).status).toBe(200);
    const opts = (await get(`/api/items/${sticker.id}/slab-seal-options`)).body.data;
    expect(opts).toMatchObject({ eligible: true, earliestDate: ACQUIRED });
    expect((await seal(sticker.id, { sealedAt: '2026-11-12T12:00:00.000Z' })).status).toBe(201);
  });

  test('sticker GERADO de cápsula: custo herdado + slab vazio; data não pode ser anterior à abertura', async () => {
    await setRate(5.5);
    const capsule = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CAPSULE_KATO14, purchasePriceCents: 120 }));
    const opened = await post(`/api/items/${capsule.id}/open`, { openedAt: '2026-11-14T12:00:00.000Z', generated: { catalogId: CAT.STICKER_TITAN } });
    expect(opened.status).toBe(201);
    const gen = opened.body.data.generatedItem;
    expect(gen).toMatchObject({ acquisitionType: 'GERADO', category: 'STICKER' });
    expect(gen.cost).toMatchObject({ ownUsdCents: 0, inheritedUsdCents: 120, effectiveUsdCents: 120 });
    const opts = (await get(`/api/items/${gen.id}/slab-seal-options`)).body.data;
    expect(opts).toMatchObject({ eligible: true, earliestDate: '2026-11-14T12:00:00.000Z', sticker: { effectiveCostUsdCents: 120, costEstimated: false } });
    expectError(await seal(gen.id, { sealedAt: '2026-11-13T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'sealedAt', params: expect.objectContaining({ reason: expect.stringMatching(/^BEFORE_/) }) });
    const res = await seal(gen.id, { sealedAt: '2026-11-14T12:00:00.000Z', paidPriceCents: 550, fxRateAtPurchase: 5.5 });
    expect(res.status).toBe(201);
    // 120 herdado + 550 / 5,5 = 100 do slab vazio.
    expect(res.body.data.slabItem.cost).toMatchObject({ ownUsdCents: 0, effectiveUsdCents: 220, estimated: true });
    // Desfazer a selagem não desfaz a abertura: o sticker volta GERADO com o custo herdado.
    expect((await undo(res.body.data.operation.id)).status).toBe(200);
    expect((await itemOf(gen.id)).cost.effectiveUsdCents).toBe(120);
    expect((await itemOf(gen.id)).status).toBe('EM_ESTOQUE');
  });

  test('a abertura da cápsula fica bloqueada (NOT_LATEST) enquanto o sticker gerado está selado', async () => {
    await setRate(5.5);
    const capsule = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CAPSULE_KATO14, purchasePriceCents: 120 }));
    const opened = await post(`/api/items/${capsule.id}/open`, { openedAt: '2026-11-14T12:00:00.000Z', generated: { catalogId: CAT.STICKER_TITAN } });
    const sealed = await seal(opened.body.data.generatedItem.id, { sealedAt: '2026-11-15T12:00:00.000Z' });
    expect(sealed.status).toBe(201);
    const blocked = await undo(opened.body.data.operation.id);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('OPERATION_UNDO_BLOCKED');
  });
});

describe('pagamento do slab vazio: moedas e cotações', () => {
  test('Steam BRL com cotação diferente da das configurações: vale a informada, e o saldo e o custo usam ela', async () => {
    await setRate(5);
    const sticker = await createItemViaApi(app, stickerBody({ purchaseStoreId: storeId('CSFloat'), purchasePriceCents: 200 }));
    const before = await profit();
    const res = await seal(sticker.id, { paidPriceCents: 1000, fxRateAtPurchase: 4 });
    expect(res.status).toBe(201);
    expect(await itemOf(res.body.data.emptySlabItemId)).toMatchObject({ fxRateAtPurchase: 4, purchasePriceCents: 1000, purchaseCurrency: 'BRL' });
    // 1000 / 4 = 250; o sticker custa 200 em USD.
    expect(res.body.data.slabItem.cost.effectiveUsdCents).toBe(450);
    expect(balanceOf(await profit(), 'Steam') - balanceOf(before, 'Steam')).toBe(-1000);
  });

  test('Steam em USD: sem cotação, valor 0 e valor positivo', async () => {
    const usd = await newStore('USD');
    await setSteam(usd.id);
    const a = await createItemViaApi(app, stickerBody());
    const zero = await seal(a.id, { paidPriceCents: 0, fxRateAtPurchase: undefined });
    expect(zero.status).toBe(201);
    expect(zero.body.data.slabItem.cost).toMatchObject({ effectiveUsdCents: 200, estimated: false });
    expect(await itemOf(zero.body.data.emptySlabItemId)).toMatchObject({ purchasePriceCents: 0, purchaseCurrency: 'USD', status: 'CONSUMIDO' });
    const b = await createItemViaApi(app, stickerBody({ catalogId: CAT.STICKER_CROWN }));
    const paid = await seal(b.id, { paidPriceCents: 350, fxRateAtPurchase: undefined });
    expect(paid.body.data.slabItem.cost).toMatchObject({ effectiveUsdCents: 550, estimated: false });
  });

  test('Steam em JPY: valor em ienes inteiros, cotação obrigatória e custo convertido', async () => {
    const jpy = await newStore('JPY');
    await setSteam(jpy.id);
    const sticker = await createItemViaApi(app, stickerBody());
    expectError(await seal(sticker.id, { paidPriceCents: 300000, fxRateAtPurchase: undefined }), 400, 'FX_RATE_REQUIRED');
    expectError(await seal(sticker.id, { paidPriceCents: 3050, fxRateAtPurchase: 150 }), 400, 'AMOUNT_PRECISION_INVALID', { field: 'purchasePriceCents' });
    // Em JPY o valor é gravado em "centavos" múltiplos de 100: ¥3.000 = 300000.
    const res = await seal(sticker.id, { paidPriceCents: 300000, fxRateAtPurchase: 150 });
    expect(res.status).toBe(201);
    expect(await itemOf(res.body.data.emptySlabItemId)).toMatchObject({ purchasePriceCents: 300000, purchaseCurrency: 'JPY', fxRateAtPurchase: 150 });
    expect(res.body.data.slabItem.cost.effectiveUsdCents).toBe(200 + 2000); // ¥3.000 / 150 = US$ 20,00
  });

  test('valor 0 na Steam em BRL aceito (ainda exige cotação); sem loja Steam nem o 0 passa', async () => {
    await setRate(5.5);
    const a = await createItemViaApi(app, stickerBody());
    const res = await seal(a.id, { paidPriceCents: 0 });
    expect(res.status).toBe(201);
    expect(res.body.data.slabItem.cost.effectiveUsdCents).toBe(200);
    const b = await createItemViaApi(app, stickerBody({ catalogId: CAT.STICKER_CROWN }));
    await request(app).put('/api/settings/steam-store').send({ storeId: null });
    expectError(await seal(b.id, { paidPriceCents: 0 }), 409, 'STEAM_STORE_REQUIRED');
  });

  test('a loja Steam trocada depois: o slab vazio já criado continua na loja de antes', async () => {
    await setRate(5.5);
    const a = await createItemViaApi(app, stickerBody());
    const res = await seal(a.id);
    const usd = await newStore('USD');
    await setSteam(usd.id);
    expect((await itemOf(res.body.data.emptySlabItemId)).purchaseStoreId).toBe(storeId('Steam'));
  });
});

describe('datas', () => {
  test('data igual à última operação ativa do sticker é aceita; uma hora antes, não', async () => {
    await setRate(5.5);
    const capsule = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CAPSULE_KATO14, purchasePriceCents: 120 }));
    const opened = await post(`/api/items/${capsule.id}/open`, { openedAt: '2026-11-14T12:00:00.000Z', generated: { catalogId: CAT.STICKER_TITAN } });
    const id = opened.body.data.generatedItem.id;
    expectError(await seal(id, { sealedAt: '2026-11-14T11:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'sealedAt' });
    expect((await seal(id, { sealedAt: '2026-11-14T12:00:00.000Z' })).status).toBe(201);
  });

  test('sem sealedAt usa o agora injetado; trade lock igual à selagem é aceito', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const res = await post(`/api/items/${sticker.id}/seal-slab`, { paidPriceCents: 100, fxRateAtPurchase: 5.5, tradeUnlockAt: '2026-11-19T15:00:00.000Z' });
    expect(res.status).toBe(201);
    expect(res.body.data.operation.occurredAt).toBe('2026-11-19T15:00:00.000Z');
    expect(res.body.data.slabItem.tradeUnlockAt).toBe('2026-11-19T15:00:00.000Z');
  });
});

describe('encadeamento', () => {
  test('selar, aplicar na arma, separar da arma (o slab volta) e desfazer na ordem certa', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const sealed = (await seal(sticker.id)).body.data;
    const ak = await createItemViaApi(app, akBody());
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sealed.slabItem.id, pattern: 7, appliedAt: '2026-11-16T12:00:00.000Z' });
    expect(applied.status).toBe(201);
    const component = applied.body.data.item.components.find((c) => c.kind === 'STICKER_SLAB');
    expect(applied.body.data.item.cost.effectiveUsdCents).toBe(1000 + 400);
    expect((await itemOf(sealed.slabItem.id)).status).toBe('CONSUMIDO');

    const detached = await post(`/api/items/${ak.id}/components/${component.id}/detach`, { detachedAt: '2026-11-17T12:00:00.000Z' });
    expect(detached.status).toBe(201);
    expect(detached.body.data.detachedItem).toMatchObject({ id: sealed.slabItem.id, status: 'EM_ESTOQUE', name: SLAB_NAME });
    expect(detached.body.data.detachedItem.cost.effectiveUsdCents).toBe(400);
    expect(detached.body.data.item.cost.effectiveUsdCents).toBe(1000);

    // Ordem: o desfazer da selagem e o da aplicação estão bloqueados até desfazer a separação.
    const blockedApply = await undo(applied.body.data.operation.id);
    expect(blockedApply.status).toBe(409);
    const blockedSeal = await undo(sealed.operation.id);
    expect(blockedSeal.status).toBe(409);
    expect(blockedSeal.body.error.code).toBe('OPERATION_UNDO_BLOCKED');

    expect((await undo(detached.body.data.operation.id)).status).toBe(200);
    expect((await undo(applied.body.data.operation.id)).status).toBe(200);
    expect((await undo(sealed.operation.id)).status).toBe(200);
    expect((await get(`/api/items/${sealed.slabItem.id}`)).status).toBe(404);
    expect((await itemOf(sticker.id)).status).toBe('EM_ESTOQUE');
    expect((await itemOf(ak.id)).components).toEqual([]);
  });

  test('selar, aplicar e converter a arma em lembrança: o slab pendurado fica; desfazer a conversão mantém tudo', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const sealed = (await seal(sticker.id)).body.data;
    const ak = await createItemViaApi(app, akBody());
    expect((await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: sealed.slabItem.id, pattern: 7, appliedAt: '2026-11-16T12:00:00.000Z' })).status).toBe(201);
    const converted = await post(`/api/items/${ak.id}/convert-souvenir`, {
      convertedAt: '2026-11-17T12:00:00.000Z', paidPriceCents: 1100, fxRateAtPurchase: 5.5,
      stickers: [{ catalogId: CAT.STICKER_CROWN, slot: 0 }],
    });
    expect(converted.status).toBe(201);
    const item = converted.body.data.item;
    expect(item.variant).toBe('SOUVENIR');
    expect(item.components.filter((c) => c.kind === 'STICKER_SLAB')).toHaveLength(1);
    expect(item.cost.effectiveUsdCents).toBe(1000 + 400 + 200);
    expect((await undo(converted.body.data.operation.id)).status).toBe(200);
    const back = await itemOf(ak.id);
    expect(back.variant).toBe('NORMAL');
    expect(back.components.filter((c) => c.kind === 'STICKER_SLAB')).toHaveLength(1);
    expect(back.cost.effectiveUsdCents).toBe(1400);
    // A selagem continua bloqueada pela aplicação.
    expect((await undo(sealed.operation.id)).status).toBe(409);
  });

  test('o sticker "selado" não é candidato a aplicar; o slab selado aparece só como STICKER_SLAB', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const { slabItem } = (await seal(sticker.id)).body.data;
    const ak = await createItemViaApi(app, akBody());
    const ids = (await get(`/api/items/${ak.id}/apply-candidates`)).body.data.candidates;
    expect(ids.map((c) => c.itemId)).toContain(slabItem.id);
    expect(ids.map((c) => c.itemId)).not.toContain(sticker.id);
  });
});

describe('vendas, itemStats e salesStats', () => {
  test('vender o slab: sales-stats entra na chave do slab com o custo efetivo; o sticker não tem venda', async () => {
    await setRate(5.5);
    const sticker = await createItemViaApi(app, stickerBody());
    const { slabItem } = (await seal(sticker.id)).body.data;
    const sold = await post(`/api/items/${slabItem.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 1000, soldAt: '2026-11-18T12:00:00.000Z' });
    expect(sold.status).toBe(200);
    const stats = (await get('/api/items/sales-stats')).body.data;
    expect(stats.groups.map((g) => g.name)).toEqual([SLAB_NAME]);
    expect(stats.groups[0]).toMatchObject({ soldCount: 1, avgPurchaseCostUsdCents: 400, totalPurchaseCostUsdCents: 400 });
    expect(stats.groups[0].totalProfitUsdCents).toBe(sold.body.data.item.saleProfitUsdCents ?? sold.body.data.sale.saleProfitUsdCents);
    // itemStats: o sticker (consumido) não conta como estoque nem como venda.
    const sales = (await get('/api/items/sales')).body.data.items;
    expect(sales.map((i) => i.id)).toEqual([slabItem.id]);
  });

  test('itemStats: sticker -1 no estoque, slab +1; o slab vazio só aparece no filtro de consumidas', async () => {
    await setRate(5.5);
    const keep = await createItemViaApi(app, stickerBody());
    const sticker = await createItemViaApi(app, stickerBody());
    await seal(sticker.id);
    const stock = (await get('/api/items')).body.data.items;
    expect(stock.filter((i) => i.name === 'Sticker | Titan | Katowice 2014').map((i) => i.id)).toEqual([keep.id]);
    expect(stock.filter((i) => i.name === SLAB_NAME)).toHaveLength(1);
    expect(stock.some((i) => i.name === 'Sticker Slab')).toBe(false);
    const groups = (await get('/api/items/groups')).body.data.groups;
    expect(groups.find((g) => g.name === SLAB_NAME)).toMatchObject({ quantity: 1, totalCostUsdCents: 400 });
    expect(groups.find((g) => g.name === 'Sticker | Titan | Katowice 2014')).toMatchObject({ quantity: 1, totalCostUsdCents: 200 });
    expect(groups.some((g) => g.name === 'Sticker Slab')).toBe(false);
  });
});
