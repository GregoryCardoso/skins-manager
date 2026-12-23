'use strict';

// Etapa 16, subetapa 16.5 (D428 a D432): "Retirar do slab" pela API: elegibilidade, prévia, validador, datas, trade lock padrão, efeito,
// views (`slabUnseal`), proteções e regressão do "Aplicar do estoque" e da selagem. Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const CatalogItem = require('../../src/models/CatalogItem');
const catalogService = require('../../src/services/catalogService');
const { normalizeSearchText } = require('../../src/services/catalog/csgoApiAdapter');
const rules = require('../../src/services/operations/slabSealRules');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const ACQUIRED = '2026-11-10T12:00:00.000Z';
const UNSEALED = '2026-11-17T12:00:00.000Z';
const NOW_ISO = '2026-11-19T15:00:00.000Z';
const STICKER_NAME = 'Sticker | Titan | Katowice 2014';
const SLAB_NAME = 'Sticker Slab | Titan | Katowice 2014';
const DAY = 86400000;
const plusDays = (iso, days) => new Date(Date.parse(iso) + days * DAY).toISOString();

beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const patch = (url, body) => request(app).patch(url).send(body);
const del = (url) => request(app).delete(url);
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const options = async (id) => (await get(`/api/items/${id}/slab-unseal-options`)).body.data;
const unseal = (id, body = { unsealedAt: UNSEALED }) => post(`/api/items/${id}/unseal-slab`, body);
const slabBody = (extra = {}) => purchaseBody({ catalogId: undefined, category: 'OUTRO', name: SLAB_NAME, purchasePriceCents: 500, ...extra });
const makeSlab = (extra = {}) => createItemViaApi(app, slabBody(extra));
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, ...extra });
const rowCounts = () => ({
  items: getDb().prepare('SELECT COUNT(*) n FROM items').get().n,
  operations: getDb().prepare('SELECT COUNT(*) n FROM item_operations').get().n,
  links: getDb().prepare('SELECT COUNT(*) n FROM item_operation_links').get().n,
});
const addSticker = (id, name) => CatalogItem.upsertMany([{
  id, source: 'STICKERS', category: 'STICKER', name, nameKey: normalizeSearchText(name), searchText: normalizeSearchText(name),
  minFloat: null, maxFloat: null, hasStattrak: false, hasSouvenir: false,
}], { now: new Date('2026-11-01T00:00:00.000Z') });

describe('regras puras', () => {
  test('stickerNameFromSlab: só "Sticker Slab | X" com X; é o inverso de slabNameFor', () => {
    expect(rules.stickerNameFromSlab(SLAB_NAME)).toBe(STICKER_NAME);
    expect(rules.stickerNameFromSlab(rules.slabNameFor({ category: 'STICKER', name: STICKER_NAME }))).toBe(STICKER_NAME);
    for (const name of ['Sticker Slab', 'Sticker Slab | ', 'Sticker Slab |    ', 'sticker slab | A', 'Meu Sticker Slab | A', STICKER_NAME, '', null, undefined, 3]) {
      expect(rules.stickerNameFromSlab(name)).toBeNull();
    }
  });

  test('unsealEligibility e slabUnsealView', () => {
    const slab = { status: 'EM_ESTOQUE', category: 'OUTRO', name: SLAB_NAME };
    const stickerEntry = { id: 's', category: 'STICKER', name: STICKER_NAME };
    expect(rules.unsealEligibility(slab, { stickerEntry })).toEqual({ allowed: true, reason: null });
    expect(rules.unsealEligibility(slab)).toEqual({ allowed: false, reason: 'STICKER_NOT_FOUND' });
    expect(rules.unsealEligibility(slab, { stickerEntry: { ...stickerEntry, category: 'PINGENTE' } })).toEqual({ allowed: false, reason: 'STICKER_NOT_FOUND' });
    expect(rules.unsealEligibility({ ...slab, category: 'STICKER' }, { stickerEntry })).toEqual({ allowed: false, reason: 'NOT_A_SLAB' });
    expect(rules.unsealEligibility({ ...slab, name: 'Sticker Slab' }, { stickerEntry })).toEqual({ allowed: false, reason: 'NOT_A_SLAB' });

    expect(rules.slabUnsealView(slab, stickerEntry)).toEqual({ allowed: true });
    expect(rules.slabUnsealView(slab, null)).toEqual({ allowed: false, reason: 'STICKER_NOT_FOUND' });
    expect(rules.slabUnsealView({ ...slab, name: 'Caixa' }, stickerEntry)).toBeNull();
    expect(rules.slabUnsealView({ ...slab, status: 'VENDIDO' }, stickerEntry)).toBeNull();
    expect(rules.slabUnsealView({ ...slab, status: 'CONSUMIDO' }, stickerEntry)).toBeNull();
  });
});

