'use strict';

// Etapa 15, 15.3 (D404, E15-Q9): o "Sticker Slab | X" solto vindo do CSFloat entra como OUTRO de nome livre, com o mesmo nome do slab gerado
// ou separado, para a venda casar sozinha. Funções puras, sem rede.
const mapperItem = require('../../src/services/imports/externalItemMapper');
const { normalizeSearchText } = require('../../src/services/catalog/csgoApiAdapter');
const itemComponentService = require('../../src/services/itemComponentService');

const none = () => [];
const item = (marketHashName, extra = {}) => ({ marketHashName, isStattrak: false, isSouvenir: false, isCommodity: false, floatValue: null, paintSeed: null, phase: null, paintIndex: null, ...extra });

describe('Sticker Slab na importação do CSFloat', () => {
  test('é nome livre (OUTRO) e mantém o nome do mercado', () => {
    expect(mapperItem.isFreeNameItem('Sticker Slab | Titan | Katowice 2014')).toBe(true);
    expect(mapperItem.mapTradeItem(item('Sticker Slab | Titan | Katowice 2014'), { findByNameKeyAnyCategory: none })).toEqual({
      ok: true, catalogEntry: null, category: 'OUTRO', name: 'Sticker Slab | Titan | Katowice 2014', variant: null, floatValue: null, paintSeed: null, phase: null,
    });
  });

  test('o nome importado é igual ao do slab que o app gera (mesma chave de casamento)', () => {
    const generated = itemComponentService.buildName('STICKER_SLAB', 'Sticker | Titan | Katowice 2014');
    const mapped = mapperItem.mapTradeItem(item('Sticker Slab | Titan | Katowice 2014'), { findByNameKeyAnyCategory: none });
    expect(mapped.name).toBe(generated);
    expect(normalizeSearchText(mapped.name)).toBe(normalizeSearchText(generated));
  });

  test('não muda os outros nomes: sticker comum e "Sticker Slab" sem barra continuam fora', () => {
    expect(mapperItem.isFreeNameItem('Sticker | Titan | Katowice 2014')).toBe(false);
    expect(mapperItem.isFreeNameItem('Sticker Slab')).toBe(false);
    expect(mapperItem.mapTradeItem(item('Sticker Slab'), { findByNameKeyAnyCategory: none })).toEqual({ ok: false, reason: 'CATALOG_NOT_FOUND' });
    expect(mapperItem.mapTradeItem(item('Sticker | Titan | Katowice 2014', { isCommodity: true }), { findByNameKeyAnyCategory: none })).toEqual({ ok: false, reason: 'CATALOG_NOT_FOUND' });
  });
});
