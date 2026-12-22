// 15.2 (QA): contrato entre as respostas REAIS da API de "converter em lembrança" e os tipos do frontend (frontend/src/types/api.ts).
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

async function setupWeapon() {
  const ak = await createItemViaApi(app, purchaseBody({
    exterior: 'FT', floatValue: 0.2, purchasePriceCents: 1000,
    components: [{ kind: 'STICKER', catalogId: CAT.STICKER_TITAN, slot: 0 }, { kind: 'CHARM', catalogId: CAT.CHARM_LIL_AVA, pattern: 7 }],
  }));
  return ak;
}

describe('contrato: tipos do frontend x respostas da API (souvenir)', () => {
  test('GET /souvenir-options bate com SouvenirOptions (e os aninhados)', async () => {
    const ak = await setupWeapon();
    const res = await get(`/api/items/${ak.id}/souvenir-options`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    const props = interfaceProps('SouvenirOptions');
    expectMatches(data, props, 'SouvenirOptions');
    expectMatches(data.weapon, inlineProps(prop(props, 'weapon').type), 'weapon');
    expectMatches(data.steamStore, inlineProps(prop(props, 'steamStore').type), 'steamStore');
    expect(data.removedStickers.length).toBe(1);
    expectMatches(data.removedStickers[0], inlineProps(prop(props, 'removedStickers').type), 'removedStickers[]');
    expectMatches(data.keptHanging, inlineProps(prop(props, 'keptHanging').type), 'keptHanging');
    expect(data.eligible).toBe(true);
    expect(data.reason).toBeNull();
  });

  test('inelegível: o `reason` é um dos valores de SouvenirIneligibleReason', async () => {
    const declared = TYPES.match(/export type SouvenirIneligibleReason = ([^;]+);/)[1].match(/'(\w+)'/g).map((s) => s.replace(/'/g, ''));
    const seen = [];
    const knife = await createItemViaApi(app, purchaseBody({ catalogId: CAT.KARAMBIT_FADE }));
    const r1 = (await get(`/api/items/${knife.id}/souvenir-options`)).body.data;
    expect(r1.eligible).toBe(false);
    seen.push(r1.reason);
    const st = await createItemViaApi(app, purchaseBody({ variant: 'STATTRAK' }));
    seen.push((await get(`/api/items/${st.id}/souvenir-options`)).body.data.reason);
    const converted = await createItemViaApi(app, purchaseBody());
    await post(`/api/items/${converted.id}/convert-souvenir`, { paidPriceCents: 100, fxRateAtPurchase: 5 });
    seen.push((await get(`/api/items/${converted.id}/souvenir-options`)).body.data.reason);
    for (const reason of seen) expect(declared).toContain(reason);
    expect(seen).toEqual(['CATEGORY', 'STATTRAK', 'ALREADY_SOUVENIR']);
  });

  test('POST /convert-souvenir bate com ConvertSouvenirResult, OperationSummary e ItemView', async () => {
    const ak = await setupWeapon();
    const res = await post(`/api/items/${ak.id}/convert-souvenir`, {
      paidPriceCents: 1100, fxRateAtPurchase: 5.5, stickers: [{ catalogId: CAT.STICKER_CROWN }], note: 'major',
    });
    expect(res.status).toBe(201);
    const data = res.body.data;
    expectMatches(data, interfaceProps('ConvertSouvenirResult'), 'ConvertSouvenirResult');
    expectMatches(data.operation, interfaceProps('OperationSummary'), 'OperationSummary');
    expectMatches(data.item, interfaceProps('ItemView'), 'ItemView', { strict: false });
    expect(data.item.convertedToSouvenir).toEqual({ operationId: data.operation.id, occurredAt: data.operation.occurredAt });
    expect(data.item.souvenirConversion).toBeNull();

    // Os tokens (CONSUMIDO) também seguem o ItemView, com consumedIn.kind válido.
    const tokens = (await get(`/api/items/${data.tokenItemId}`)).body.data;
    expectMatches(tokens, interfaceProps('ItemView'), 'ItemView(tokens)', { strict: false });
    const kinds = TYPES.match(/export type OperationKind = ([^;]+);/)[1].match(/'(\w+)'/g).map((s) => s.replace(/'/g, ''));
    expect(kinds).toContain(tokens.consumedIn.kind);
  });

  test('ItemView da arma em estoque (antes) traz souvenirConversion (a variante nula não existe numa SKIN: o banco tem CHECK)', async () => {
    const ak = await setupWeapon();
    const view = (await get(`/api/items/${ak.id}`)).body.data;
    expectMatches(view, interfaceProps('ItemView'), 'ItemView(estoque)', { strict: false });
    expect(view.souvenirConversion).toEqual({ allowed: true });
    expect(view.convertedToSouvenir).toBeNull();
    expect(() => getDb().prepare('UPDATE items SET variant = NULL WHERE id = ?').run(ak.id)).toThrow(/CHECK/);
  });

  test('histórico: detail.souvenir bate com o tipo, antes e depois do desfazer', async () => {
    const ak = await setupWeapon();
    const { operation } = (await post(`/api/items/${ak.id}/convert-souvenir`, { paidPriceCents: 1100, fxRateAtPurchase: 5.5, stickers: [{ catalogId: CAT.STICKER_CROWN }] })).body.data;
    const detailProps = inlineProps(prop(interfaceProps('ItemOperation'), 'detail').type);
    const souvenirProps = inlineProps(prop(detailProps, 'souvenir').type);
    const find = async () => (await get(`/api/items/${ak.id}/operations`)).body.data.find((o) => o.id === operation.id);

    const before = await find();
    expectMatches(before, interfaceProps('ItemOperation').filter((p) => !p.optional || ['lossUsdCents', 'detail'].includes(p.name)), 'ItemOperation', { strict: false });
    expectMatches(before.detail.souvenir, souvenirProps, 'detail.souvenir');
    expect(before.detail.souvenir.paymentUndone).toBe(false);
    expect(before.detail.souvenir.payment).toMatchObject({ priceCents: 1100, currency: 'BRL', storeId: storeId('Steam') });
    expect(before.undoable).toBe(true);
    expect(before.detail.souvenir.removedStickers.length).toBe(1);
    expect(before.detail.souvenir.addedStickers.length).toBe(1);

    expect((await post(`/api/operations/${operation.id}/undo`)).status).toBe(200);
    const after = await find();
    expectMatches(after.detail.souvenir, souvenirProps, 'detail.souvenir(desfeita)');
    expect(after.undoneAt).not.toBeNull();
    expect(after.undoable).toBe(false);
    expect(after.detail.souvenir.paymentUndone).toBe(true);
    expect(after.detail.souvenir.payment).toMatchObject({ priceCents: 1100, currency: 'BRL' });
    // O id da unidade de tokens (já excluída) continua no retrato; a tela não o usa.
    expect(typeof after.detail.souvenir.tokenItemId).toBe('number');
    expect((await get(`/api/items/${after.detail.souvenir.tokenItemId}`)).status).toBe(404);
    // Depois do desfazer a arma volta Normal, destravada e elegível de novo.
    const view = (await get(`/api/items/${ak.id}`)).body.data;
    expect(view).toMatchObject({ variant: 'NORMAL', convertedToSouvenir: null, souvenirConversion: { allowed: true } });
  });

  test('erros do POST: status, código e `field` reais (o modal mapeia por este campo)', async () => {
    const ak = await setupWeapon();
    const got = async (body) => { const r = await post(`/api/items/${ak.id}/convert-souvenir`, body); return [r.status, r.body.error.code, r.body.error.field ?? null]; };
    const ok = { paidPriceCents: 100, fxRateAtPurchase: 5 };
    // O erro de preço sai com o nome de campo do corpo (`paidPriceCents`), remapeado pelo prepareSteamPayment.
    expect(await got({ fxRateAtPurchase: 5 })).toEqual([400, 'PURCHASE_PRICE_REQUIRED', 'paidPriceCents']);
    expect(await got({ ...ok, paidPriceCents: 99999999999 })).toEqual([400, 'INVALID_AMOUNT', 'paidPriceCents']);
    expect(await got({ paidPriceCents: 100 })).toEqual([400, 'FX_RATE_REQUIRED', 'fxRateAtPurchase']);
    expect(await got({ ...ok, convertedAt: '2999-01-01T00:00:00.000Z' })).toEqual([422, 'OPERATION_DATE_INVALID', 'convertedAt']);
    expect(await got({ ...ok, convertedAt: '2026-11-15T12:00:00.000Z', tradeUnlockAt: '2026-11-14T12:00:00.000Z' })).toEqual([422, 'OPERATION_DATE_INVALID', 'tradeUnlockAt']);
    expect(await got({ ...ok, note: 'x'.repeat(501) })).toEqual([422, 'FIELD_TOO_LONG', 'note']);
    // Os erros dos stickers saem com o campo `stickers` (o nome do corpo), remapeado de `components`.
    const six = Array.from({ length: 6 }, () => ({ catalogId: CAT.STICKER_TITAN }));
    expect(await got({ ...ok, stickers: six })).toEqual([400, 'COMPONENT_LIMIT_EXCEEDED', 'stickers']);
    expect(await got({ ...ok, stickers: [{ catalogId: CAT.CHARM_LIL_AVA }] })).toEqual([400, 'COMPONENT_CATALOG_MISMATCH', 'stickers']);
  });

  test('sem loja Steam: 409 STEAM_STORE_REQUIRED, sem campo', async () => {
    const ak = await setupWeapon();
    getDb().prepare('UPDATE settings SET steam_store_id = NULL').run();
    const r = await post(`/api/items/${ak.id}/convert-souvenir`, { paidPriceCents: 100, fxRateAtPurchase: 5 });
    expect([r.status, r.body.error.code, r.body.error.field ?? null]).toEqual([409, 'STEAM_STORE_REQUIRED', null]);
    expect((await get(`/api/items/${ak.id}/souvenir-options`)).body.data.steamStore).toBeNull();
  });
});