describe('efeito da retirada', () => {
  test('o slab é consumido, nasce o sticker GERADO à venda com o custo inteiro; histórico nas duas unidades', async () => {
    const slab = await makeSlab();
    expect(slab.slabUnseal).toEqual({ allowed: true });
    const res = await unseal(slab.id, { unsealedAt: UNSEALED, note: '  quebrei  ' });
    expect(res.status).toBe(201);
    const { operation, stickerItem, slabItemId } = res.body.data;
    expect(slabItemId).toBe(slab.id);
    expect(operation).toMatchObject({ kind: 'UNSEAL_SLAB', outcome: 'TRANSFERRED', occurredAt: UNSEALED, note: 'quebrei', undoneAt: null });
    expect(stickerItem).toMatchObject({
      name: STICKER_NAME, category: 'STICKER', catalogId: CAT.STICKER_TITAN, acquisitionType: 'GERADO', acquiredAt: UNSEALED,
      tradeUnlockAt: plusDays(UNSEALED, 7), status: 'EM_ESTOQUE', saleState: 'FOR_SALE', offSaleAt: null, purchaseStoreId: null,
      slabUnseal: null, slabSeal: { allowed: true },
      generatedFrom: { operationId: operation.id, kind: 'UNSEAL_SLAB', containerName: SLAB_NAME, keyName: null },
    });
    expect(stickerItem.cost).toMatchObject({ ownUsdCents: 0, inheritedUsdCents: 500, effectiveUsdCents: 500, estimated: false });
    expect(await itemOf(slab.id)).toMatchObject({
      status: 'CONSUMIDO', consumedAt: UNSEALED, slabUnseal: null,
      consumedIn: { operationId: operation.id, kind: 'UNSEAL_SLAB', targetItemId: stickerItem.id, targetName: STICKER_NAME, lost: false },
    });

    const link = getDb().prepare('SELECT role, cost_share_bp FROM item_operation_links WHERE operation_id = ? ORDER BY id').all(operation.id);
    expect(link).toEqual([{ role: 'CONSUMED', cost_share_bp: null }, { role: 'CREATED', cost_share_bp: null }]);
    const detail = JSON.parse(getDb().prepare('SELECT detail_json d FROM item_operations WHERE id = ?').get(operation.id).d);
    expect(detail).toEqual({ slabItemId: slab.id, stickerItemId: stickerItem.id, catalogId: CAT.STICKER_TITAN, slabName: SLAB_NAME });

    const [history] = (await get(`/api/items/${stickerItem.id}/operations`)).body.data;
    expect(history).toMatchObject({ kind: 'UNSEAL_SLAB', role: 'CREATED', undoable: true });
    expect(history.counterparts).toEqual([expect.objectContaining({ itemId: slab.id, role: 'CONSUMED', name: SLAB_NAME })]);
    expect((await get(`/api/items/${slab.id}/operations`)).body.data[0]).toMatchObject({ kind: 'UNSEAL_SLAB', role: 'CONSUMED' });
  });

  test('corpo {} usa agora e agora + 7 x 24 h', async () => {
    const slab = await makeSlab();
    const res = await unseal(slab.id, {});
    expect(res.status).toBe(201);
    expect(res.body.data.operation.occurredAt).toBe(NOW_ISO);
    expect(res.body.data.stickerItem.acquiredAt).toBe(NOW_ISO);
    expect(res.body.data.stickerItem.tradeUnlockAt).toBe(plusDays(NOW_ISO, 7));
  });

  test('requisição sem corpo nenhum (Content-Type JSON) também é aceita', async () => {
    const slab = await makeSlab();
    expect((await request(app).post(`/api/items/${slab.id}/unseal-slab`).set('Content-Type', 'application/json')).status).toBe(201);
  });
});

