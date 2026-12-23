'use strict';

// Fechamento 16.6 (D433): data informada no mesmo minuto do limite inferior (o formulário só tem minuto) vale como o limite, em todas as
// operações; fora do minuto continua recusada. Banco em memória; sem rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const { assertDate } = require('../../src/services/operations/operationDates');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const ACQUIRED = '2026-11-15T12:00:45.000Z';
const INFORMED = '2026-11-15T12:00:00.000Z'; // o que o campo do formulário envia
const PREVIOUS_MINUTE = '2026-11-15T11:59:59.999Z';

beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
});
afterAll(() => closeDb());

const post = (url, body = {}) => request(app).post(url).send(body);
const akBody = (extra = {}) => purchaseBody({ exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000, acquiredAt: ACQUIRED, ...extra });
const stickerBody = (extra = {}) => purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 50, acquiredAt: ACQUIRED, ...extra });
const dateError = (res, field) => expectError(res, 422, 'OPERATION_DATE_INVALID', { field });

describe('assertDate', () => {
  const now = new Date('2026-11-19T15:00:00.000Z');
  const bounds = [{ reason: 'BEFORE_TARGET_ACQUIRED', at: '2026-11-10T00:00:00.000Z' }, { reason: 'BEFORE_SOURCE_ACQUIRED', at: ACQUIRED }];

  test('devolve a data informada quando ela já respeita os limites', () => {
    const date = new Date('2026-11-16T00:00:00.000Z');
    expect(assertDate(date, { now, lowerBounds: bounds })).toBe(date);
    expect(assertDate(date, { now })).toBe(date);
  });

  test('mesmo minuto: devolve o limite mais recente; minuto anterior: recusa', () => {
    expect(assertDate(new Date(INFORMED), { now, lowerBounds: bounds }).toISOString()).toBe(ACQUIRED);
    expect(() => assertDate(new Date(PREVIOUS_MINUTE), { now, lowerBounds: bounds })).toThrow();
  });

  test('a venda é conferida depois do ajuste', () => {
    expect(() => assertDate(new Date(INFORMED), { now, lowerBounds: bounds, soldAt: '2026-11-15T12:00:30.000Z' }))
      .toThrow(expect.objectContaining({ params: { reason: 'AFTER_SALE', soldAt: '2026-11-15T12:00:30.000Z' } }));
  });

  test('nunca devolve data no futuro', () => {
    expect(() => assertDate(new Date(INFORMED), { now: new Date('2026-11-15T12:00:10.000Z'), lowerBounds: bounds })).toThrow();
  });
});

describe('cada operação grava a data efetiva', () => {
  test('aplicar do estoque e "remover para sempre"', async () => {
    const ak = await createItemViaApi(app, akBody());
    const sticker = await createItemViaApi(app, stickerBody());
    const url = `/api/items/${ak.id}/apply-component`;
    dateError(await post(url, { sourceItemId: sticker.id, slot: 0, appliedAt: PREVIOUS_MINUTE }), 'appliedAt');
    const res = await post(url, { sourceItemId: sticker.id, slot: 0, appliedAt: INFORMED });
    expect(res.status).toBe(201);
    expect(res.body.data.operation.occurredAt).toBe(ACQUIRED);
    const component = res.body.data.item.components[0];
    const scraped = await post(`/api/items/${ak.id}/components/${component.id}/scrape-off`, { occurredAt: INFORMED });
    expect(scraped.status).toBe(200);
    expect(scraped.body.data.operation.occurredAt).toBe(ACQUIRED);
  });

  test('conversão em lembrança, com "sem bloqueio"', async () => {
    const ak = await createItemViaApi(app, akBody());
    const body = { paidPriceCents: 1100, fxRateAtPurchase: 5.5 };
    dateError(await post(`/api/items/${ak.id}/convert-souvenir`, { ...body, convertedAt: PREVIOUS_MINUTE }), 'convertedAt');
    const res = await post(`/api/items/${ak.id}/convert-souvenir`, { ...body, convertedAt: INFORMED, tradeUnlockAt: INFORMED });
    expect(res.status).toBe(201);
    expect(res.body.data.operation.occurredAt).toBe(ACQUIRED);
    expect(res.body.data.item).toMatchObject({ tradeUnlockAt: ACQUIRED, forSaleSince: ACQUIRED });
  });

  test('separar, com "sem bloqueio"', async () => {
    const ak = await createItemViaApi(app, akBody({ components: [{ kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 1 }] }));
    const component = ak.components[0];
    const url = `/api/items/${ak.id}/components/${component.id}/detach`;
    dateError(await post(url, { hangingShareBp: 2000, detachedAt: PREVIOUS_MINUTE }), 'detachedAt');
    const res = await post(url, { hangingShareBp: 2000, detachedAt: INFORMED, tradeUnlockAt: INFORMED });
    expect(res.status).toBe(201);
    expect(res.body.data.operation.occurredAt).toBe(ACQUIRED);
    expect(res.body.data.detachedItem).toMatchObject({ acquiredAt: ACQUIRED, tradeUnlockAt: ACQUIRED });
  });

  test('abrir: data, item obtido e "sem bloqueio"', async () => {
    const capsule = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CAPSULE_KATO14, purchasePriceCents: 120, acquiredAt: ACQUIRED }));
    const url = `/api/items/${capsule.id}/open`;
    const generated = { catalogId: CAT.STICKER_TITAN, tradeUnlockAt: INFORMED };
    dateError(await post(url, { openedAt: PREVIOUS_MINUTE, generated }), 'openedAt');
    const res = await post(url, { openedAt: INFORMED, generated });
    expect(res.status).toBe(201);
    expect(res.body.data.operation.occurredAt).toBe(ACQUIRED);
    expect(res.body.data.generatedItem).toMatchObject({ acquiredAt: ACQUIRED, tradeUnlockAt: ACQUIRED });
  });
});
