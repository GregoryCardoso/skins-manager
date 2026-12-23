// Lógica pura do "Testar craft" (17.2, D442): o craft em edição, o corpo enviado ao backend e os preços digitados por resultado.
// Nenhuma regra de negócio nem conta: composição, chance, float previsto, líquido, totais e status vêm de POST /api/crafts/evaluate.
import { slotCapacity } from '@/lib/tradeUp';
import type {
  CatalogItem, CraftDraft, CraftEvaluation, CraftInput, CraftOutcomePrice, CraftOutcomeView, CraftPrice, Exterior, SavedCraft, TradeUpCandidate,
  Variant,
} from '@/types/api';

// Os dados da unidade que a tela usa. `id` nulo: unidade de um craft salvo que foi excluída.
interface StockUnit {
  id: number | null;
  name: string;
  localizedName: string | null;
  imageUrl: string | null;
  rarity: string | null;
  variant: Variant | null;
  floatValue: number | null;
  exterior: Exterior | null;
}
type CraftSkin = Pick<CatalogItem, 'id' | 'name' | 'localizedName' | 'imageUrl' | 'rarity' | 'minFloat' | 'maxFloat'>;

interface StockEntry {
  // Identifica a linha na tela (a posição muda quando outra é removida).
  uid: number;
  source: 'STOCK';
  unit: StockUnit;
  // Valor de venda digitado; nulo = o valor de mercado.
  price: CraftPrice | null;
}
export interface CatalogEntry {
  uid: number;
  source: 'CATALOG';
  skin: CraftSkin;
  floatValue: number;
  variant: Variant;
  // Preço de compra digitado; nulo = o sugerido do CSFloat.
  price: CraftPrice | null;
}
export type CraftEntry = StockEntry | CatalogEntry;

export interface CraftState {
  saleStoreId: number | null;
  entries: CraftEntry[];
  outcomePrices: CraftOutcomePrice[];
  nextUid: number;
}

export const EMPTY_CRAFT: CraftState = { saleStoreId: null, entries: [], outcomePrices: [], nextUid: 1 };

const entryRarity = (entry: CraftEntry): string | null => (entry.source === 'STOCK' ? entry.unit.rarity : entry.skin.rarity);

// Vagas do craft: as mesmas do contrato (5 quando todas as entradas são Covert; senão 10).
export const craftCapacity = (entries: readonly CraftEntry[]): number => slotCapacity(entries.map((entry) => ({ rarity: entryRarity(entry) })));

export const stockIds = (entries: readonly CraftEntry[]): number[] => entries.flatMap((entry) => (entry.source === 'STOCK' && entry.unit.id !== null ? [entry.unit.id] : []));

export const removeEntry = (state: CraftState, uid: number): CraftState => ({ ...state, entries: state.entries.filter((entry) => entry.uid !== uid) });

// Marca ou desmarca uma unidade do estoque; acima das vagas a marcação é ignorada.
export function toggleStock(state: CraftState, unit: TradeUpCandidate): CraftState {
  const present = state.entries.find((entry) => entry.source === 'STOCK' && entry.unit.id === unit.id);
  if (present) return removeEntry(state, present.uid);
  const entries: CraftEntry[] = [...state.entries, { uid: state.nextUid, source: 'STOCK', unit, price: null }];
  // A capacidade é a do craft com a unidade dentro (uma sexta skin Oculta não cabe).
  if (entries.length > craftCapacity(entries)) return state;
  return { ...state, entries, nextUid: state.nextUid + 1 };
}

// Quantas cópias desta skin do catálogo ainda cabem.
export function freeSlotsFor(entries: readonly CraftEntry[], rarity: string | null): number {
  const capacity = slotCapacity([...entries.map((entry) => ({ rarity: entryRarity(entry) })), { rarity }]);
  return Math.max(0, capacity - entries.length);
}

export function addCatalog(state: CraftState, entry: Omit<CatalogEntry, 'uid' | 'source'>, quantity: number): CraftState {
  const count = Math.min(quantity, freeSlotsFor(state.entries, entry.skin.rarity));
  const added: CraftEntry[] = Array.from({ length: count }, (_, index) => ({ ...entry, uid: state.nextUid + index, source: 'CATALOG' }));
  return { ...state, entries: [...state.entries, ...added], nextUid: state.nextUid + added.length };
}

export function updateEntry(state: CraftState, uid: number, patch: { price?: CraftPrice | null; floatValue?: number }): CraftState {
  return {
    ...state,
    entries: state.entries.map((entry) => {
      if (entry.uid !== uid) return entry;
      if (entry.source === 'STOCK') return patch.price === undefined ? entry : { ...entry, price: patch.price };
      return { ...entry, ...patch };
    }),
  };
}