describe('datas e trade lock', () => {
  test('trade lock: ausente e null = data + 7 dias; igual à data = sem bloqueio; outro valor é respeitado', async () => {
    for (const [body, expected] of [
      [{}, plusDays(UNSEALED, 7)],
      [{ tradeUnlockAt: null }, plusDays(UNSEALED, 7)],
      [{ tradeUnlockAt: UNSEALED }, UNSEALED],
      [{ tradeUnlockAt: '2026-12-31T00:00:00.000Z' }, '2026-12-31T00:00:00.000Z'],
    ]) {
      const slab = await makeSlab();
      const res = await unseal(slab.id, { unsealedAt: UNSEALED, ...body });
      expect(res.status).toBe(201);
      expect(res.body.data.stickerItem.tradeUnlockAt).toBe(expected);
    }
  });

  test('1 ms antes da data: recusado e nada gravado', async () => {
    const slab = await makeSlab();
    const before = rowCounts();
    const early = new Date(Date.parse(UNSEALED) - 1).toISOString();
    expectError(await unseal(slab.id, { unsealedAt: UNSEALED, tradeUnlockAt: early }), 422, 'OPERATION_DATE_INVALID', {
      field: 'tradeUnlockAt', params: { reason: 'TRADE_UNLOCK_BEFORE_UNSEALED', tradeUnlockAt: early },
    });
    expect(rowCounts()).toEqual(before);
    expect((await itemOf(slab.id)).status).toBe('EM_ESTOQUE');
  });

  test('futura, antes da aquisição (motivo próprio), texto inválido; igual à aquisição é aceita', async () => {
    const slab = await makeSlab();
    const before = rowCounts();
    expectError(await unseal(slab.id, { unsealedAt: '2026-11-25T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'unsealedAt', params: { reason: 'FUTURE' } });
    expectError(await unseal(slab.id, { unsealedAt: '2026-11-09T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', {
      field: 'unsealedAt', params: { reason: 'BEFORE_SLAB_ACQUIRED', acquiredAt: ACQUIRED },
    });
    expectError(await unseal(slab.id, { unsealedAt: 'ontem' }), 400, 'INVALID_DATE', { field: 'unsealedAt' });
    expectError(await unseal(slab.id, { unsealedAt: UNSEALED, tradeUnlockAt: 'amanhã' }), 400, 'INVALID_DATE', { field: 'tradeUnlockAt' });
    expect(rowCounts()).toEqual(before);
    expect((await unseal(slab.id, { unsealedAt: ACQUIRED })).status).toBe(201);
  });

  test('retirada de 10 dias atrás: o padrão já está liberado e o giro conta do fim do trade lock', async () => {
    const slab = await makeSlab({ acquiredAt: '2026-11-01T12:00:00.000Z' });
    const unsealedAt = '2026-11-09T12:00:00.000Z';
    const { stickerItem } = (await unseal(slab.id, { unsealedAt })).body.data;
    expect(stickerItem.tradeUnlockAt).toBe('2026-11-16T12:00:00.000Z');
    expect(stickerItem.tradeLock.isLocked).toBe(false);
    expect(stickerItem.aging.daysForSale).toBe(3); // 16/11 12:00 -> 19/11 15:00
  });

  test('antes da última operação (slab separado de arma, RETURN) é BEFORE_LAST_OPERATION; earliestDate traz essa data', async () => {
    const source = await makeSlab();
    const ak = await createItemViaApi(app, akBody());
    const applied = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: source.id, pattern: 4, appliedAt: '2026-11-14T12:00:00.000Z' });
    expect(applied.status).toBe(201);
    const component = applied.body.data.item.components.find((c) => c.kind === 'STICKER_SLAB');
    expect((await post(`/api/items/${ak.id}/components/${component.id}/detach`, { detachedAt: '2026-11-16T12:00:00.000Z' })).status).toBe(201);
    expect((await options(source.id)).earliestDate).toBe('2026-11-16T12:00:00.000Z');
    expectError(await unseal(source.id, { unsealedAt: '2026-11-15T12:00:00.000Z' }), 422, 'OPERATION_DATE_INVALID', {
      field: 'unsealedAt', params: { reason: 'BEFORE_LAST_OPERATION', occurredAt: '2026-11-16T12:00:00.000Z' },
    });
    expect((await unseal(source.id, { unsealedAt: '2026-11-16T12:00:00.000Z' })).status).toBe(201);
  });
});

describe('datas no mesmo minuto (o campo do modal tem precisão de minuto)', () => {
  // O que o formulário envia: o "agora" (ou a data mais antiga) truncado no minuto.
  const minuteOf = (iso) => `${iso.slice(0, 16)}:00.000Z`;

  test('slab cadastrado ou selado pelos formulários (data em minuto cheio) pode ser retirado no mesmo minuto', async () => {
    const atNow = await makeSlab({ acquiredAt: minuteOf(NOW_ISO) });
    expect((await unseal(atNow.id, { unsealedAt: minuteOf(NOW_ISO), tradeUnlockAt: plusDays(minuteOf(NOW_ISO), 7) })).status).toBe(201);
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN }));
    const sealed = await post(`/api/items/${sticker.id}/seal-slab`, { sealedAt: minuteOf(NOW_ISO), paidPriceCents: 100, fxRateAtPurchase: 5 });
    expect((await unseal(sealed.body.data.slabItem.id, { unsealedAt: minuteOf(NOW_ISO) })).status).toBe(201);
  });

  // O campo do modal só tem minuto: a data mais antiga com segundos (CSFloat, ou API sem `acquiredAt`) vale no mesmo minuto (D433).
  test('a data mais antiga oferecida pelo formulário (earliestDate truncada no minuto) é aceita', async () => {
    const slab = await makeSlab({ acquiredAt: '2026-11-10T12:34:45.000Z' });
    const { earliestDate } = await options(slab.id);
    const res = await unseal(slab.id, { unsealedAt: minuteOf(earliestDate) });
    expect(res.status).toBe(201);
  });

  test('no mesmo minuto grava a data do limite; no minuto anterior é recusado (também na selagem)', async () => {
    const acquiredAt = '2026-11-10T12:34:45.000Z';
    const slab = await makeSlab({ acquiredAt });
    expectError(await unseal(slab.id, { unsealedAt: '2026-11-10T12:33:59.999Z' }), 422, 'OPERATION_DATE_INVALID', {
      field: 'unsealedAt', params: { reason: 'BEFORE_SLAB_ACQUIRED', acquiredAt },
    });
    const res = await unseal(slab.id, { unsealedAt: '2026-11-10T12:34:00.000Z' });
    expect(res.status).toBe(201);
    expect(res.body.data.operation.occurredAt).toBe(acquiredAt);
    expect(res.body.data.stickerItem).toMatchObject({ acquiredAt, tradeUnlockAt: plusDays(acquiredAt, 7) });
    expect((await itemOf(slab.id)).consumedAt).toBe(acquiredAt);
    const sticker = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, acquiredAt }));
    const sealBody = { paidPriceCents: 100, fxRateAtPurchase: 5 };
    expectError(await post(`/api/items/${sticker.id}/seal-slab`, { sealedAt: '2026-11-10T12:33:00.000Z', ...sealBody }),
      422, 'OPERATION_DATE_INVALID', { field: 'sealedAt', params: { reason: 'BEFORE_SOURCE_ACQUIRED', acquiredAt } });
    const sealed = await post(`/api/items/${sticker.id}/seal-slab`, { sealedAt: '2026-11-10T12:34:00.000Z', tradeUnlockAt: '2026-11-10T12:34:00.000Z', ...sealBody });
    expect(sealed.status).toBe(201); // "sem bloqueio" (mesma data informada) acompanha a data efetiva
    expect(sealed.body.data.slabItem).toMatchObject({ acquiredAt, tradeUnlockAt: acquiredAt });
  });

  test('retirada com "sem bloqueio" (liberação igual à data informada) no mesmo minuto é aceita; antes da informada não', async () => {
    const acquiredAt = '2026-11-10T12:34:45.000Z';
    const slab = await makeSlab({ acquiredAt });
    const at = '2026-11-10T12:34:00.000Z';
    expectError(await unseal(slab.id, { unsealedAt: at, tradeUnlockAt: '2026-11-10T12:33:00.000Z' }), 422, 'OPERATION_DATE_INVALID', { field: 'tradeUnlockAt' });
    const res = await unseal(slab.id, { unsealedAt: at, tradeUnlockAt: at });
    expect(res.status).toBe(201);
    expect(res.body.data.stickerItem.tradeUnlockAt).toBe(acquiredAt);
  });

  test('o limite no futuro (mesmo minuto do relógio) não puxa a data para o futuro', async () => {
    const acquiredAt = '2026-11-19T15:00:30.000Z'; // NOW_ISO + 30 s
    const slab = await makeSlab({ acquiredAt });
    expectError(await unseal(slab.id, { unsealedAt: NOW_ISO }), 422, 'OPERATION_DATE_INVALID', { field: 'unsealedAt', params: { reason: 'BEFORE_SLAB_ACQUIRED', acquiredAt } });
  });
});

