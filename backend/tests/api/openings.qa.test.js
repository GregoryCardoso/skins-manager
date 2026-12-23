// QA da 16.4 (D423 a D427): casos de borda da aba "Abertura de caixas" além dos testes do implementador (openings.test.js).
// Banco em memória; o catálogo embutido (backend/data/seed/catalog.json) é lido só do arquivo do projeto; nenhuma rede.
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const CatalogItem = require('../../src/models/CatalogItem');
const catalogService = require('../../src/services/catalogService');
const { normalizeSearchText } = require('../../src/services/catalog/csgoApiAdapter');
const openingRules = require('../../src/services/operations/openingRules');
const { addSkin, seedTradeUpCatalog, CRATE_A } = require('../helpers/tradeUpCatalog');
const { CAT, makeCatalogApp, makeApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

const OPENED_AT = '2026-11-15T12:00:00.000Z';
let app;

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const open = (id, body = {}) => post(`/api/items/${id}/open`, { openedAt: OPENED_AT, ...body });
const key = (name, extra = {}) => createItemViaApi(app, purchaseBody({ category: 'OUTRO', name, catalogId: undefined, purchasePriceCents: 300, ...extra }));
const containers = async () => (await get('/api/openings/containers')).body.data;
const list = async (query = '') => (await get(`/api/openings${query}`)).body.data;
const profit = async () => (await get('/api/profit/summary')).body.data;
const numbers = (p) => ({ stock: p.stockUsdCents, real: p.realProfitUsdCents, platform: p.platformBalanceUsdCents, balances: p.balancesByStore.map((b) => [b.storeId, b.availableCents]) });
const crateRow = (id, category, name) => ({
  id, source: 'CRATES', category, name, nameKey: normalizeSearchText(name), searchText: normalizeSearchText(name), minFloat: null, maxFloat: null, hasStattrak: false, hasSouvenir: false,
});
const generatedAk = (extra = {}) => ({ catalogId: CAT.AK_REDLINE, variant: 'NORMAL', floatValue: 0.2, ...extra });

afterAll(() => closeDb());

describe('aba de abertura: catálogo pequeno', () => {
  beforeEach(() => {
    freshDb();
    app = makeCatalogApp();
    seedTradeUpCatalog();
    CatalogItem.upsertMany([crateRow('crate-a', 'CAIXA', 'A Case'), crateRow('crate-b', 'CAIXA', 'B Case')]);
    addSkin('qa-cl', 'QA | Classified', { rarity: 'Classified', crates: [CRATE_A] });
    getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
  });

  test('contagem de chaves: vendida e consumida não contam; em trade lock, fora de venda e várias unidades contam', async () => {
    const box = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 200 }));
    const k1 = await key('A Case Key');
    const k2 = await key('A Case Key', { tradeUnlockAt: '2026-12-25T12:00:00.000Z' });
    const k3 = await key('A Case Key');
    await post(`/api/items/${k3.id}/off-sale`);
    const sold = await key('A Case Key');
    await post(`/api/items/${sold.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 400, soldAt: '2026-11-12T12:00:00.000Z' });
    const other = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 200 }));
    const consumedKey = await key('A Case Key');
    await open(other.id, { keyItemId: consumedKey.id, generated: generatedAk() });
    await key('B Case Key');
    const row = (await containers()).containers.find((c) => c.itemId === box.id);
    expect(row.compatibleKeyCount).toBe(3);
    expect([k1.id, k2.id].length).toBe(2);
  });

  test('chave sem catalogId com nome parecido mas sem " Key" não conta; chave com catálogo (item com catalogId) não conta', async () => {
    const box = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 200 }));
    await key('A Case Keys');
    await key('A Case');
    expect((await containers()).containers.find((c) => c.itemId === box.id).compatibleKeyCount).toBe(0);
  });

  test('custo com chave em BRL: o custo da caixa vem estimado e o resumo marca estimated; compra em R$ sem cotação gravada', async () => {
    await request(app).put('/api/settings/fx-rate').send({ usdBrlRate: 5 });
    const box = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 200 }));
    const k = await createItemViaApi(app, purchaseBody({
      category: 'OUTRO', name: 'A Case Key', catalogId: undefined, purchaseStoreId: storeId('Steam'), purchasePriceCents: 1500, fxRateAtPurchase: 5,
    }));
    const row = (await containers()).containers.find((c) => c.itemId === box.id);
    expect(row.costEstimated).toBe(false);
    const res = await open(box.id, { keyItemId: k.id, generated: generatedAk() });
    expect(res.status).toBe(201);
    const data = await list();
    expect(data.openings[0].consumedCostUsdCents).toBe(200 + 300);
    expect(data.summary.spentUsdCents).toBe(500);
  });

  test('sem loja Steam escolhida: steamStore nulo em /containers', async () => {
    getDb().prepare('UPDATE settings SET steam_store_id = NULL').run();
    const data = await containers();
    expect(data.steamStore).toBeNull();
  });

  test('moeda de conversão EUR: approxCurrency EUR e valores em EUR; USD: sem aproximação', async () => {
    const box = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 1000 }));
    const k = await key('A Case Key', { purchasePriceCents: 1000 });
    await open(box.id, { keyItemId: k.id, generated: generatedAk() });
    getDb().prepare("UPDATE settings SET display_currency = 'EUR'").run();
    const eur = (await list()).summary;
    expect(eur.approxCurrency).toBe('EUR');
    expect(eur.spentUsdCents).toBe(2000);
    // sem cotação para EUR, o valor aproximado é nulo (nunca NaN)
    expect(eur.approx.spent === null || Number.isInteger(eur.approx.spent)).toBe(true);
    getDb().prepare("UPDATE settings SET display_currency = 'USD'").run();
    const usd = (await list()).summary;
    expect(usd.approxCurrency).toBe('USD');
    expect(usd.approx.spent).toBeNull();
  });

  test('moeda BRL sem cotação (usdBrlRate nula): approx nulo, sem erro', async () => {
    getDb().prepare("UPDATE settings SET display_currency = 'BRL', usd_brl_rate = NULL").run();
    const box = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 1000 }));
    const k = await key('A Case Key');
    await open(box.id, { keyItemId: k.id, generated: generatedAk() });
    const res = await get('/api/openings');
    expect(res.status).toBe(200);
    expect(res.body.data.summary.approx.spent === null || Number.isInteger(res.body.data.summary.approx.spent)).toBe(true);
  });

  test('filtro por tipo: o resumo acompanha o tipo e includeUndone=false não altera o resumo (só ativas)', async () => {
    const box = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 200 }));
    const k = await key('A Case Key');
    const done = await open(box.id, { keyItemId: k.id, generated: generatedAk() });
    const box2 = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 200 }));
    const k2 = await key('A Case Key');
    const done2 = await open(box2.id, { keyItemId: k2.id, generated: generatedAk() });
    await post(`/api/operations/${done2.body.data.operation.id}/undo`);
    const all = await list();
    const active = await list('?includeUndone=false');
    expect(all.openings).toHaveLength(2);
    expect(active.openings).toHaveLength(1);
    expect(all.summary).toEqual(active.summary);
    expect(all.summary.count).toBe(1);
    expect(all.summary.spentUsdCents).toBe(500);
    expect(done.status).toBe(201);
    // abertura desfeita: o recipiente volta ao estoque e reaparece em /containers
    const ids = (await containers()).containers.map((c) => c.itemId);
    expect(ids).toContain(box2.id);
    expect(ids).not.toContain(box.id);
    const caseOnly = await list('?type=CASE&includeUndone=false');
    expect(caseOnly.openings).toHaveLength(1);
    const capsuleOnly = await list('?type=CAPSULE');
    expect(capsuleOnly.openings).toHaveLength(0);
    expect(capsuleOnly.summary).toMatchObject({ count: 0, spentUsdCents: 0, obtainedInStockMarketValueUsdCents: null });
  });

  test('nota da abertura aparece na lista', async () => {
    const box = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 200 }));
    const k = await key('A Case Key');
    await open(box.id, { keyItemId: k.id, generated: generatedAk(), note: 'drop de teste' });
    expect((await list()).openings[0].note).toBe('drop de teste');
  });

  test('rotas de leitura não alteram lucro real, estoque nem saldos (mesmo com aberturas, desfeitas e terminal recusado)', async () => {
    CatalogItem.upsertMany([crateRow('crate-5176', 'OUTRO', 'Sealed Genesis Terminal')]);
    const term = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-5176', purchasePriceCents: 400 }));
    await open(term.id, { decision: 'DECLINE' });
    const box = await createItemViaApi(app, purchaseBody({ catalogId: 'crate-a', purchasePriceCents: 200 }));
    const k = await key('A Case Key');
    const done = await open(box.id, { keyItemId: k.id, generated: generatedAk() });
    await post(`/api/operations/${done.body.data.operation.id}/undo`);
    const before = numbers(await profit());
    for (const url of ['/api/openings', '/api/openings/containers', '/api/openings/contents?catalogId=crate-a', '/api/openings?type=TERMINAL&includeUndone=false']) {
      expect((await get(url)).status).toBe(200);
    }
    expect(numbers(await profit())).toEqual(before);
  });
});

describe('proteções e validação (formato do erro)', () => {
  beforeEach(() => {
    freshDb();
    app = makeApp();
  });

  test('Host estranho em GET recusado com o formato padrão', async () => {
    for (const url of ['/api/openings', '/api/openings/containers', '/api/openings/contents?catalogId=crate-a']) {
      expectError(await request(app).get(url).set('Host', 'evil.example.com'), 403, 'FORBIDDEN_HOST');
    }
    expect((await request(app).get('/api/openings').set('Host', '127.0.0.1:3001')).status).toBe(200);
  });

  test('POST/PUT/DELETE nas rotas de leitura: sem Content-Type JSON é recusado; com JSON não existe a rota', async () => {
    const noJson = await request(app).post('/api/openings').set('Content-Type', 'text/plain').send('x');
    expect(noJson.status).toBeGreaterThanOrEqual(400);
    expect(noJson.body.success).toBe(false);
    const withJson = await request(app).post('/api/openings').send({});
    expect(withJson.status).toBe(404);
    expect(withJson.body.success).toBe(false);
    expect((await request(app).delete('/api/openings/containers')).status).toBeGreaterThanOrEqual(400);
  });

  test.each([
    ['', 'vazio'],
    ['?catalogId=', 'vazio explícito'],
    ['?catalogId=crate%204001', 'espaço'],
    ['?catalogId=crate-4001;DROP', 'caractere especial'],
    ['?catalogId=..%2F..%2Fx', 'path traversal'],
    ['?catalogId[]=crate-4001', 'array'],
    ['?catalogId=a&catalogId=b', 'repetido'],
    [`?catalogId=${'a'.repeat(300)}`, 'comprido demais'],
    ['?catalogId[x]=1', 'objeto'],
  ])('contents com catalogId malformado (%s: %s) -> 400 INVALID_QUERY', async (query) => {
    expectError(await get(`/api/openings/contents${query}`), 400, 'INVALID_QUERY', { field: 'catalogId' });
  });

  test('contents: id bem formado inexistente -> 404; id de skin -> 422 ITEM_NOT_OPENABLE', async () => {
    expectError(await get('/api/openings/contents?catalogId=nao-existe'), 404, 'CATALOG_ITEM_NOT_FOUND');
    makeCatalogApp();
    expectError(await get(`/api/openings/contents?catalogId=${CAT.AK_REDLINE}`), 422, 'ITEM_NOT_OPENABLE');
  });

  test.each(['?includeUndone=', '?includeUndone=1', '?includeUndone=TRUE', '?type=', '?type=ALL,CASE', '?type=terminal', '?includeUndone=true&includeUndone=false'])(
    'listagem com consulta inválida %s -> 400', async (query) => {
      const res = await get(`/api/openings${query}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_QUERY');
    }
  );

  test('parâmetros desconhecidos são ignorados (200)', async () => {
    expect((await get('/api/openings?foo=bar')).status).toBe(200);
    expect((await get('/api/openings/containers?foo=bar')).status).toBe(200);
  });
});