export function buildDraft(state: CraftState): CraftDraft {
  const inputs: CraftInput[] = state.entries.map((entry) => {
    const price = entry.price ? { price: entry.price } : {};
    if (entry.source === 'CATALOG') return { source: 'CATALOG', catalogId: entry.skin.id, floatValue: entry.floatValue, variant: entry.variant, ...price };
    const { id, name, variant, floatValue } = entry.unit;
    // Unidade excluída: o backend só lê o retrato quando não há id.
    return id === null ? { source: 'STOCK', itemId: null, name, variant, floatValue, ...price } : { source: 'STOCK', itemId: id, ...price };
  });
  const draft: CraftDraft = { inputs };
  if (state.saleStoreId !== null) draft.saleStoreId = state.saleStoreId;
  if (state.outcomePrices.length > 0) draft.outcomePrices = state.outcomePrices;
  return draft;
}

// O corpo com as chaves em ordem fixa (e os preços de resultado também), para saber se há alterações: a ordem em que cada tela monta o
// objeto não conta.
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)]));
};
export function draftSignature(draft: CraftDraft): string {
  const outcomePrices = draft.outcomePrices?.map((entry) => JSON.stringify(sorted(entry))).sort();
  return JSON.stringify(sorted({ ...draft, outcomePrices }));
}

// O corpo a gravar: a unidade que já não está no estoque leva o nome, a variante e o float da linha, para o craft salvo não perder o nome.
export function withSnapshots(draft: CraftDraft, entries: readonly CraftEntry[], gone: (entry: StockEntry) => boolean): CraftDraft {
  return {
    ...draft,
    inputs: draft.inputs.map((input, index) => {
      const entry = entries[index];
      if (entry.source !== 'STOCK' || entry.unit.id === null || !gone(entry)) return input;
      const { name, variant, floatValue } = entry.unit;
      return { ...input, name, variant, floatValue } as CraftInput;
    }),
  };
}

type OutcomeRef = Pick<CraftOutcomeView, 'catalogIds' | 'predictedExterior'>;

// A entrada de `outcomePrices` que vale para o resultado (mesma regra do backend: skin, exterior e StatTrak; a primeira).
const matchesOutcome = (entry: CraftOutcomePrice, outcome: OutcomeRef, stattrak: boolean): boolean =>
  outcome.catalogIds.includes(entry.catalogId) && (entry.exterior ?? null) === (outcome.predictedExterior ?? null) && entry.stattrak === stattrak;

export const findOutcomePrice = (list: readonly CraftOutcomePrice[], outcome: OutcomeRef, stattrak: boolean): CraftOutcomePrice | null =>
  list.find((entry) => matchesOutcome(entry, outcome, stattrak)) ?? null;

// Muda o preço e/ou a loja de um resultado; sem os dois, a entrada sai. As de outros exteriores ficam.
export function setOutcomePrice(
  state: CraftState, outcome: OutcomeRef, stattrak: boolean, patch: { price?: CraftPrice | null; storeId?: number | null },
): CraftState {
  const current = findOutcomePrice(state.outcomePrices, outcome, stattrak);
  const price = patch.price === undefined ? current?.price ?? null : patch.price;
  const storeId = patch.storeId === undefined ? current?.storeId ?? null : patch.storeId;
  const next: CraftOutcomePrice | null = price === null && storeId === null ? null : {
    catalogId: current?.catalogId ?? outcome.catalogIds[0],
    exterior: outcome.predictedExterior,
    stattrak,
    ...(price ? { price } : {}),
    ...(storeId !== null ? { storeId } : {}),
  };
  const rest = state.outcomePrices.filter((entry) => entry !== current);
  return { ...state, outcomePrices: next ? [...rest, next] : rest };
}

// Lojas excluídas em outra tela saem do craft (o backend recusaria a loja desconhecida).
export function pruneStores(state: CraftState, storeIds: ReadonlySet<number>): CraftState {
  const gone = (id: number | null | undefined) => typeof id === 'number' && !storeIds.has(id);
  const stale = gone(state.saleStoreId) || state.entries.some((entry) => gone(entry.price?.storeId)) || state.outcomePrices.some((entry) => gone(entry.storeId));
  if (!stale) return state;
  return {
    ...state,
    saleStoreId: gone(state.saleStoreId) ? null : state.saleStoreId,
    entries: state.entries.map((entry) => (entry.price && gone(entry.price.storeId) ? { ...entry, price: { ...entry.price, storeId: null } } : entry)),
    outcomePrices: state.outcomePrices.flatMap((entry) => {
      if (!gone(entry.storeId)) return [entry];
      const { storeId: _storeId, ...rest } = entry;
      return rest.price ? [rest] : [];
    }),
  };
}