describe('validador do corpo', () => {
  test('campo desconhecido, tipos errados, corpo não objeto, id inválido', async () => {
    const slab = await makeSlab();
    const before = rowCounts();
    expectError(await unseal(slab.id, { sealedAt: UNSEALED }), 400, 'UNKNOWN_FIELD');
    expectError(await unseal(slab.id, { paidPriceCents: 10 }), 400, 'UNKNOWN_FIELD');
    expectError(await unseal(slab.id, { unsealedAt: 5 }), 400, 'INVALID_FIELD', { field: 'unsealedAt' });
    expectError(await unseal(slab.id, { tradeUnlockAt: true }), 400, 'INVALID_FIELD', { field: 'tradeUnlockAt' });
    expectError(await unseal(slab.id, { note: 7 }), 400, 'INVALID_FIELD', { field: 'note' });
    expectError(await unseal(slab.id, []), 400, 'INVALID_BODY');
    expectError(await post('/api/items/abc/unseal-slab', {}), 400, 'INVALID_ID');
    expectError(await get('/api/items/abc/slab-unseal-options'), 400, 'INVALID_ID');
    expect(rowCounts()).toEqual(before);
  });

  test('observação: 500 aceita, 501 recusada; só espaços vira nulo', async () => {
    const slab = await makeSlab();
    expectError(await unseal(slab.id, { note: 'x'.repeat(501) }), 422, 'FIELD_TOO_LONG', { field: 'note' });
    expect((await unseal(slab.id, { note: 'x'.repeat(500) })).body.data.operation.note).toHaveLength(500);
    const other = await makeSlab();
    expect((await unseal(other.id, { note: '   ' })).body.data.operation.note).toBeNull();
  });
});