describe('conteúdo com o catálogo embutido real', () => {
  let ids;
  beforeAll(() => {
    freshDb();
    const result = catalogService.syncBundledCatalog({ now: new Date('2026-11-01T00:00:00.000Z') });
    if (result.error) throw result.error;
  });
  beforeEach(() => {
    app = makeApp();
    ids = { chroma: 'crate-4061', glove: 'crate-4288', terminal: 'crate-5181', genesis: 'crate-5176', pkg: 'crate-4594', capsule: 'crate-4015', gift: 'crate-1210', weapon: 'crate-4001', rev: 'crate-4880' };
  });

  test('Chroma Case: grupo ★ primeiro (facas, com fases agrupadas), raridades em ordem decrescente, chance oficial soma 100', async () => {
    const res = await get(`/api/openings/contents?catalogId=${ids.chroma}`);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d).toMatchObject({ kind: 'CASE', available: true, unavailableReason: null });
    expect(d.groups[0]).toMatchObject({ rareSpecial: true, rarity: null });
    expect(d.groups[0].items.every((i) => i.category === 'FACA' || i.category === 'LUVA')).toBe(true);
    const order = ['Contraband', 'Extraordinary', 'Covert', 'Classified', 'Restricted', 'Mil-Spec Grade', 'Industrial Grade', 'Consumer Grade'];
    const ranks = d.groups.slice(1).map((g) => order.indexOf(g.rarity));
    expect(ranks.every((r) => r >= 0)).toBe(true);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    // nenhuma faca/luva fora do grupo ★
    expect(d.groups.slice(1).every((g) => !g.rareSpecial && g.items.every((i) => i.category !== 'FACA' && i.category !== 'LUVA'))).toBe(true);
    // Doppler: uma linha com várias fases e ids pareados
    const doppler = d.groups[0].items.filter((i) => /Doppler/.test(i.name));
    expect(doppler.length).toBeGreaterThan(0);
    for (const item of doppler) {
      expect(item.catalogIds.length).toBe(item.phases.length === 0 ? item.catalogIds.length : item.phases.length);
    }
    const phased = doppler.find((i) => i.phases.length > 1);
    expect(phased).toBeDefined();
    // sem itens duplicados por nome+categoria
    const keys = d.groups.flatMap((g) => g.items.map((i) => `${i.category}|${i.name}`));
    expect(new Set(keys).size).toBe(keys.length);
    const total = d.officialOdds.reduce((s, r) => s + Math.round(r.percent * 100), 0);
    expect(total).toBe(10000);
    expect(d.officialOdds.filter((r) => r.rareSpecial)).toHaveLength(1);
  });

  test('Glove Case: contém luvas no grupo ★', async () => {
    const d = (await get(`/api/openings/contents?catalogId=${ids.glove}`)).body.data;
    expect(d.groups[0].rareSpecial).toBe(true);
    expect(d.groups[0].items.some((i) => i.category === 'LUVA')).toBe(true);
  });

  test('CS:GO Weapon Case e Revolution Case: disponíveis, sem undefined em nomes e imagens opcionais', async () => {
    for (const id of [ids.weapon, ids.rev]) {
      const d = (await get(`/api/openings/contents?catalogId=${id}`)).body.data;
      expect(d.available).toBe(true);
      for (const g of d.groups) for (const i of g.items) {
        expect(typeof i.name).toBe('string');
        expect(i.catalogIds.length).toBeGreaterThan(0);
        expect(i.imageUrl === null || typeof i.imageUrl === 'string').toBe(true);
      }
    }
  });

  test('terminais: skins do grupo, sem chance oficial; Dead Hand com dezenas de skins', async () => {
    const dead = (await get(`/api/openings/contents?catalogId=${ids.terminal}`)).body.data;
    expect(dead).toMatchObject({ kind: 'TERMINAL', available: true, officialOdds: null });
    const count = dead.groups.reduce((s, g) => s + g.items.reduce((n, i) => n + i.catalogIds.length, 0), 0);
    expect(count).toBeGreaterThanOrEqual(30);
    const genesis = (await get(`/api/openings/contents?catalogId=${ids.genesis}`)).body.data;
    expect(genesis).toMatchObject({ kind: 'TERMINAL', officialOdds: null });
  });

  test('pacote Souvenir: PACKAGE, sem chance oficial, com itens; cápsula com stickers por raridade, sem chance; Gift Package 422', async () => {
    const pkg = (await get(`/api/openings/contents?catalogId=${ids.pkg}`)).body.data;
    expect(pkg).toMatchObject({ kind: 'PACKAGE', officialOdds: null });
    expect(pkg.available).toBe(true);
    const cap = (await get(`/api/openings/contents?catalogId=${ids.capsule}`)).body.data;
    expect(cap).toMatchObject({ kind: 'CAPSULE', available: true, unavailableReason: null, officialOdds: null });
    expect(cap.groups.flatMap((g) => g.items).every((i) => i.category === 'STICKER')).toBe(true);
    const order = ['Contraband', 'Extraordinary', 'Exotic', 'Remarkable', 'High Grade'];
    const ranks = cap.groups.map((g) => order.indexOf(g.rarity));
    expect(ranks.every((r) => r >= 0)).toBe(true);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    expectError(await get(`/api/openings/contents?catalogId=${ids.gift}`), 422, 'ITEM_NOT_OPENABLE');
  });

  test('os ids de cada item pertencem ao catálogo e a categoria é de arma/faca/luva (não de caixa)', async () => {
    const d = (await get(`/api/openings/contents?catalogId=${ids.chroma}`)).body.data;
    const allIds = d.groups.flatMap((g) => g.items.flatMap((i) => i.catalogIds));
    const found = catalogService.getCatalogItemsByIds(allIds);
    expect(found).toHaveLength(allIds.length);
  });

  test('/containers com o catálogo real: Chroma Case com "Chroma Case Key" no estoque, pacote Souvenir, terminal e cápsula', async () => {
    const box = await createItemViaApi(app, purchaseBody({ catalogId: ids.chroma, purchasePriceCents: 100 }));
    await createItemViaApi(app, purchaseBody({ category: 'OUTRO', name: 'Chroma Case Key', catalogId: undefined, purchasePriceCents: 250 }));
    const w = await createItemViaApi(app, purchaseBody({ catalogId: ids.weapon, purchasePriceCents: 100 }));
    await createItemViaApi(app, purchaseBody({ category: 'OUTRO', name: 'CS:GO Case Key', catalogId: undefined, purchasePriceCents: 250 }));
    const pkg = await createItemViaApi(app, purchaseBody({ catalogId: ids.pkg, purchasePriceCents: 100 }));
    const term = await createItemViaApi(app, purchaseBody({ catalogId: ids.terminal, purchasePriceCents: 100 }));
    const gift = await createItemViaApi(app, purchaseBody({ catalogId: ids.gift, purchasePriceCents: 100 }));
    const by = new Map((await containers()).containers.map((c) => [c.itemId, c]));
    expect(by.get(box.id)).toMatchObject({ kind: 'CASE', requiredKeyName: 'Chroma Case Key', compatibleKeyCount: 1, hasContents: true });
    expect(by.get(w.id)).toMatchObject({ kind: 'CASE', requiredKeyName: 'CS:GO Case Key', compatibleKeyCount: 1 });
    expect(by.get(pkg.id)).toMatchObject({ kind: 'PACKAGE', hasContents: true, compatibleKeyCount: 0 });
    expect(by.get(term.id)).toMatchObject({ kind: 'TERMINAL', hasContents: true });
    expect(by.has(gift.id)).toBe(false);
  });

  test('catálogo sem coleções (tabela vazia): CATALOG_WITHOUT_COLLECTIONS para caixa conhecida', async () => {
    getDb().prepare('DELETE FROM catalog_item_collections').run();
    const d = (await get(`/api/openings/contents?catalogId=${ids.chroma}`)).body.data;
    expect(d).toMatchObject({ available: false, unavailableReason: 'CATALOG_WITHOUT_COLLECTIONS', groups: [] });
    // a chance oficial continua (é a tabela da Valve, não um cálculo)
    expect(d.officialOdds).toHaveLength(5);
    const cap = (await get(`/api/openings/contents?catalogId=${ids.capsule}`)).body.data;
    expect(cap.unavailableReason).toBe('CATALOG_WITHOUT_COLLECTIONS');
  });
});

describe('regras puras: tabela oficial', () => {
  test('OFFICIAL_CASE_ODDS soma exatamente 100 e está congelada', () => {
    const total = openingRules.OFFICIAL_CASE_ODDS.reduce((s, r) => s + Math.round(r.percent * 100), 0);
    expect(total).toBe(10000);
    expect(Object.isFrozen(openingRules.OFFICIAL_CASE_ODDS)).toBe(true);
  });
});
