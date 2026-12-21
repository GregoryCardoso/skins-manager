// 15.3 (QA): contrato entre as respostas REAIS da API de "selar no Sticker Slab" e os tipos do frontend (frontend/src/types/api.ts).
// Sobe o app com Supertest em banco em memória (nunca o banco real) e compara as chaves de cada resposta com as interfaces TypeScript,
// lidas do arquivo do frontend. Sem rede.
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb, getDb } = require('../../src/config/database');
const { CAT, makeCatalogApp, purchaseBody, createItemViaApi, storeId } = require('../helpers/apiFixtures');

const TYPES = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'frontend', 'src', 'types', 'api.ts'), 'utf8');

// ---- leitor mínimo de interfaces TypeScript ----
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function matchingBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error('chave sem par');
}

// Segmentos "nome?: tipo" do nível 0 de um corpo `{ ... }` (separados por `;`, `,` ou quebra de linha fora de aninhamentos).
function propertiesOf(body) {
  const props = [];
  let depth = 0;
  let current = '';
  const flush = () => {
    const m = current.trim().match(/^(\w+)(\??):\s*([\s\S]*)$/);
    if (m) props.push({ name: m[1], optional: m[2] === '?', type: m[3] });
    current = '';
  };
  for (const ch of body) {
    if ('{[(<'.includes(ch)) depth += 1;
    if ('}])>'.includes(ch)) depth -= 1;
    if (depth === 0 && (ch === ';' || ch === ',' || ch === '\n')) flush();
    else current += ch;
  }
  flush();
  return props;
}

function interfaceProps(name) {
  const clean = stripComments(TYPES);
  const start = clean.search(new RegExp(`export interface ${name}\\b`));
  if (start < 0) throw new Error(`interface ${name} não encontrada`);
  const open = clean.indexOf('{', start);
  const header = clean.slice(start, open);
  const own = propertiesOf(clean.slice(open + 1, matchingBrace(clean, open)));
  const parent = header.match(/extends\s+(\w+)/);
  return parent ? [...interfaceProps(parent[1]), ...own] : own;
}

// Propriedades de um tipo inline `{ ... }` (ou `{ ... }[]`, `{ ... } | null`).
function inlineProps(typeText) {
  const open = typeText.indexOf('{');
  return propertiesOf(typeText.slice(open + 1, matchingBrace(typeText, open)));
}

const names = (props) => props.map((p) => p.name).sort();
const requiredNames = (props) => props.filter((p) => !p.optional).map((p) => p.name).sort();
const prop = (props, name) => props.find((p) => p.name === name);

// Toda chave obrigatória do tipo existe na resposta. Com `strict`, toda chave da resposta também existe no tipo (usado nos tipos novos da
// Etapa 15; ItemView e ItemOperation já tinham chaves não tipadas antes dela, como createdAt e endedBy, e não entram no estrito).
function expectMatches(actual, props, label, { strict = true } = {}) {
  const keys = Object.keys(actual).sort();
  expect({ label, missingInResponse: requiredNames(props).filter((k) => !keys.includes(k)) }).toEqual({ label, missingInResponse: [] });
  if (strict) expect({ label, notTyped: keys.filter((k) => !names(props).includes(k)) }).toEqual({ label, notTyped: [] });
}

