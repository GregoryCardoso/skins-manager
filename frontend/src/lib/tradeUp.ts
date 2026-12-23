// Lógica pura dos contratos de troca (16.3, D418/D419): vagas, filtros do seletor, chance, float previsto × real e corpo do registro.
// Nenhuma regra de negócio: composição, chance, float previsto, datas e custo são do backend; aqui só se lê o que a API devolve.
import { localInputToIso } from '@/lib/dateInput';
import type { Category, TradeUpCandidate, TradeUpOutcome, TradeUpRegisterBody, TradeUpSimulationError, Variant } from '@/types/api';

export const STANDARD_SLOTS = 10;
export const GOLD_SLOTS = 5;
export const MAX_NOTE = 500;
export const MAX_PAINT_SEED = 1000;

// Raridades da escada (e a Contraband), do nome em inglês do catálogo para a parte final da chave `tradeUps.rarity.<slug>`.
const RARITY_SLUGS: Record<string, string> = {
  'Consumer Grade': 'consumer',
  'Industrial Grade': 'industrial',
  'Mil-Spec Grade': 'milSpec',
  Restricted: 'restricted',
  Classified: 'classified',
  Covert: 'covert',
  Contraband: 'contraband',
  // Luvas (a aba de abertura de caixas, 16.4, usa os mesmos nomes de raridade).
  Extraordinary: 'extraordinary',
};
export const RARITY_ORDER = Object.keys(RARITY_SLUGS);

// Raridades de stickers e patches (conteúdo das cápsulas): fora da ordem acima, que é só a das skins.
const STICKER_RARITY_SLUGS: Record<string, string> = { 'High Grade': 'highGrade', Remarkable: 'remarkable', Exotic: 'exotic' };

// Chave de tradução da raridade; nula se o catálogo trouxe um nome que o app não conhece (a tela mostra o nome em inglês).
export const raritySlug = (rarity: string | null | undefined): string | null => (rarity ? RARITY_SLUGS[rarity] ?? STICKER_RARITY_SLUGS[rarity] ?? null : null);

// Vagas do contrato: 5 quando todas as entradas já escolhidas são Covert (contrato de Secretos); senão 10.
export function slotCapacity(selected: readonly Pick<TradeUpCandidate, 'rarity'>[]): number {
  return selected.length > 0 && selected.every((unit) => unit.rarity === 'Covert') ? GOLD_SLOTS : STANDARD_SLOTS;
}

// Marca ou desmarca uma unidade, respeitando as vagas (a marcação acima das vagas é ignorada).
export function toggleSelection(ids: readonly number[], id: number, capacity: number): number[] {
  if (ids.includes(id)) return ids.filter((other) => other !== id);
  return ids.length >= capacity ? [...ids] : [...ids, id];
}

// Mantém só as unidades que ainda são candidatas (uma entrada vendida ou consumida em outra aba some da seleção).
export const pruneSelection = (ids: readonly number[], units: readonly Pick<TradeUpCandidate, 'id'>[]): number[] => {
  const present = new Set(units.map((unit) => unit.id));
  return ids.filter((id) => present.has(id));
};

export type VariantFilter = 'ALL' | Variant;
export interface PickerFilters {
  search: string;
  rarity: string;
  variant: VariantFilter;
  eligibleOnly: boolean;
}
export const EMPTY_PICKER_FILTERS: PickerFilters = { search: '', rarity: '', variant: 'ALL', eligibleOnly: false };

const normalize = (text: string) => text.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Filtra e ordena as candidatas: elegíveis primeiro, depois pelo nome e pelo float. A busca vale para o nome canônico e o localizado.
export function filterCandidates(units: readonly TradeUpCandidate[], filters: PickerFilters): TradeUpCandidate[] {
  const query = normalize(filters.search.trim());
  return units
    .filter((unit) => {
      if (filters.eligibleOnly && !unit.eligible) return false;
      if (filters.rarity && unit.rarity !== filters.rarity) return false;
      if (filters.variant !== 'ALL' && unit.variant !== filters.variant) return false;
      if (query === '') return true;
      return normalize(`${unit.name} ${unit.localizedName ?? ''}`).includes(query);
    })
    .sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      if (a.name !== b.name) return a.name < b.name ? -1 : 1;
      return (a.floatValue ?? 2) - (b.floatValue ?? 2);
    });
}

export const hasActivePickerFilters = (filters: PickerFilters): boolean =>
  filters.search.trim() !== '' || filters.rarity !== '' || filters.variant !== 'ALL' || filters.eligibleOnly;

// Raridades presentes nas candidatas, na ordem da escada (as desconhecidas vão no fim, em ordem alfabética).
export function rarityOptions(units: readonly Pick<TradeUpCandidate, 'rarity'>[]): string[] {
  const present = [...new Set(units.map((unit) => unit.rarity).filter((rarity): rarity is string => Boolean(rarity)))];
  const known = RARITY_ORDER.filter((rarity) => present.includes(rarity));
  return [...known, ...present.filter((rarity) => !RARITY_ORDER.includes(rarity)).sort()];
}

// Chance (0 a 1) em %, com até 2 casas ("30%", "3,33%").
export function formatChance(probability: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(probability);
}

// Float para exibição: até 6 casas (o previsto vem arredondado pelo backend; o real é o digitado).
export function formatFloatShort(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 6, useGrouping: false }).format(value);
}

