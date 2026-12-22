// Lógica pura da aba "Abertura de caixas" (16.4, D424): filtros, agrupamento por nome e leitura da lista "o que pode sair". Nenhuma regra de
// negócio: o que é abrível, as chances e os custos vêm do backend (`/api/openings`); aqui só se organiza o que a API devolve.
import type { CatalogChoice } from '@/lib/itemForm';
import type {
  OpeningContainer, OpeningContainerKind, OpeningContentGroup, OpeningContentItem, OpeningContents, OpeningOdds, OpeningTypeFilter,
} from '@/types/api';

export const OPENING_KINDS: readonly OpeningContainerKind[] = ['CASE', 'CAPSULE', 'PACKAGE', 'TERMINAL'];
export const OPENING_FILTERS: readonly OpeningTypeFilter[] = ['ALL', ...OPENING_KINDS];

// Quantas linhas do conteúdo se desenham antes de "mostrar tudo" (uma caixa chega a 30 skins; o terminal, a 40).
export const CONTENT_PREVIEW_LIMIT = 12;

const normalize = (text: string) => text.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export interface ContainerFilters {
  type: OpeningTypeFilter;
  search: string;
}
export const EMPTY_CONTAINER_FILTERS: ContainerFilters = { type: 'ALL', search: '' };

export const hasActiveContainerFilters = (filters: ContainerFilters): boolean => filters.type !== 'ALL' || filters.search.trim() !== '';

// Filtra por tipo e pela busca (nome canônico ou no idioma escolhido).
export function filterContainers(containers: readonly OpeningContainer[], filters: ContainerFilters): OpeningContainer[] {
  const query = normalize(filters.search.trim());
  return containers.filter((container) => {
    if (filters.type !== 'ALL' && container.kind !== filters.type) return false;
    if (query === '') return true;
    return normalize(`${container.name} ${container.localizedName ?? ''}`).includes(query);
  });
}

export interface ContainerGroup {
  // O id do item no catálogo (o mesmo nome = o mesmo recipiente).
  catalogId: string;
  name: string;
  localizedName: string | null;
  imageUrl: string | null;
  kind: OpeningContainerKind;
  requiredKeyName: string | null;
  compatibleKeyCount: number;
  hasContents: boolean;
  // Unidades em estoque: a mais antiga primeiro (é a que se abre primeiro).
  units: OpeningContainer[];
  tradeLockedCount: number;
  offSaleCount: number;
}