let app;
beforeEach(() => {
  freshDb();
  app = makeCatalogApp();
  getDb().prepare('UPDATE settings SET steam_store_id = ?').run(storeId('Steam'));
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);

async function setupSticker() {
  return createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_TITAN, purchasePriceCents: 200 }));
}
const seal = (id, body = {}) => post(`/api/items/${id}/seal-slab`, { sealedAt: '2026-11-15T12:00:00.000Z', paidPriceCents: 1100, fxRateAtPurchase: 5.5, ...body });
const typedValues = (name) => TYPES.match(new RegExp(`export type ${name} = ([^;]+);`))[1].match(/'(\w+)'/g).map((s) => s.replace(/'/g, ''));

describe('contrato: tipos do frontend x respostas da API (selar no Sticker Slab)', () => {
  test('GET /slab-seal-options bate com SlabSealOptions (e os aninhados)', async () => {
    const sticker = await setupSticker();
    const res = await get(`/api/items/${sticker.id}/slab-seal-options`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    const props = interfaceProps('SlabSealOptions');
    expectMatches(data, props, 'SlabSealOptions');
    expectMatches(data.sticker, inlineProps(prop(props, 'sticker').type), 'sticker');
    expectMatches(data.steamStore, inlineProps(prop(props, 'steamStore').type), 'steamStore');
    expectMatches(data.slab, inlineProps(prop(props, 'slab').type), 'slab');
    expect(data).toMatchObject({ eligible: true, reason: null });
  });

  test('inelegível: o `reason` é um dos valores de SlabSealIneligibleReason', async () => {
    const declared = typedValues('SlabSealIneligibleReason');
    const seen = [];
    const ak = await createItemViaApi(app, purchaseBody());
    seen.push((await get(`/api/items/${ak.id}/slab-seal-options`)).body.data.reason);
    const legacy = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_CROWN }));
    getDb().prepare('UPDATE items SET catalog_id = NULL WHERE id = ?').run(legacy.id);
    seen.push((await get(`/api/items/${legacy.id}/slab-seal-options`)).body.data.reason);
    const done = await setupSticker();
    await seal(done.id);
    seen.push((await get(`/api/items/${done.id}/slab-seal-options`)).body.data.reason);
    const sold = await createItemViaApi(app, purchaseBody({ catalogId: CAT.STICKER_CROWN, purchasePriceCents: 50 }));
    await post(`/api/items/${sold.id}/sell`, { saleStoreId: storeId('CSFloat'), salePriceCents: 300, soldAt: '2026-11-18T12:00:00.000Z' });
    seen.push((await get(`/api/items/${sold.id}/slab-seal-options`)).body.data.reason);
    for (const reason of seen) expect(declared).toContain(reason);
    expect(seen).toEqual(['CATEGORY', 'CATALOG_REQUIRED', 'CONSUMED', 'NOT_IN_STOCK']);
  });

  test('POST /seal-slab bate com SealSlabResult, OperationSummary e ItemView; `slabSeal` e `generatedFrom` do slab', async () => {
    const sticker = await setupSticker();
    const before = (await get(`/api/items/${sticker.id}`)).body.data;
    expectMatches(before, interfaceProps('ItemView'), 'ItemView(sticker)', { strict: false });
    expect(before.slabSeal).toEqual({ allowed: true });
    const res = await seal(sticker.id, { note: 'meu slab' });
    expect(res.status).toBe(201);
    const data = res.body.data;
    expectMatches(data, interfaceProps('SealSlabResult'), 'SealSlabResult');
    expectMatches(data.operation, interfaceProps('OperationSummary'), 'OperationSummary');
    expectMatches(data.slabItem, interfaceProps('ItemView'), 'ItemView(slab)', { strict: false });
    expect(data.slabItem.slabSeal).toBeNull();
    expect(data.slabItem.generatedFrom).toMatchObject({ kind: 'SEAL_SLAB', containerName: 'Sticker | Titan | Katowice 2014', keyName: null });
    const kinds = typedValues('OperationKind');
    expect(kinds).toContain(data.slabItem.generatedFrom.kind);
    expect(kinds).toContain('UNSEAL_SLAB');
    // Sticker e slab vazio consumidos seguem o ItemView, com consumedIn.kind válido.
    for (const id of [sticker.id, data.emptySlabItemId]) {
      const consumed = (await get(`/api/items/${id}`)).body.data;
      expectMatches(consumed, interfaceProps('ItemView'), 'ItemView(consumido)', { strict: false });
      expect(kinds).toContain(consumed.consumedIn.kind);
    }
  });

  test('histórico: detail.seal bate com o tipo, antes e depois do desfazer', async () => {
    const sticker = await setupSticker();
    const { operation, slabItem } = (await seal(sticker.id)).body.data;
    const detailProps = inlineProps(prop(interfaceProps('ItemOperation'), 'detail').type);
    const sealProps = inlineProps(prop(detailProps, 'seal').type);
    const find = async () => (await get(`/api/items/${sticker.id}/operations`)).body.data.find((o) => o.id === operation.id);

    const before = await find();
    expectMatches(before.detail.seal, sealProps, 'detail.seal');
    expect(before.detail.seal).toMatchObject({ stickerItemId: sticker.id, slabItemId: slabItem.id, paymentUndone: false, payment: { priceCents: 1100, currency: 'BRL' } });
    expect(before.undoable).toBe(true);

    expect((await post(`/api/operations/${operation.id}/undo`)).status).toBe(200);
    const after = await find();
    expectMatches(after.detail.seal, sealProps, 'detail.seal(desfeita)');
    expect(after.undoneAt).not.toBeNull();
    expect(after.undoable).toBe(false);
    expect(after.detail.seal).toMatchObject({ paymentUndone: true, payment: { priceCents: 1100, currency: 'BRL' } });
    expect((await get(`/api/items/${sticker.id}`)).body.data).toMatchObject({ status: 'EM_ESTOQUE', slabSeal: { allowed: true } });
  });

  test('erros do POST: status, código e `field` reais (o modal mapeia por este campo)', async () => {
    const sticker = await setupSticker();
    const got = async (body) => { const r = await post(`/api/items/${sticker.id}/seal-slab`, body); return [r.status, r.body.error.code, r.body.error.field ?? null]; };
    const ok = { paidPriceCents: 100, fxRateAtPurchase: 5 };
    // O preço usa o nome de campo da COMPRA (`purchasePriceCents`), não o do corpo (`paidPriceCents`): o modal mapeia para o valor pago.
    expect(await got({ fxRateAtPurchase: 5 })).toEqual([400, 'PURCHASE_PRICE_REQUIRED', 'purchasePriceCents']);
    expect(await got({ ...ok, paidPriceCents: 99999999999 })).toEqual([400, 'INVALID_AMOUNT', 'purchasePriceCents']);
    expect(await got({ paidPriceCents: 100 })).toEqual([400, 'FX_RATE_REQUIRED', 'fxRateAtPurchase']);
    expect(await got({ ...ok, sealedAt: '2999-01-01T00:00:00.000Z' })).toEqual([422, 'OPERATION_DATE_INVALID', 'sealedAt']);
    expect(await got({ ...ok, sealedAt: '2026-11-15T12:00:00.000Z', tradeUnlockAt: '2026-11-14T12:00:00.000Z' })).toEqual([422, 'OPERATION_DATE_INVALID', 'tradeUnlockAt']);
    expect(await got({ ...ok, note: 'x'.repeat(501) })).toEqual([422, 'FIELD_TOO_LONG', 'note']);
  });

  test('sem loja Steam: 409 STEAM_STORE_REQUIRED, sem campo', async () => {
    const sticker = await setupSticker();
    getDb().prepare('UPDATE settings SET steam_store_id = NULL').run();
    const r = await seal(sticker.id);
    expect([r.status, r.body.error.code, r.body.error.field ?? null]).toEqual([409, 'STEAM_STORE_REQUIRED', null]);
    expect((await get(`/api/items/${sticker.id}/slab-seal-options`)).body.data.steamStore).toBeNull();
  });
});