describe('proteções da API', () => {
  test('exige Content-Type application/json e Host local; nada é gravado', async () => {
    const slab = await makeSlab();
    const before = rowCounts();
    const url = `/api/items/${slab.id}/unseal-slab`;
    expectError(await request(app).post(url), 415, 'UNSUPPORTED_MEDIA_TYPE');
    expectError(await request(app).post(url).set('Content-Type', 'text/plain').send('{}'), 415, 'UNSUPPORTED_MEDIA_TYPE');
    expectError(await request(app).post(url).set('Content-Type', 'application/x-www-form-urlencoded').send('a=1'), 415, 'UNSUPPORTED_MEDIA_TYPE');
    expectError(await request(app).post(url).set('Host', 'evil.example').send({}), 403, 'FORBIDDEN_HOST');
    expectError(await request(app).get(`/api/items/${slab.id}/slab-unseal-options`).set('Host', 'evil.example'), 403, 'FORBIDDEN_HOST');
    expect(rowCounts()).toEqual(before);
  });
});

describe('elegibilidade e prévia', () => {
  test('prévia de um slab elegível (só leitura)', async () => {
    const slab = await makeSlab({ tradeUnlockAt: '2026-11-30T12:00:00.000Z' });
    const before = rowCounts();
    expect(await options(slab.id)).toEqual({
      eligible: true, reason: null,
      slab: { name: SLAB_NAME, localizedName: null, effectiveCostUsdCents: 500, costEstimated: false, tradeUnlockAt: '2026-11-30T12:00:00.000Z', saleState: 'FOR_SALE' },
      sticker: { catalogId: CAT.STICKER_TITAN, name: STICKER_NAME, localizedName: null, imageUrl: expect.anything() },
      earliestDate: ACQUIRED, defaultTradeLockDays: 7,
    });
    expect(rowCounts()).toEqual(before);
    expectError(await get('/api/items/99999/slab-unseal-options'), 404, 'ITEM_NOT_FOUND');
    expectError(await unseal(99999), 404, 'ITEM_NOT_FOUND');
  });

  test('slab comprado, ganho, em trade lock e no holding podem; o sticker nasce à venda com o trade lock padrão', async () => {
    const locked = await makeSlab({ tradeUnlockAt: '2026-11-30T12:00:00.000Z' });
    const a = await unseal(locked.id);
    expect(a.status).toBe(201);
    expect(a.body.data.stickerItem.tradeUnlockAt).toBe(plusDays(UNSEALED, 7)); // o bloqueio do slab não passa
    const held = await makeSlab();
    expect((await post(`/api/items/${held.id}/off-sale`, {})).status).toBe(200);
    expect((await options(held.id)).slab.saleState).toBe('OFF_SALE');
    const b = await unseal(held.id, {});
    expect(b.status).toBe(201);
    expect(b.body.data.stickerItem).toMatchObject({ saleState: 'FOR_SALE', offSaleAt: null });
    const gift = await createItemViaApi(app, { category: 'OUTRO', name: SLAB_NAME, acquisitionType: 'GANHEI', acquiredAt: ACQUIRED });
    expect((await unseal(gift.id)).body.data.stickerItem.cost.effectiveUsdCents).toBe(0);
  });

  test('"Outro" comum, sticker, chaveiro, arma e "Sticker Slab" sem sticker: NOT_A_SLAB e slabUnseal nulo', async () => {
    const units = [
      await makeSlab({ name: 'Chave qualquer' }),
      await makeSlab({ name: 'Sticker Slab' }),
      await makeSlab({ name: 'Sticker Slab |' }),
      await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN })),
      await createItemViaApi(app, purchaseBody({ catalogId: CAT.CHARM_LIL_AVA })),
      await createItemViaApi(app, akBody()),
    ];
    const before = rowCounts();
    for (const unit of units) {
      expect((await itemOf(unit.id)).slabUnseal).toBeNull();
      expectError(await unseal(unit.id), 422, 'SLAB_UNSEAL_NOT_ALLOWED', { params: { reason: 'NOT_A_SLAB', itemId: unit.id } });
      expect((await options(unit.id))).toMatchObject({ eligible: false, reason: 'NOT_A_SLAB', sticker: null });
    }
    expect(rowCounts()).toEqual(before);
  });

  test('sticker fora do catálogo: STICKER_NOT_FOUND, ação desabilitada, nada gerado com nome livre', async () => {
    const slab = await makeSlab({ name: 'Sticker Slab | Não existe' });
    expect(slab.slabUnseal).toEqual({ allowed: false, reason: 'STICKER_NOT_FOUND' });
    const before = rowCounts();
    expectError(await unseal(slab.id), 422, 'SLAB_UNSEAL_NOT_ALLOWED', { params: { reason: 'STICKER_NOT_FOUND', itemId: slab.id } });
    expect(await options(slab.id)).toMatchObject({ eligible: false, reason: 'STICKER_NOT_FOUND', sticker: null });
    expect(rowCounts()).toEqual(before);
  });

  test('renomear para dentro e para fora do prefixo muda a ação', async () => {
    const other = await makeSlab({ name: 'Coisa' });
    expect(other.slabUnseal).toBeNull();
    expect((await patch(`/api/items/${other.id}`, { name: SLAB_NAME })).body.data.slabUnseal).toEqual({ allowed: true });
    expect((await patch(`/api/items/${other.id}`, { name: 'Coisa de novo' })).body.data.slabUnseal).toBeNull();
    expectError(await unseal(other.id), 422, 'SLAB_UNSEAL_NOT_ALLOWED', { params: { reason: 'NOT_A_SLAB', itemId: other.id } });
  });

  test('acentos, "™" e parênteses no nome; nomes repetidos no catálogo ficam com o menor id (lista, detalhe e operação iguais)', async () => {
    const name = 'Sticker | Ninjas in Pyjamas™ (Holo) | Antuérpia 2022';
    addSticker('sticker-zz-dup', name);
    addSticker('sticker-aa-dup', name);
    const slab = await makeSlab({ name: 'Sticker Slab | Ninjas in Pyjamas (Holo) | Antuerpia 2022' });
    expect(slab.slabUnseal).toEqual({ allowed: true });
    const expected = catalogService.findExactMatch({ name, category: 'STICKER' }).id;
    expect((await options(slab.id)).sticker.catalogId).toBe(expected);
    const res = await unseal(slab.id);
    expect(res.status).toBe(201);
    expect(res.body.data.stickerItem).toMatchObject({ catalogId: expected, name });
  });

  test('consumido (aplicado, já retirado) e vendido: erros próprios; dois envios seguidos', async () => {
    const applied = await makeSlab();
    const ak = await createItemViaApi(app, akBody());
    expect((await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: applied.id, pattern: 1, appliedAt: UNSEALED })).status).toBe(201);
    expectError(await unseal(applied.id), 409, 'ITEM_CONSUMED', { params: { itemId: applied.id } });
    expect(await options(applied.id)).toMatchObject({ eligible: false, reason: 'CONSUMED', slab: { saleState: null } });

    const slab = await makeSlab();
    expect((await unseal(slab.id)).status).toBe(201);
    const before = rowCounts();
    expectError(await unseal(slab.id), 409, 'ITEM_CONSUMED');
    expect(rowCounts()).toEqual(before);

    const sold = await makeSlab();
    expect((await post(`/api/items/${sold.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 900, soldAt: UNSEALED })).status).toBe(200);
    expectError(await unseal(sold.id), 409, 'ITEM_NOT_IN_STOCK');
    expect(await options(sold.id)).toMatchObject({ eligible: false, reason: 'NOT_IN_STOCK' });
    expect((await itemOf(sold.id)).slabUnseal).toBeNull();
  });
});

describe('slabUnseal nas listas', () => {
  test('igual em lista, grupos e detalhe; nulo em vendas, consumidas e no que não é slab', async () => {
    const ok = await makeSlab();
    const missing = await makeSlab({ name: 'Sticker Slab | Não existe' });
    const plain = await makeSlab({ name: 'Coisa' });
    const sold = await makeSlab();
    await post(`/api/items/${sold.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 900, soldAt: UNSEALED });
    const list = (await get('/api/items')).body.data.items;
    const units = (await get('/api/items/groups')).body.data.groups.flatMap((g) => g.units);
    for (const [item, expected] of [[ok, { allowed: true }], [missing, { allowed: false, reason: 'STICKER_NOT_FOUND' }], [plain, null]]) {
      expect((await itemOf(item.id)).slabUnseal).toEqual(expected);
      expect(list.find((i) => i.id === item.id).slabUnseal).toEqual(expected);
      expect(units.find((i) => i.id === item.id).slabUnseal).toEqual(expected);
    }
    const sales = (await get('/api/items/sales')).body.data.items;
    expect(sales.map((i) => i.slabUnseal)).toEqual([null]);
  });

  test('sem slab em estoque nenhuma lista consulta o catálogo por nome; com slabs, uma consulta por lista', async () => {
    // Sem sticker no estoque: a conferência do nome do slab da selagem (15.3) consulta por nome para os stickers, à parte desta.
    await createItemViaApi(app, akBody());
    await makeSlab({ name: 'Coisa' });
    await makeSlab({ name: 'Sticker Slab' });
    const many = jest.spyOn(catalogService, 'findExactMatches');
    const one = jest.spyOn(catalogService, 'findExactMatch');
    for (const url of ['/api/items', '/api/items/groups', '/api/items/sales']) await get(url).expect(200);
    expect(many).not.toHaveBeenCalled();
    expect(one).not.toHaveBeenCalled();

    await makeSlab();
    await makeSlab();
    await makeSlab({ name: 'Sticker Slab | Crown (Foil)' });
    for (const url of ['/api/items', '/api/items/groups']) {
      many.mockClear();
      await get(url).expect(200);
      expect(many).toHaveBeenCalledTimes(1);
    }
    expect(one).not.toHaveBeenCalled();
  });
});

