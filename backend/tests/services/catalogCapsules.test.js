'use strict';

// D434: conteúdo das cápsulas (stickers e patches) no catálogo e em "o que pode sair". Só banco em memória e arquivos temporários; sem rede.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { closeDb } = require('../../src/config/database');
const CatalogItemCollection = require('../../src/models/CatalogItemCollection');
const adapter = require('../../src/services/catalog/csgoApiAdapter');
const svc = require('../../src/services/catalogService');
const { getContents } = require('../../src/services/operations/openingService');
const { freshDb } = require('../helpers/fixtures');

const NOW = new Date('2026-12-23T12:00:00.000Z');
const LATER = new Date('2026-12-24T12:00:00.000Z');
const rarity = (name) => ({ name });
const raw = () => ({
  SKINS: [{ id: 'skin-1', name: 'AK-47 | Teste', category: { id: 'x' }, rarity: rarity('Covert'), collections: [{ id: 'col-1', name: 'Col' }], crates: [{ id: 'case-1', name: 'Case 1' }] }],
  STICKERS: [
    { id: 'sticker-1', name: 'Sticker | Um', rarity: rarity('High Grade') },
    { id: 'sticker-2', name: 'Sticker | Dois', rarity: rarity('Exotic') },
    { id: 'sticker-3', name: 'Sticker | Solto', rarity: rarity('Remarkable') },
  ],
  PATCHES: [{ id: 'patch-1', name: 'Patch | Um', rarity: rarity('Remarkable') }],
  CRATES: [
    { id: 'case-1', name: 'Case 1', type: 'Case', contains: [{ id: 'skin-1' }, { id: 'sticker-3' }] },
    { id: 'cap-1', name: 'Cap 1', type: 'Sticker Capsule', contains: [{ id: 'sticker-1' }, { id: 'sticker-2' }, { id: 'sticker-1' }, null, { id: 'nao-existe' }] },
    { id: 'cap-2', name: 'Cap 2', type: 'Autograph Capsule', contains: [{ id: 'sticker-1' }] },
    { id: 'cap-patch', name: 'Patch Pack', type: 'Patch Capsule', contains: [{ id: 'patch-1' }] },
    { id: 'cap-pins', name: 'Pins', type: 'Pins', contains: [{ id: 'collectible-1' }] },
    { id: 'cap-broken', name: 'Quebrada', type: 'Sticker Capsule', contains: 'x' },
  ],
});
const rowsOf = (en) => adapter.mapCatalog({ en }).rows;
const cratesOf = (rows, id) => (rows.find((r) => r.id === id).crates || []).map((g) => g.id);
const groupsOf = (id) => CatalogItemCollection.findByCatalogIds([id]).map((g) => g.groupId);
const importRaw = (en, now) => svc.importSnapshot(svc.serializeSnapshot(rowsOf(en), { now }), { now });

let tmp;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skins-capsules-')); });
beforeEach(() => { freshDb(); });
afterAll(() => { closeDb(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('adaptador: liga stickers e patches às cápsulas, sem repetir; só cápsulas contam e entradas inválidas são ignoradas', () => {
  const rows = rowsOf(raw());
  expect(cratesOf(rows, 'sticker-1')).toEqual(['cap-1', 'cap-2']);
  expect(cratesOf(rows, 'sticker-2')).toEqual(['cap-1']);
  expect(cratesOf(rows, 'sticker-3')).toEqual([]); // citado só por uma caixa de armas
  expect(cratesOf(rows, 'patch-1')).toEqual(['cap-patch']);
  expect(cratesOf(rows, 'skin-1')).toEqual(['case-1']);
});

test('conteúdo por raridade; patches também; cápsula de pins e cápsula sem lista: NO_CONTENTS', () => {
  importRaw(raw(), NOW);
  const cap = getContents('cap-1');
  expect(cap).toMatchObject({ kind: 'CAPSULE', available: true, unavailableReason: null, officialOdds: null });
  expect(cap.groups.map((g) => [g.rarity, g.items.map((i) => i.name)])).toEqual([['Exotic', ['Sticker | Dois']], ['High Grade', ['Sticker | Um']]]);
  expect(getContents('cap-patch').groups[0].items[0]).toMatchObject({ name: 'Patch | Um', category: 'PATCH' });
  for (const id of ['cap-pins', 'cap-broken']) expect(getContents(id)).toMatchObject({ available: false, unavailableReason: 'NO_CONTENTS' });
});

test('atualização: sticker que saiu da cápsula some; lote sem nenhum conteúdo de cápsula mantém o gravado e não afeta as skins', () => {
  importRaw(raw(), NOW);
  const changed = raw();
  changed.CRATES[1].contains = [{ id: 'sticker-2' }];
  importRaw(changed, NOW);
  expect(groupsOf('sticker-1')).toEqual(['cap-2']);
  const without = raw();
  for (const crate of without.CRATES) delete crate.contains;
  without.SKINS[0].crates = [{ id: 'case-9', name: 'Case 9' }];
  importRaw(without, LATER);
  expect(groupsOf('sticker-1')).toEqual(['cap-2']);
  expect(groupsOf('patch-1')).toEqual(['cap-patch']);
  expect(groupsOf('skin-1')).toEqual(['col-1', 'case-9']);
});

test('catálogo instalado mais novo que o embutido, com caixas e sem cápsulas: só o conteúdo das cápsulas entra, uma vez', () => {
  const old = raw();
  for (const crate of old.CRATES) delete crate.contains;
  old.SKINS[0].crates = [{ id: 'case-mine', name: 'Mine' }];
  importRaw(old, LATER);
  expect(getContents('cap-1').unavailableReason).toBe('CATALOG_WITHOUT_COLLECTIONS');
  const file = path.join(tmp, 'catalog.json');
  fs.writeFileSync(file, svc.serializeSnapshot(rowsOf(raw()), { now: NOW }));
  expect(svc.syncBundledCatalog({ now: LATER, snapshotPath: file })).toMatchObject({ error: null, imported: 0, collectionsImported: 4 });
  expect(getContents('cap-1').available).toBe(true);
  expect(groupsOf('skin-1')).toEqual(['col-1', 'case-mine']); // as caixas das skins não mudam
  expect(svc.syncBundledCatalog({ now: LATER, snapshotPath: file }).collectionsImported).toBe(0);
});
