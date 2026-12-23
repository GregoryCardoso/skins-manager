'use strict';

// Etapa 17.3: crafts salvos (D441, D442) e migração v032. Banco em memória (e temporário no teste de migração), relógio fixo, sem rede.
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const database = require('../../src/config/database');
const { MIGRATIONS } = require('../../src/config/migrations');
const Store = require('../../src/models/Store');
const { TU, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { NOW, purchaseBody, createItemViaApi, expectError } = require('../helpers/apiFixtures');
const { importCatalogFixture } = require('../helpers/catalog');
const createStore = async (app, body) => (await request(app).post('/api/stores').set('Content-Type', 'application/json').send(body).expect(201)).body.data;
const { createApp } = require('../../src/app');

const { getDb, closeDb } = database;
let app;
let current;

beforeEach(() => {
  freshDb();
  importCatalogFixture();
  seedTradeUpCatalog();
  current = new Date(NOW);
  app = createApp({ now: () => new Date(current), fetchFn: () => { throw new Error('sem rede'); } });
});
afterAll(() => closeDb());

const send = (method, url, body) => request(app)[method](url).set('Content-Type', 'application/json').send(body);
const data = async (promise, status = 200) => {
  const res = await promise;
  expect([res.status, res.body.error]).toEqual([status, undefined]);
  return res.body.data;
};
const save = (craft, name = 'Meu craft') => data(send('post', '/api/crafts', { name, craft }), 201);
const get = (id) => data(request(app).get(`/api/crafts/${id}`));
const list = async () => (await data(request(app).get('/api/crafts'))).crafts;
const fromCatalog = (catalogId = TU.A_MS1, extra = {}) => ({ source: 'CATALOG', catalogId, floatValue: 0.3, price: { cents: 100, currency: 'USD' }, ...extra });
const make = (extra = {}) =>
  createItemViaApi(app, purchaseBody({ catalogId: TU.A_MS1, floatValue: 0.3, variant: 'NORMAL', purchasePriceCents: 100, ...extra }));
const count = (table) => getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('ciclo completo: criar, ler, listar, substituir e excluir', async () => {
  const item = await make();
  const [shop] = Store.findAll();
  const craft = {
    saleStoreId: shop.id,
    inputs: [{ source: 'STOCK', itemId: item.id }, fromCatalog(TU.A_MS1, { price: { cents: 0, currency: 'BRL', storeId: shop.id } })],
    outcomePrices: [
      { catalogId: TU.A_R2, exterior: 'BS', stattrak: false, price: { cents: 700, currency: 'USD' }, storeId: shop.id },
      { catalogId: TU.A_R2, exterior: 'BS', stattrak: false, price: { cents: 999, currency: 'USD' } },
      { catalogId: 'sumiu', exterior: null, stattrak: true },
    ],
  };
  const created = await save(craft, '  Teste  ');
  expect(created).toMatchObject({ name: 'Teste', createdAt: current.toISOString(), updatedAt: current.toISOString() });
  expect(created.craft).toEqual({
    saleStoreId: shop.id,
    inputs: [
      { source: 'STOCK', itemId: item.id },
      { source: 'CATALOG', catalogId: TU.A_MS1, floatValue: 0.3, variant: 'NORMAL', price: { cents: 0, currency: 'BRL', storeId: shop.id } },
    ],
    outcomePrices: [
      { catalogId: TU.A_R2, exterior: 'BS', stattrak: false, price: { cents: 700, currency: 'USD' }, storeId: shop.id },
      { catalogId: 'sumiu', exterior: null, stattrak: true, price: null, storeId: null },
    ],
  });
  expect(created.evaluation).toMatchObject({ status: 'PARTIAL', requiredCount: 10 });
  expect(await get(created.id)).toEqual(created);
  // O que o GET devolve é aceito de volta pelo evaluate.
  await data(send('post', '/api/crafts/evaluate', { craft: created.craft }));

  current = new Date(NOW.getTime() + 1000);
  const second = await save({ inputs: [fromCatalog()] }, 'Outro');
  expect((await list()).map((c) => c.id)).toEqual([second.id, created.id]);
  current = new Date(NOW.getTime() + 2000);
  const replaced = await data(send('put', `/api/crafts/${created.id}`, { name: 'Novo', craft: { inputs: [fromCatalog(TU.A_MS2)] } }));
  expect(replaced).toMatchObject({ name: 'Novo', createdAt: NOW.toISOString(), updatedAt: current.toISOString() });
  expect(replaced.craft).toMatchObject({ saleStoreId: null, outcomePrices: [] });
  expect((await list())[0]).toMatchObject({ id: created.id, inputCount: 1, unavailableCount: 0, status: 'PARTIAL', totals: { costUsdCents: 100 } });
  expect(count('craft_plan_inputs')).toBe(2);

  expect(await data(request(app).delete(`/api/crafts/${created.id}`))).toEqual({ id: created.id });
  await data(request(app).delete(`/api/crafts/${second.id}`));
  expect([count('craft_plans'), count('craft_plan_inputs'), count('craft_plan_outcomes')]).toEqual([0, 0, 0]);
});

test('erros: id, nome, corpo, loja e Content-Type', async () => {
  const craft = { inputs: [fromCatalog()] };
  expectError(await request(app).get('/api/crafts/99'), 404, 'CRAFT_NOT_FOUND');
  expectError(await send('put', '/api/crafts/99', { name: 'x', craft }), 404, 'CRAFT_NOT_FOUND');
  expectError(await request(app).delete('/api/crafts/99'), 404, 'CRAFT_NOT_FOUND');
  expectError(await request(app).get('/api/crafts/abc'), 400, 'INVALID_ID');
  expectError(await send('post', '/api/crafts', { craft }), 400, 'REQUIRED_FIELD', { field: 'name' });
  expectError(await send('post', '/api/crafts', { name: '   ', craft }), 400, 'REQUIRED_FIELD', { field: 'name' });
  expectError(await send('post', '/api/crafts', { name: 'a'.repeat(101), craft }), 400, 'FIELD_TOO_LONG', { field: 'name' });
  expectError(await send('post', '/api/crafts', { name: 'x' }), 400, 'REQUIRED_FIELD', { field: 'craft' });
  expectError(await send('post', '/api/crafts', { name: 'x', craft, extra: 1 }), 400, 'UNKNOWN_FIELD');
  expectError(await send('post', '/api/crafts', { name: 'x', craft: { saleStoreId: 999, ...craft } }), 400, 'STORE_NOT_FOUND', { field: 'saleStoreId' });
  expectError(await send('post', '/api/crafts', { name: 'x', craft: { inputs: [fromCatalog(TU.A_MS1, { floatValue: undefined })] } }), 422, 'FLOAT_REQUIRED');
  expectError(await request(app).post('/api/crafts').set('Content-Type', 'text/plain').send('x'), 415, 'UNSUPPORTED_MEDIA_TYPE');
  expect(count('craft_plans')).toBe(0);
});

test('item excluído ou vendido: não impede excluir, fica indisponível com o retrato salvo', async () => {
  const item = await make();
  const sold = await make();
  const saved = await save({ inputs: [{ source: 'STOCK', itemId: item.id }, { source: 'STOCK', itemId: sold.id }] });
  getDb().prepare("UPDATE items SET status = 'CONSUMIDO', consumed_at = ? WHERE id = ?").run(NOW.toISOString(), sold.id);
  await data(request(app).delete(`/api/items/${item.id}`));
  const after = await get(saved.id);
  expect(after.craft.inputs).toEqual([
    { source: 'STOCK', itemId: null, name: item.name, variant: 'NORMAL', floatValue: 0.3 },
    { source: 'STOCK', itemId: sold.id },
  ]);
  expect(after.evaluation.status).toBe('BLOCKED');
  expect(after.evaluation.inputs.map((i) => i.unavailable)).toEqual(['DELETED', 'CONSUMED']);
  expect(after.evaluation.inputs[0]).toMatchObject({ name: item.name, floatValue: 0.3 });
  expect((await list())[0]).toMatchObject({ unavailableCount: 2, status: 'BLOCKED' });
  // Salvar de novo com o retrato mantém o nome; um id que não existe mais vira entrada sem unidade.
  const again = await data(send('put', `/api/crafts/${saved.id}`, { name: 'x', craft: after.craft }));
  expect(again.craft).toEqual(after.craft);
  const stale = await save({ inputs: [{ source: 'STOCK', itemId: 9999 }] });
  expect(stale.craft.inputs).toEqual([{ source: 'STOCK', itemId: null, name: '#9999', variant: null, floatValue: null }]);
});

test('craft salvo não é lançamento: a loja pode ser excluída ou mudar de moeda', async () => {
  const shop = await createStore(app, { name: 'So no craft', currency: 'USD' });
  const saved = await save({
    saleStoreId: shop.id,
    inputs: [fromCatalog(TU.A_MS1, { price: { cents: 250, currency: 'USD', storeId: shop.id } })],
    outcomePrices: [{ catalogId: TU.A_R2, exterior: 'BS', stattrak: false, price: { cents: 700, currency: 'USD' }, storeId: shop.id }],
  });
  await data(send('patch', `/api/stores/${shop.id}`, { currency: 'BRL' }));
  expect((await get(saved.id)).craft.inputs[0].price).toEqual({ cents: 250, currency: 'USD', storeId: shop.id });
  await data(request(app).delete(`/api/stores/${shop.id}`));
  const after = await get(saved.id);
  expect(after.craft).toMatchObject({ saleStoreId: null, inputs: [{ price: { cents: 250, currency: 'USD', storeId: null } }] });
  expect(after.craft.outcomePrices[0]).toMatchObject({ storeId: null, price: { cents: 700 } });
});

test('catálogo mudou: a skin salva que não vale mais fica indisponível, sem derrubar a leitura', async () => {
  const saved = await save({ inputs: [fromCatalog()] });
  getDb().prepare('UPDATE catalog_items SET max_float = 0.1 WHERE id = ?').run(TU.A_MS1);
  const after = await get(saved.id);
  expect(after.evaluation).toMatchObject({ status: 'BLOCKED', errors: [{ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'NOT_VALID_IN_CATALOG' }] });
  expect((await list())[0].unavailableCount).toBe(1);
  // Reavaliar e salvar de novo também não derrubam a conta; o formulário pode corrigir o float.
  const again = await data(send('post', '/api/crafts/evaluate', { craft: after.craft }));
  expect(again.errors).toEqual([{ reason: 'INPUT_UNAVAILABLE', inputKey: 'i0', unavailable: 'NOT_VALID_IN_CATALOG' }]);
  expect(again.inputs[0]).toMatchObject({ floatValue: 0.3, minFloat: 0, maxFloat: 0.1 });
  await data(send('put', `/api/crafts/${saved.id}`, { name: 'x', craft: after.craft }));
});

test('unidade excluída com o craft aberto: o nome enviado é mantido ao salvar de novo', async () => {
  const item = await make();
  const saved = await save({ inputs: [{ source: 'STOCK', itemId: item.id }] });
  await data(request(app).delete(`/api/items/${item.id}`));
  const draft = { inputs: [{ source: 'STOCK', itemId: item.id, name: item.name, variant: 'NORMAL', floatValue: 0.3 }] };
  expect((await data(send('post', '/api/crafts/evaluate', { craft: draft }))).inputs[0]).toMatchObject({ name: item.name, unavailable: 'DELETED' });
  const after = await data(send('put', `/api/crafts/${saved.id}`, { name: 'x', craft: draft }));
  expect(after.craft.inputs).toEqual([{ source: 'STOCK', itemId: null, name: item.name, variant: 'NORMAL', floatValue: 0.3 }]);
});

test('salvar não altera itens, operações, saldos nem lucro real', async () => {
  const item = await make();
  const snapshot = async () => [
    getDb().prepare('SELECT * FROM items').all(), count('item_operations'), count('store_balances'),
    await data(request(app).get('/api/profit/summary')), await data(request(app).get('/api/store-balances')),
  ];
  const before = await snapshot();
  const saved = await save({ inputs: [{ source: 'STOCK', itemId: item.id }] });
  await list();
  await data(request(app).delete(`/api/crafts/${saved.id}`));
  expect(await snapshot()).toEqual(before);
});

test('migração v032: só cria as tabelas, com backup antes; v031 com dados continua igual', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-v32-'));
  try {
    closeDb();
    const file = path.join(dir, 'inventory.sqlite');
    database.openDatabase(file, { migrations: MIGRATIONS.filter((m) => m.version <= 31) }).close();
    const db = database.openDatabase(file, { now: new Date(NOW) });
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(32);
      for (const table of ['craft_plans', 'craft_plan_inputs', 'craft_plan_outcomes']) {
        expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n).toBe(0);
      }
      expect(db.pragma('foreign_key_check')).toEqual([]);
      expect(fs.readdirSync(path.join(dir, 'backups')).filter((n) => n.startsWith('inventory-v31-'))).toHaveLength(1);
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loja de venda e loja de um resultado excluídas: os nomes vêm sem repetição e somem ao salvar de novo', async () => {
  const shop = await createStore(app, { name: 'Loja Venda', currency: 'USD', saleFeeType: 'DEDUCTED', saleFeeRate: 0.02 });
  const other = await createStore(app, { name: 'Loja Resultado', currency: 'USD', saleFeeType: 'DEDUCTED', saleFeeRate: 0.02 });
  const created = await save({
    saleStoreId: shop.id, inputs: [fromCatalog()],
    outcomePrices: [{ catalogId: TU.A_R1, exterior: 'FN', stattrak: false, price: { cents: 900, currency: 'USD' }, storeId: other.id }],
  });
  await data(request(app).delete(`/api/stores/${shop.id}`));
  await data(request(app).delete(`/api/stores/${other.id}`));
  const read = await get(created.id);
  expect(read.lostStoreNames).toEqual(['Loja Venda', 'Loja Resultado']);
  expect(read.craft.saleStoreId).toBeNull();
  expect(read.evaluation.saleStore).not.toBeNull();
  const again = await data(send('put', `/api/crafts/${created.id}`, { name: 'x', craft: read.craft }));
  expect(again.lostStoreNames).toEqual([]);
});

test('loja de "onde achou" excluída depois de salvar: o nome vem em lostStoreNames e o preço continua', async () => {
  const shop = await createStore(app, { name: 'Loja Temporária', currency: 'USD', saleFeeType: 'DEDUCTED', saleFeeRate: 0.02 });
  const created = await save({ inputs: [fromCatalog(TU.A_MS1, { price: { cents: 100, currency: 'USD', storeId: shop.id } })] });
  expect(created.lostStoreNames).toEqual([]);
  await data(request(app).delete(`/api/stores/${shop.id}`));
  const read = await get(created.id);
  expect(read.lostStoreNames).toEqual(['Loja Temporária']);
  expect(read.craft.inputs[0].price).toEqual({ cents: 100, currency: 'USD', storeId: null });
  // A faixa de float da skin acompanha cada entrada (para editar o float de um craft aberto).
  expect(read.evaluation.inputs[0]).toMatchObject({ minFloat: expect.any(Number), maxFloat: expect.any(Number) });
});