describe('regressão: "Aplicar do estoque" e selagem', () => {
  test('o slab (cadastrado e selado) segue candidato a aplicar; "Outro" fora do prefixo ou do catálogo não', async () => {
    const registered = await makeSlab();
    const unknown = await makeSlab({ name: 'Sticker Slab | Não existe' });
    const empty = await makeSlab({ name: 'Sticker Slab' });
    const plain = await makeSlab({ name: 'Coisa' });
    const ak = await createItemViaApi(app, akBody());
    const ids = (await get(`/api/items/${ak.id}/apply-candidates`)).body.data.candidates.map((c) => c.itemId);
    expect(ids).toContain(registered.id);
    for (const u of [unknown, empty, plain]) expect(ids).not.toContain(u.id);
    const res = await post(`/api/items/${ak.id}/apply-component`, { sourceItemId: registered.id, pattern: 2 });
    expect(res.status).toBe(201);
    expect(res.body.data.item.components.find((c) => c.kind === 'STICKER_SLAB')).toMatchObject({ name: SLAB_NAME, catalogId: CAT.STICKER_TITAN });
  });
});

describe('proteções das unidades', () => {
  test('sticker gerado trava aquisição, data e custo; trade lock é editável; slab consumido não muda; excluir o sticker é ITEM_IN_OPERATION', async () => {
    const slab = await makeSlab();
    const { stickerItem } = (await unseal(slab.id)).body.data;
    expectError(await patch(`/api/items/${stickerItem.id}`, { acquisitionType: 'GANHEI' }), 409, 'GENERATED_FIELD_LOCKED', { field: 'acquisitionType' });
    expectError(await patch(`/api/items/${stickerItem.id}`, { acquiredAt: ACQUIRED }), 409, 'GENERATED_FIELD_LOCKED', { field: 'acquiredAt' });
    expectError(await patch(`/api/items/${stickerItem.id}`, { purchasePriceCents: 10 }), 422, 'GENERATED_COST_NOT_ALLOWED');
    expect((await patch(`/api/items/${stickerItem.id}`, { tradeUnlockAt: '2026-11-18T12:00:00.000Z' })).status).toBe(200);
    expectError(await del(`/api/items/${stickerItem.id}`), 409, 'ITEM_IN_OPERATION');
    expectError(await patch(`/api/items/${slab.id}`, { name: 'x' }), 409, 'ITEM_CONSUMED');
    expectError(await post(`/api/items/${slab.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 100, soldAt: UNSEALED }), 409, 'ITEM_CONSUMED');
    expect((await del(`/api/items/${slab.id}`)).status).toBe(409);
  });
});
