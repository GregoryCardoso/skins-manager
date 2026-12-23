// Etapa 16.4 (D423 a D427): aba "Abertura de caixas" pela API (só leitura): recipientes em estoque, "o que pode sair" pelo catálogo, chance oficial
// (só caixas com chave), histórico e resumo. Banco em memória; sem rede; nenhuma regra de gravação muda (o registro e o desfazer são os da 10.4).
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const CatalogItem = require('../../src/models/CatalogItem');
const MarketPrice = require('../../src/models/MarketPrice');
const { ACTIVE_VALUATION_SOURCE } = require('../../src/services/valuation/valuationSources');
const { normalizeSearchText } = require('../../src/services/catalog/csgoApiAdapter');
const openingRules = require('../../src/services/operations/openingRules');
const { TU, CRATE_A, CRATE_B, addSkin, seedTradeUpCatalog } = require('../helpers/tradeUpCatalog');
const { CAT, NOW, makeCatalogApp, purchaseBody, createItemViaApi, expectError, storeId } = require('../helpers/apiFixtures');

let app;
const OPENED_AT = '2026-11-15T12:00:00.000Z';
const ID = Object.freeze({ CASE_A: 'crate-a', CASE_B: 'crate-b', EMPTY_CASE: 'crate-empty', TERMINAL: 'crate-5176', PKG: 'crate-pkg', GIFT: 'crate-1210' });

beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  seedTradeUpCatalog();
  const row = (id, category, name) => ({
    id, source: 'CRATES', category, name, nameKey: normalizeSearchText(name), searchText: normalizeSearchText(name), minFloat: null, maxFloat: null,
    hasStattrak: false, hasSouvenir: false,
  });
  CatalogItem.upsertMany([
    row(ID.CASE_A, 'CAIXA', 'A Case'), row(ID.CASE_B, 'CAIXA', 'B Case'), row(ID.EMPTY_CASE, 'CAIXA', 'Empty Case'), row(ID.PKG, 'CAIXA', 'Map Souvenir Package'),
    row(ID.TERMINAL, 'OUTRO', 'Sealed Genesis Terminal'), row(ID.GIFT, 'OUTRO', 'Gift Package'),
  ]);
  // Conteúdo da caixa A: Covert (já no catálogo do contrato), mais uma de cada raridade; terminal com 2 skins.
  addSkin('oc-cl', 'OC | Classified', { rarity: 'Classified', crates: [CRATE_A] });
  addSkin('oc-r', 'OC | Restricted', { rarity: 'Restricted', crates: [CRATE_A] });
  addSkin('oc-ms', 'OC | Mil-Spec', { rarity: 'Mil-Spec Grade', crates: [CRATE_A] });
  addSkin('oc-t1', 'OC | Terminal One', { rarity: 'Classified', crates: [[ID.TERMINAL, 'Sealed Genesis Terminal']] });
  addSkin('oc-t2', 'OC | Terminal Two', { rarity: 'Restricted', crates: [[ID.TERMINAL, 'Sealed Genesis Terminal']] });
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const profit = async () => (await get('/api/profit/summary')).body.data;
const itemOf = async (id) => (await get(`/api/items/${id}`)).body.data;
const numbers = (p) => ({ stock: p.stockUsdCents, real: p.realProfitUsdCents, platform: p.platformBalanceUsdCents, balances: p.balancesByStore.map((b) => [b.storeId, b.availableCents]) });