// "Usar no contrato" (D442): só entradas do estoque, contrato completo (com ou sem preços) e nada em trade lock. Devolve os ids ou nulo.
export function contractItemIds(entries: readonly CraftEntry[], evaluation: CraftEvaluation | null): number[] | null {
  if (!evaluation || entries.length === 0 || entries.some((entry) => entry.source !== 'STOCK' || entry.unit.id === null)) return null;
  if ((evaluation.status !== 'COMPLETE' && evaluation.status !== 'INCOMPLETE') || evaluation.possibleFrom !== null) return null;
  return stockIds(entries);
}

// Muda ou tira várias linhas de uma vez (as repetidas do catálogo viram um cartão só).
export const updateEntries = (state: CraftState, uids: readonly number[], patch: { price?: CraftPrice | null; floatValue?: number }): CraftState =>
  uids.reduce((current, uid) => updateEntry(current, uid, patch), state);

export const removeEntries = (state: CraftState, uids: readonly number[]): CraftState => ({
  ...state, entries: state.entries.filter((entry) => !uids.includes(entry.uid)),
});

export interface EntryGroup {
  entries: CraftEntry[];
  // Posição (base 0) da primeira linha do grupo.
  index: number;
}

// Entradas iguais do catálogo (skin, variante, float, preço e loja) juntas; as do estoque ficam separadas.
export function groupEntries(entries: readonly CraftEntry[]): EntryGroup[] {
  const groups: EntryGroup[] = [];
  const byKey = new Map<string, EntryGroup>();
  entries.forEach((entry, index) => {
    const key = entry.source === 'CATALOG'
      ? JSON.stringify([entry.skin.id, entry.variant, entry.floatValue, entry.price?.cents ?? null, entry.price?.currency ?? null, entry.price?.storeId ?? null])
      : null;
    const found = key === null ? undefined : byKey.get(key);
    if (found) {
      found.entries.push(entry);
      return;
    }
    const group: EntryGroup = { entries: [entry], index };
    groups.push(group);
    if (key !== null) byKey.set(key, group);
  });
  return groups;
}

// "Testar" de uma sugestão: as unidades do estoque, na ordem pedida. As que já saíram do estoque ficam de fora.
export function stateFromUnits(itemIds: readonly number[], units: readonly TradeUpCandidate[], nextUid: number): CraftState {
  const found = itemIds.flatMap((id) => units.filter((unit) => unit.id === id));
  return {
    saleStoreId: null,
    outcomePrices: [],
    entries: found.map((unit, index) => ({ uid: nextUid + index, source: 'STOCK', unit, price: null })),
    nextUid: nextUid + found.length,
  };
}

// Abrir um craft salvo: as escolhas vêm do craft; nome, imagem e raridade, da avaliação de agora.
export function stateFromSaved(saved: SavedCraft, nextUid: number): CraftState {
  const entries = saved.craft.inputs.map((input, index): CraftEntry => {
    const view = saved.evaluation.inputs[index];
    const uid = nextUid + index;
    const price = input.price ?? null;
    const shared = { localizedName: view?.localizedName ?? null, imageUrl: view?.imageUrl ?? null, rarity: view?.rarity ?? null };
    if (input.source === 'CATALOG') {
      const skin: CraftSkin = {
        ...shared, id: input.catalogId, name: view?.name ?? input.catalogId, minFloat: view?.minFloat ?? null, maxFloat: view?.maxFloat ?? null,
      };
      return { uid, source: 'CATALOG', skin, floatValue: input.floatValue, variant: input.variant ?? 'NORMAL', price };
    }
    const unit: StockUnit = {
      ...shared, id: input.itemId, name: view?.name ?? input.name ?? `#${input.itemId}`, variant: view?.variant ?? input.variant ?? null,
      floatValue: view?.floatValue ?? input.floatValue ?? null, exterior: view?.exterior ?? null,
    };
    return { uid, source: 'STOCK', unit, price };
  });
  const outcomePrices = (saved.craft.outcomePrices ?? []).flatMap(({ price, storeId, ...ref }) => (
    price || storeId ? [{ ...ref, ...(price ? { price } : {}), ...(storeId ? { storeId } : {}) }] : []
  ));
  return { saleStoreId: saved.craft.saleStoreId ?? null, entries, outcomePrices, nextUid: nextUid + entries.length };
}