// Agrupa as unidades pelo nome (catálogo), ordenando os grupos pelo tipo e depois pelo nome.
export function groupContainers(containers: readonly OpeningContainer[]): ContainerGroup[] {
  const groups = new Map<string, ContainerGroup>();
  for (const unit of containers) {
    const existing = groups.get(unit.catalogId);
    if (existing) {
      existing.units.push(unit);
      continue;
    }
    groups.set(unit.catalogId, {
      catalogId: unit.catalogId,
      name: unit.name,
      localizedName: unit.localizedName,
      imageUrl: unit.imageUrl,
      kind: unit.kind,
      requiredKeyName: unit.requiredKeyName,
      compatibleKeyCount: unit.compatibleKeyCount,
      hasContents: unit.hasContents,
      units: [unit],
      tradeLockedCount: 0,
      offSaleCount: 0,
    });
  }
  const out = [...groups.values()];
  for (const group of out) {
    group.units.sort((a, b) => Date.parse(a.acquiredAt) - Date.parse(b.acquiredAt) || a.itemId - b.itemId);
    group.tradeLockedCount = group.units.filter((unit) => unit.tradeLocked).length;
    group.offSaleCount = group.units.filter((unit) => unit.offSale).length;
  }
  return out.sort((a, b) => OPENING_KINDS.indexOf(a.kind) - OPENING_KINDS.indexOf(b.kind) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// Quantas unidades de cada tipo (para os números do filtro).
export function countByKind(containers: readonly OpeningContainer[]): Record<OpeningTypeFilter, number> {
  const counts: Record<OpeningTypeFilter, number> = { ALL: containers.length, CASE: 0, CAPSULE: 0, PACKAGE: 0, TERMINAL: 0 };
  for (const container of containers) counts[container.kind] += 1;
  return counts;
}

// Chave do texto da raridade de um grupo do conteúdo ('rareSpecial' para facas e luvas).
export const contentGroupKey = (group: Pick<OpeningContentGroup, 'rarity' | 'rareSpecial'>): string => (group.rareSpecial ? '★' : group.rarity ?? '');

// Chance oficial do grupo (raridade ou "item raro especial"), ou nulo se a caixa não tem tabela ou o grupo não consta nela.
export function oddsForGroup(odds: readonly OpeningOdds[] | null, group: Pick<OpeningContentGroup, 'rarity' | 'rareSpecial'>): OpeningOdds | null {
  if (!odds) return null;
  return odds.find((row) => row.rareSpecial === group.rareSpecial && row.rarity === (group.rareSpecial ? null : group.rarity)) ?? null;
}

// Linhas da tabela oficial que não têm nenhum item no catálogo (a tabela é da Valve, não um cálculo: aparece mesmo assim).
export function oddsWithoutItems(contents: Pick<OpeningContents, 'groups' | 'officialOdds'>): OpeningOdds[] {
  if (!contents.officialOdds) return [];
  return contents.officialOdds.filter((row) => !contents.groups.some((group) => group.rareSpecial === row.rareSpecial && (row.rareSpecial || group.rarity === row.rarity)));
}

// Chance em % para exibição, com até 2 casas ("79,92 %" no formato do idioma, sem o espaço a mais: o Intl decide).
export function formatOddsPercent(percent: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(percent / 100);
}

// Todos os ids do catálogo que podem sair (para o aviso de "item fora da lista").
export function contentCatalogIds(contents: Pick<OpeningContents, 'groups'> | null | undefined): Set<string> {
  const ids = new Set<string>();
  for (const group of contents?.groups ?? []) for (const item of group.items) for (const id of item.catalogIds) ids.add(id);
  return ids;
}

// O item escolhido no modal está na lista do recipiente? Sem lista (cápsulas, catálogo sem coleções), nunca avisa.
export function isOutsideContents(contents: Pick<OpeningContents, 'groups' | 'available'> | null | undefined, catalogId: string | null): boolean {
  if (!contents || !contents.available || catalogId === null) return false;
  return !contentCatalogIds(contents).has(catalogId);
}

export interface ContentChoice {
  // Um id do catálogo por escolha (uma por fase, no Doppler).
  catalogId: string;
  item: OpeningContentItem;
  phase: string | null;
}

// Uma escolha por item e por fase, na ordem da lista (para o atalho do modal).
export function contentChoices(contents: Pick<OpeningContents, 'groups'> | null | undefined): ContentChoice[] {
  const out: ContentChoice[] = [];
  for (const group of contents?.groups ?? []) {
    for (const item of group.items) {
      const byPhase = item.phases.length === item.catalogIds.length;
      item.catalogIds.forEach((catalogId, index) => out.push({ catalogId, item, phase: byPhase ? item.phases[index] : null }));
    }
  }
  return out;
}

// A escolha do atalho como item do catálogo para o formulário do item obtido.
export function choiceToCatalog(choice: ContentChoice): CatalogChoice {
  const { item } = choice;
  return {
    id: choice.catalogId,
    name: item.name,
    localizedName: item.localizedName,
    imageUrl: item.imageUrl,
    minFloat: item.minFloat,
    maxFloat: item.maxFloat,
    hasStattrak: item.hasStattrak,
    hasSouvenir: item.hasSouvenir,
    phase: choice.phase,
    category: item.category,
  };
}

// Raridade do catálogo -> parte final da chave `tradeUps.rarity.<slug>` (reaproveitada da 16.3). Nula = nome em inglês.
export { raritySlug } from '@/lib/tradeUp';