const box = (catalogId = ID.CASE_A, extra = {}) => createItemViaApi(app, purchaseBody({ catalogId, purchasePriceCents: 200, ...extra }));
const key = (name = 'A Case Key', extra = {}) => createItemViaApi(app, purchaseBody({ category: 'OUTRO', name, catalogId: undefined, purchasePriceCents: 300, ...extra }));
const generatedAk = (extra = {}) => ({ catalogId: CAT.AK_REDLINE, variant: 'NORMAL', floatValue: 0.2, ...extra });
const open = (id, body = {}) => post(`/api/items/${id}/open`, { openedAt: OPENED_AT, ...body });
const openCase = async () => {
  const container = await box();
  const k = await key();
  const res = await open(container.id, { keyItemId: k.id, generated: generatedAk() });
  return { container, key: k, res };
};
const openTerminalBought = async () => {
  await request(app).put('/api/settings/fx-rate').send({ usdBrlRate: 5.5 });
  const terminal = await createItemViaApi(app, purchaseBody({ catalogId: ID.TERMINAL, purchasePriceCents: 400 }));
  const res = await open(terminal.id, { decision: 'BUY', paidPriceCents: 1100, fxRateAtPurchase: 5.5, generated: generatedAk() });
  return { terminal, res };
};
const containers = async () => (await get('/api/openings/containers')).body.data;
const contents = (catalogId) => get(`/api/openings/contents?catalogId=${catalogId}`);
const list = async (query = '') => (await get(`/api/openings${query}`)).body.data;