// Diferença real − previsto, com sinal ("+0,0012"); nula se faltar um dos dois.
export function floatDifference(real: number | null, predicted: number | null, locale: string): string | null {
  if (real === null || predicted === null) return null;
  const diff = Number((real - predicted).toFixed(8));
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: 6, useGrouping: false, signDisplay: 'exceptZero' }).format(diff);
  return text;
}

// Opções de skin do catálogo para um resultado simulado: uma só, ou uma por fase (Doppler etc.); `label` nulo = sem fase.
export function outcomeChoices(outcome: Pick<TradeUpOutcome, 'catalogIds' | 'phases'>): { catalogId: string; label: string | null }[] {
  const byPhase = outcome.phases.length === outcome.catalogIds.length;
  return outcome.catalogIds.map((catalogId, index) => ({ catalogId, label: byPhase ? outcome.phases[index] : null }));
}

export const findOutcomeByCatalogId = (outcomes: readonly TradeUpOutcome[], catalogId: string | null): TradeUpOutcome | null =>
  catalogId === null ? null : outcomes.find((outcome) => outcome.catalogIds.includes(catalogId)) ?? null;

// Motivo de erro da simulação ou da candidata -> chave de texto (o texto com a data fica no `errorReasons`).
export const reasonKey = (reason: string): string => `errorReasons.TRADE_UP_NOT_ALLOWED_${reason}`;

// Erros da simulação que dizem respeito a uma entrada (para mostrar o nome dela) e os do contrato todo.
export function splitSimulationErrors(errors: readonly TradeUpSimulationError[]): { perItem: TradeUpSimulationError[]; general: TradeUpSimulationError[] } {
  return { perItem: errors.filter((error) => error.itemId !== undefined), general: errors.filter((error) => error.itemId === undefined) };
}

// Chaves de uma lista de candidatas por id, para achar a unidade de um aviso.
export const indexById = (units: readonly TradeUpCandidate[]): Map<number, TradeUpCandidate> => new Map(units.map((unit) => [unit.id, unit]));

export type RegisterErrorKey = 'tradeUps.register.chooseResult' | 'tradeUps.register.floatRequired' | 'tradeUps.register.floatRange' | 'tradeUps.register.seedRange' | 'tradeUps.register.noteTooLong' | 'errors.INVALID_DATE';
export type RegisterField = 'catalogId' | 'floatValue' | 'paintSeed' | 'note' | 'contractAt';

export interface RegisterInput {
  inputItemIds: number[];
  catalogId: string | null;
  floatText: string;
  floatValue: number | null;
  paintSeedValue: number | null;
  paintSeedText: string;
  inspectLink: string;
  note: string;
  contractAtText: string;
  confirmUnexpected: boolean;
  // Faixa de float da skin escolhida (catálogo/simulação), se conhecida.
  range: { min: number | null; max: number | null } | null;
}

export type RegisterBuild =
  | { ok: true; body: TradeUpRegisterBody }
  | { ok: false; errors: Partial<Record<RegisterField, RegisterErrorKey>> };

// Monta o corpo do POST /api/trade-ups. Só valida o formato (o backend valida de verdade).
export function buildRegisterBody(input: RegisterInput): RegisterBuild {
  const errors: Partial<Record<RegisterField, RegisterErrorKey>> = {};
  if (input.catalogId === null) errors.catalogId = 'tradeUps.register.chooseResult';
  if (input.floatValue === null) {
    errors.floatValue = 'tradeUps.register.floatRequired';
  } else {
    const min = input.range?.min ?? 0;
    const max = input.range?.max ?? 1;
    if (input.floatValue < min || input.floatValue > max) errors.floatValue = 'tradeUps.register.floatRange';
  }
  if (input.paintSeedText.trim() !== '' && (input.paintSeedValue === null || input.paintSeedValue < 0 || input.paintSeedValue > MAX_PAINT_SEED)) {
    errors.paintSeed = 'tradeUps.register.seedRange';
  }
  if (input.note.length > MAX_NOTE) errors.note = 'tradeUps.register.noteTooLong';
  const contractAt = localInputToIso(input.contractAtText);
  if (contractAt === null) errors.contractAt = 'errors.INVALID_DATE';
  if (Object.keys(errors).length > 0 || input.catalogId === null || input.floatValue === null || contractAt === null) return { ok: false, errors };

  const result: TradeUpRegisterBody['result'] = { catalogId: input.catalogId, floatValue: input.floatValue };
  if (input.paintSeedValue !== null && input.paintSeedText.trim() !== '') result.paintSeed = input.paintSeedValue;
  if (input.inspectLink.trim() !== '') result.inspectLink = input.inspectLink.trim();
  const body: TradeUpRegisterBody = { inputItemIds: input.inputItemIds, contractAt, result };
  if (input.confirmUnexpected) body.confirmUnexpectedResult = true;
  if (input.note.trim() !== '') body.note = input.note.trim();
  return { ok: true, body };
}

// Categorias de skin que um contrato pode gerar (a busca do catálogo no registro filtra por elas). O de Secretos StatTrak só dá faca.
export const resultCategories = (contractKind: 'STANDARD' | 'COVERT_GOLD' | null, stattrak = false): Category[] => {
  if (contractKind !== 'COVERT_GOLD') return ['SKIN'];
  return stattrak ? ['FACA'] : ['FACA', 'LUVA'];
};
