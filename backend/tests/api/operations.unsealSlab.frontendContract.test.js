// 16.5: contrato entre as respostas REAIS da API de "retirar do slab" e os tipos do frontend (frontend/src/types/api.ts). Sobe o app com
// Supertest em banco em memória (nunca o banco real) e compara as chaves de cada resposta com as interfaces TypeScript. Sem rede.
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const { freshDb } = require('../helpers/fixtures');
const { closeDb } = require('../../src/config/database');
const { makeCatalogApp, purchaseBody, createItemViaApi } = require('../helpers/apiFixtures');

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
});
afterAll(() => closeDb());

const get = (url) => request(app).get(url);
const post = (url, body = {}) => request(app).post(url).send(body);
const makeSlab = (name = 'Sticker Slab | Titan | Katowice 2014') => createItemViaApi(app, purchaseBody({ catalogId: undefined, category: 'OUTRO', name }));
const typedValues = (name) => TYPES.match(new RegExp(`export type ${name} = ([^;]+);`))[1].match(/'(\w+)'/g).map((s) => s.replace(/'/g, ''));

describe('contrato: tipos do frontend x respostas da API (retirar do slab)', () => {
  test('GET /slab-unseal-options bate com SlabUnsealOptions (e os aninhados)', async () => {
    const slab = await makeSlab();
    const data = (await get(`/api/items/${slab.id}/slab-unseal-options`)).body.data;
    const props = interfaceProps('SlabUnsealOptions');
    expectMatches(data, props, 'SlabUnsealOptions');
    expectMatches(data.slab, inlineProps(prop(props, 'slab').type), 'slab');
    expectMatches(data.sticker, inlineProps(prop(props, 'sticker').type), 'sticker');
  });

  test('os motivos devolvidos estão em SlabUnsealIneligibleReason', async () => {
    const declared = typedValues('SlabUnsealIneligibleReason');
    const seen = [];
    const reasonOf = async (id) => (await get(`/api/items/${id}/slab-unseal-options`)).body.data.reason;
    seen.push(await reasonOf((await makeSlab('Coisa')).id));
    seen.push(await reasonOf((await makeSlab('Sticker Slab | Não existe')).id));
    const done = await makeSlab();
    await post(`/api/items/${done.id}/unseal-slab`);
    seen.push(await reasonOf(done.id));
    const sold = await makeSlab();
    await post(`/api/items/${sold.id}/sell`, { saleStoreId: 1, salePriceCents: 300, soldAt: '2026-11-18T12:00:00.000Z' });
    seen.push(await reasonOf(sold.id));
    expect(seen).toEqual(['NOT_A_SLAB', 'STICKER_NOT_FOUND', 'CONSUMED', 'NOT_IN_STOCK']);
    for (const reason of seen) expect(declared).toContain(reason);
  });

  test('POST /unseal-slab bate com UnsealSlabResult, OperationSummary e ItemView', async () => {
    const slab = await makeSlab();
    const res = await post(`/api/items/${slab.id}/unseal-slab`);
    expect(res.status).toBe(201);
    const data = res.body.data;
    expectMatches(data, interfaceProps('UnsealSlabResult'), 'UnsealSlabResult');
    expectMatches(data.operation, interfaceProps('OperationSummary'), 'OperationSummary');
    expectMatches(data.stickerItem, interfaceProps('ItemView'), 'ItemView(sticker)', { strict: false });
    const kinds = typedValues('OperationKind');
    expect(kinds).toContain(data.stickerItem.generatedFrom.kind);
    const consumed = (await get(`/api/items/${slab.id}`)).body.data;
    expect(kinds).toContain(consumed.consumedIn.kind);
  });
});