describe('GET /api/openings/containers', () => {
  test('lista caixa, cápsula, pacote e terminal em estoque (inclusive em trade lock e no holding); fora: pacote presente, chave, vendido, consumido, sem catálogo', async () => {
    const withKey = await box(ID.CASE_A, { acquiredAt: '2026-11-01T12:00:00.000Z' });
    const noKey = await box(ID.CASE_B);
    const locked = await createItemViaApi(app, purchaseBody({ catalogId: ID.PKG, purchasePriceCents: 900, tradeUnlockAt: '2026-12-01T12:00:00.000Z' }));
    const capsule = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CAPSULE_KATO14, purchasePriceCents: 120 }));
    const terminal = await createItemViaApi(app, purchaseBody({ catalogId: ID.TERMINAL, purchasePriceCents: 400 }));
    await post(`/api/items/${terminal.id}/off-sale`);
    await createItemViaApi(app, purchaseBody({ catalogId: ID.GIFT, purchasePriceCents: 10 }));
    await createItemViaApi(app); // uma skin
    await key();
    await key('Other Case Key');
    const sold = await box();
    await post(`/api/items/${sold.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 500, soldAt: '2026-11-12T12:00:00.000Z' });
    const used = await box();
    const usedKey = await key();
    await open(used.id, { keyItemId: usedKey.id, generated: generatedAk() });

    const data = await containers();
    expect(data.steamStore).toMatchObject({ name: 'Steam', currency: 'BRL' });
    const byId = new Map(data.containers.map((c) => [c.itemId, c]));
    expect([...byId.keys()].sort((a, b) => a - b)).toEqual([withKey.id, noKey.id, locked.id, capsule.id, terminal.id].sort((a, b) => a - b));
    expect(byId.get(withKey.id)).toMatchObject({
      name: 'A Case', catalogId: ID.CASE_A, kind: 'CASE', requiredKeyName: 'A Case Key', compatibleKeyCount: 1, effectiveCostUsdCents: 200, costEstimated: false,
      tradeLocked: false, offSale: false, hasContents: true, acquiredAt: '2026-11-01T12:00:00.000Z',
    });
    expect(byId.get(noKey.id)).toMatchObject({ kind: 'CASE', requiredKeyName: 'B Case Key', compatibleKeyCount: 0, hasContents: true });
    expect(byId.get(locked.id)).toMatchObject({ kind: 'PACKAGE', requiredKeyName: null, compatibleKeyCount: 0, tradeLocked: true, tradeUnlockAt: '2026-12-01T12:00:00.000Z', hasContents: true });
    expect(byId.get(capsule.id)).toMatchObject({ kind: 'CAPSULE', hasContents: false, requiredKeyName: null });
    expect(byId.get(terminal.id)).toMatchObject({ kind: 'TERMINAL', offSale: true, hasContents: true });
    // ordem: pelo nome, depois pela aquisição (a caixa mais antiga primeiro)
    const names = data.containers.map((c) => c.name);
    expect(names).toEqual([...names].sort());
  });

  test('sem nenhum recipiente: lista vazia; recipiente com o catálogo sem conteúdo: hasContents falso', async () => {
    expect(await containers()).toMatchObject({ containers: [] });
    const empty = await box(ID.EMPTY_CASE);
    expect((await containers()).containers.find((c) => c.itemId === empty.id)).toMatchObject({ kind: 'CASE', hasContents: false });
  });

  test('uma chave compartilhada conta nas seis caixas dela: "CS:GO Case Key" e a CS:GO Weapon Case 2', async () => {
    CatalogItem.upsertMany([{ id: 'crate-4004', source: 'CRATES', category: 'CAIXA', name: 'CS:GO Weapon Case 2', nameKey: normalizeSearchText('CS:GO Weapon Case 2'), searchText: 'csgo weapon case 2', minFloat: null, maxFloat: null, hasStattrak: false, hasSouvenir: false }]);
    const csgo2 = await box('crate-4004');
    await key('CS:GO Case Key');
    expect((await containers()).containers.find((c) => c.itemId === csgo2.id)).toMatchObject({ requiredKeyName: 'CS:GO Case Key', compatibleKeyCount: 1 });
  });

  test('leitura pura: nenhuma mudança nos números do app', async () => {
    await box();
    const before = numbers(await profit());
    await containers();
    await contents(ID.CASE_A);
    await list();
    expect(numbers(await profit())).toEqual(before);
  });
});

describe('GET /api/openings/contents', () => {
  test('caixa com chave: facas e luvas no grupo raro (primeiro), depois as raridades da mais alta para a mais baixa, e a chance oficial (soma 100)', async () => {
    const res = await contents(ID.CASE_A);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data).toMatchObject({ catalogId: ID.CASE_A, name: 'A Case', kind: 'CASE', available: true, unavailableReason: null });
    expect(data.groups.map((g) => [g.rarity, g.rareSpecial])).toEqual([[null, true], ['Covert', false], ['Classified', false], ['Restricted', false], ['Mil-Spec Grade', false]]);
    const special = data.groups[0].items;
    expect(special.map((i) => i.name)).toEqual(['★ Bayonet | Fade', '★ Karambit | Fade', '★ Sport Gloves | Pandora']);
    expect(special.map((i) => i.category)).toEqual(['FACA', 'FACA', 'LUVA']);
    expect(data.groups[1].items.map((i) => i.name)).toEqual(['AAA | Covert']);
    expect(data.groups[1].items[0]).toMatchObject({ catalogIds: [TU.A_CV], phases: [], hasStattrak: true, hasSouvenir: false, minFloat: 0, maxFloat: 1 });
    expect(data.officialOdds).toEqual([
      { rarity: 'Mil-Spec Grade', rareSpecial: false, percent: 79.92 },
      { rarity: 'Restricted', rareSpecial: false, percent: 15.98 },
      { rarity: 'Classified', rareSpecial: false, percent: 3.2 },
      { rarity: 'Covert', rareSpecial: false, percent: 0.64 },
      { rarity: null, rareSpecial: true, percent: 0.26 },
    ]);
    expect(Math.round(data.officialOdds.reduce((t, o) => t + o.percent, 0) * 100) / 100).toBe(100);
    expect(data.officialOdds).toEqual(openingRules.OFFICIAL_CASE_ODDS);
  });

  test('as fases do Doppler viram uma linha só, com as fases e os dois ids', async () => {
    const data = (await contents(ID.CASE_B)).body.data;
    const doppler = data.groups[0].items.find((i) => i.name === '★ Karambit | Doppler');
    expect(doppler).toMatchObject({ catalogIds: [TU.DOP_P1, TU.DOP_P2], phases: ['Phase 1', 'Phase 2'] });
    expect(data.groups[0].items.filter((i) => i.name.includes('Doppler'))).toHaveLength(1);
  });

  test('terminal e pacote Souvenir: conteúdo do grupo e SEM chance oficial', async () => {
    const terminal = (await contents(ID.TERMINAL)).body.data;
    expect(terminal).toMatchObject({ kind: 'TERMINAL', available: true, officialOdds: null });
    expect(terminal.groups.map((g) => g.rarity)).toEqual(['Classified', 'Restricted']);
    const pkg = (await contents(ID.PKG)).body.data;
    expect(pkg).toMatchObject({ kind: 'PACKAGE', available: true, officialOdds: null });
    expect(pkg.groups[0].items.map((i) => i.name)).toEqual(['PKG | Covert']);
  });

  test('cápsula com o catálogo sem o conteúdo delas: pede para atualizar, sem chance; caixa sem membros: NO_CONTENTS; catálogo sem coleções: CATALOG_WITHOUT_COLLECTIONS', async () => {
    expect((await contents(CAT.CAPSULE_KATO14)).body.data).toMatchObject({ kind: 'CAPSULE', available: false, unavailableReason: 'CATALOG_WITHOUT_COLLECTIONS', groups: [], officialOdds: null });
    expect((await contents(ID.EMPTY_CASE)).body.data).toMatchObject({ kind: 'CASE', available: false, unavailableReason: 'NO_CONTENTS', groups: [] });
    getDb().prepare('DELETE FROM catalog_item_collections').run();
    const without = (await contents(ID.CASE_A)).body.data;
    expect(without).toMatchObject({ available: false, unavailableReason: 'CATALOG_WITHOUT_COLLECTIONS', groups: [] });
    expect(without.officialOdds).toHaveLength(5); // a tabela oficial não depende do catálogo
  });

  test('erros: id inválido ou ausente (400), inexistente (404), item do catálogo que não é recipiente (422)', async () => {
    expectError(await get('/api/openings/contents'), 400, 'INVALID_QUERY', { field: 'catalogId' });
    expectError(await get('/api/openings/contents?catalogId=a%20b'), 400, 'INVALID_QUERY', { field: 'catalogId' });
    expectError(await get(`/api/openings/contents?catalogId=${'x'.repeat(101)}`), 400, 'INVALID_QUERY');
    expectError(await contents('crate-nao-existe'), 404, 'CATALOG_ITEM_NOT_FOUND');
    expectError(await contents(CAT.AK_REDLINE), 422, 'ITEM_NOT_OPENABLE');
    expectError(await contents(ID.GIFT), 422, 'ITEM_NOT_OPENABLE');
  });
});

describe('GET /api/openings (histórico e resumo)', () => {
  test('sem aberturas: lista vazia e resumo zerado', async () => {
    const data = await list();
    expect(data.openings).toEqual([]);
    expect(data.summary).toMatchObject({ count: 0, spentUsdCents: 0, obtainedCount: 0, lostCount: 0, lossUsdCents: 0, estimated: false, obtainedInStockMarketValueUsdCents: null, marketValueMissingCount: 0 });
  });

  test('caixa com chave: custo consumido (caixa + chave), resultado, recipiente e chave; resumo', async () => {
    const { container, key: k, res } = await openCase();
    const generated = res.body.data.generatedItem;
    const data = await list();
    expect(data.openings).toHaveLength(1);
    expect(data.openings[0]).toMatchObject({
      operationId: res.body.data.operation.id, occurredAt: OPENED_AT, undoneAt: null, containerKind: 'CASE', decision: null, outcome: 'TRANSFERRED',
      container: { id: container.id, name: 'A Case', catalogId: ID.CASE_A }, key: { id: k.id, name: 'A Case Key' },
      result: { id: generated.id, name: 'AK-47 | Redline', status: 'EM_ESTOQUE', floatValue: 0.2, exterior: 'FT', variant: 'NORMAL' },
      consumedCostUsdCents: 500, paidPrice: null, totalSpentUsdCents: 500, lossUsdCents: null, costEstimated: false, canUndo: true, undoBlockedReason: null,
    });
    expect(data.summary).toMatchObject({
      count: 1, spentUsdCents: 500, obtainedCount: 1, lostCount: 0, lossUsdCents: 0, estimated: false, obtainedInStockMarketValueUsdCents: null, marketValueMissingCount: 1,
    });
  });

  test('terminal comprado: preço pago (BRL convertido, estimado) soma ao total gasto; resultado é a unidade COMPRA', async () => {
    const { terminal, res } = await openTerminalBought();
    const data = await list();
    expect(data.openings[0]).toMatchObject({
      containerKind: 'TERMINAL', decision: 'BUY', outcome: 'TRANSFERRED', key: null, container: { id: terminal.id, name: 'Sealed Genesis Terminal' },
      result: { id: res.body.data.generatedItem.id },
      consumedCostUsdCents: 400, paidPrice: { cents: 1100, currency: 'BRL', usdCents: 200, estimated: true }, totalSpentUsdCents: 600, lossUsdCents: null, costEstimated: true,
    });
    expect(data.summary).toMatchObject({ count: 1, spentUsdCents: 600, obtainedCount: 1, lostCount: 0, estimated: true });
  });

  test('preço pago em US$ não é marcado como estimado mesmo com o terminal pago em BRL (o total gasto é)', async () => {
    getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('CSFloat'));
    const terminal = await createItemViaApi(app, purchaseBody({ catalogId: ID.TERMINAL, purchaseStoreId: storeId('Steam'), purchasePriceCents: 1100, fxRateAtPurchase: 5.5 }));
    expect((await open(terminal.id, { decision: 'BUY', paidPriceCents: 300, generated: generatedAk() })).status).toBe(201);
    const [row] = (await list()).openings;
    expect(row.paidPrice).toEqual({ cents: 300, currency: 'USD', usdCents: 300, estimated: false });
    expect(row.costEstimated).toBe(true);
  });

  test('terminal recusado: perda; sem resultado; entra em "perdas" e no total gasto', async () => {
    const terminal = await createItemViaApi(app, purchaseBody({ catalogId: ID.TERMINAL, purchasePriceCents: 400 }));
    await open(terminal.id, { decision: 'DECLINE' });
    const data = await list();
    expect(data.openings[0]).toMatchObject({
      containerKind: 'TERMINAL', decision: 'DECLINE', outcome: 'LOST', result: null, paidPrice: null, consumedCostUsdCents: 400, totalSpentUsdCents: 400, lossUsdCents: 400,
    });
    expect(data.summary).toMatchObject({ count: 1, spentUsdCents: 400, obtainedCount: 0, lostCount: 1, lossUsdCents: 400 });
  });

  test('cápsula e pacote aparecem com o tipo certo; filtro por tipo; o resumo acompanha o filtro', async () => {
    await openCase();
    const capsule = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CAPSULE_KATO14, purchasePriceCents: 120 }));
    await open(capsule.id, { generated: { catalogId: CAT.STICKER_TITAN } });
    const pkg = await createItemViaApi(app, purchaseBody({ catalogId: ID.PKG, purchasePriceCents: 900 }));
    await open(pkg.id, { generated: generatedAk() });
    const terminal = await createItemViaApi(app, purchaseBody({ catalogId: ID.TERMINAL, purchasePriceCents: 400 }));
    await open(terminal.id, { decision: 'DECLINE' });

    const all = await list();
    expect(all.openings.map((o) => o.containerKind).sort()).toEqual(['CAPSULE', 'CASE', 'PACKAGE', 'TERMINAL']);
    expect(all.summary).toMatchObject({ count: 4, spentUsdCents: 500 + 120 + 900 + 400, obtainedCount: 3, lostCount: 1, lossUsdCents: 400 });
    for (const type of ['CASE', 'CAPSULE', 'PACKAGE', 'TERMINAL']) {
      const only = await list(`?type=${type}`);
      expect(only.openings.map((o) => o.containerKind)).toEqual([type]);
      expect(only.summary.count).toBe(1);
    }
    expect((await list('?type=ALL')).openings).toHaveLength(4);
    expect((await list('?type=CAPSULE')).summary.spentUsdCents).toBe(120);
  });

  test('mais recentes primeiro (pela data da abertura, não pelo registro)', async () => {
    const first = await box();
    const second = await box();
    const k1 = await key();
    const k2 = await key();
    await open(first.id, { keyItemId: k1.id, generated: generatedAk(), openedAt: '2026-11-16T12:00:00.000Z' });
    await open(second.id, { keyItemId: k2.id, generated: generatedAk(), openedAt: '2026-11-14T12:00:00.000Z' });
    expect((await list()).openings.map((o) => o.occurredAt)).toEqual(['2026-11-16T12:00:00.000Z', '2026-11-14T12:00:00.000Z']);
  });

  test('desfeita: sai do resumo, fica na lista com o retrato do item obtido; includeUndone=false a esconde', async () => {
    const { res } = await openCase();
    await openTerminalBought();
    const opId = res.body.data.operation.id;
    expect((await post(`/api/operations/${opId}/undo`)).status).toBe(200);
    const withUndone = await list();
    expect(withUndone.openings).toHaveLength(2);
    const undone = withUndone.openings.find((o) => o.operationId === opId);
    expect(undone).toMatchObject({ undoneAt: expect.any(String), result: { id: null, name: 'AK-47 | Redline' }, consumedCostUsdCents: null, totalSpentUsdCents: null, canUndo: false, undoBlockedReason: 'ALREADY_UNDONE' });
    expect(undone.container.name).toBe('A Case');
    expect(undone.key.name).toBe('A Case Key');
    expect(withUndone.summary).toMatchObject({ count: 1, spentUsdCents: 600 });
    const without = await list('?includeUndone=false');
    expect(without.openings.map((o) => o.operationId)).not.toContain(opId);
    expect(without.openings).toHaveLength(1);
  });

  test('terminal comprado e depois desfeito: o preço pago fica no retrato (sem conversão)', async () => {
    const { res } = await openTerminalBought();
    await post(`/api/operations/${res.body.data.operation.id}/undo`);
    const [undone] = (await list()).openings;
    expect(undone.paidPrice).toEqual({ cents: 1100, currency: 'BRL', usdCents: null, estimated: false });
  });

  test('canUndo falso (e o motivo) quando o item obtido já foi vendido', async () => {
    const { res } = await openCase();
    await post(`/api/items/${res.body.data.generatedItem.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 1000, soldAt: '2026-11-16T12:00:00.000Z' });
    const [opening] = (await list()).openings;
    expect(opening).toMatchObject({ canUndo: false, undoBlockedReason: 'TARGET_SOLD', result: { status: 'VENDIDO' } });
  });

  test('valor de mercado do resumo: só o cache já salvo, só dos obtidos em estoque; sem valor = contagem dos sem preço', async () => {
    const { res } = await openCase();
    const second = await createItemViaApi(app, purchaseBody({ catalogId: CAT.CAPSULE_KATO14, purchasePriceCents: 100 }));
    await open(second.id, { generated: { catalogId: CAT.STICKER_TITAN } });
    expect((await list()).summary).toMatchObject({ obtainedInStockMarketValueUsdCents: null, marketValueMissingCount: 2 });
    MarketPrice.upsertResult({
      source: ACTIVE_VALUATION_SOURCE, priceKey: 'AK-47 | Redline (Field-Tested)|', marketHashName: 'AK-47 | Redline (Field-Tested)', paintIndex: null, status: 'OK',
      basePriceCents: 4500, referenceQuantity: 3, sourceUpdatedAt: null,
    }, new Date(NOW.getTime() - 3600000));
    const summary = (await list()).summary;
    expect(summary).toMatchObject({ obtainedInStockMarketValueUsdCents: 4500, marketValueMissingCount: 1 });
    // o item vendido sai da conta
    await post(`/api/items/${res.body.data.generatedItem.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 1000, soldAt: '2026-11-16T12:00:00.000Z' });
    expect((await list()).summary).toMatchObject({ obtainedInStockMarketValueUsdCents: null, marketValueMissingCount: 1 });
  });

  test('números do app iguais antes e depois de ler o histórico; a abertura em si não mudou (lucro real e saldos)', async () => {
    await openCase();
    const before = numbers(await profit());
    await list();
    await containers();
    expect(numbers(await profit())).toEqual(before);
    const inv = await itemOf((await list()).openings[0].result.id);
    expect(inv.cost.effectiveUsdCents).toBe(500);
  });

  test('o "≈" do resumo vem da moeda de conversão das configurações (o frontend não converte); em US$ não há "≈"', async () => {
    await request(app).put('/api/settings/fx-rate').send({ usdBrlRate: 5 });
    await openCase();
    const brl = (await list()).summary;
    expect(brl.approxCurrency).toBe('BRL');
    expect(brl.approx).toEqual({ spent: 2500, loss: 0, marketValue: null });
    getDb().prepare("UPDATE settings SET display_currency = 'USD'").run();
    const usd = (await list()).summary;
    expect(usd.approxCurrency).toBe('USD');
    expect(usd.approx).toEqual({ spent: null, loss: null, marketValue: null });
  });

  test('valores inválidos na consulta: 400 INVALID_QUERY com o campo', async () => {
    expectError(await get('/api/openings?includeUndone=talvez'), 400, 'INVALID_QUERY', { field: 'includeUndone' });
    expectError(await get('/api/openings?type=SKIN'), 400, 'INVALID_QUERY', { field: 'type' });
    expectError(await get('/api/openings?type=case'), 400, 'INVALID_QUERY', { field: 'type' });
    expectError(await get('/api/openings?type=CASE&type=TERMINAL'), 400, 'INVALID_QUERY', { field: 'type' });
  });
});

describe('regras puras (openingRules)', () => {
  test('groupContents: especial primeiro, raridade desconhecida no fim, itens por nome, flags somadas por fase', () => {
    const m = (extra) => ({ kind: 'CRATE', groupId: 'g', groupName: 'G', catalogId: 'x', category: 'SKIN', name: 'N', phase: null, rarity: 'Restricted', minFloat: 0, maxFloat: 1, hasStattrak: false, hasSouvenir: false, ...extra });
    const groups = openingRules.groupContents([
      m({ catalogId: 'b', name: 'B', rarity: 'Weird Grade' }), m({ catalogId: 'a', name: 'A', rarity: 'Classified' }),
      m({ catalogId: 'k1', category: 'FACA', name: '★ K', rarity: 'Covert', phase: 'Phase 2', hasStattrak: true }),
      m({ catalogId: 'k0', category: 'FACA', name: '★ K', rarity: 'Covert', phase: 'Phase 1' }),
      m({ catalogId: 'z', name: 'Z' }), m({ catalogId: 'y', name: 'Y' }),
    ]);
    expect(groups.map((g) => [g.rarity, g.rareSpecial, g.items.map((i) => i.name)])).toEqual([
      [null, true, ['★ K']], ['Classified', false, ['A']], ['Restricted', false, ['Y', 'Z']], ['Weird Grade', false, ['B']],
    ]);
    expect(groups[0].items[0]).toMatchObject({ catalogIds: ['k0', 'k1'], phases: ['Phase 1', 'Phase 2'], hasStattrak: true });
  });

  test('containerKindLabel e a tabela oficial', () => {
    expect(openingRules.containerKindLabel({ category: 'CAIXA' }, 'CASE')).toBe('CASE');
    expect(openingRules.containerKindLabel({ category: 'CAPSULA' }, 'NO_KEY')).toBe('CAPSULE');
    expect(openingRules.containerKindLabel({ category: 'CAIXA' }, 'NO_KEY')).toBe('PACKAGE');
    expect(openingRules.containerKindLabel({ category: 'OUTRO' }, 'TERMINAL')).toBe('TERMINAL');
    expect(Object.isFrozen(openingRules.OFFICIAL_CASE_ODDS)).toBe(true);
  });
});
