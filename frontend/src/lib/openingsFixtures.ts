// Fixtures dos testes da aba "Abertura de caixas" (16.4). Não é arquivo de teste nem entra no app.
import type {
  OpeningContainer, OpeningContainers, OpeningContentGroup, OpeningContentItem, OpeningContents, OpeningEntry, OpeningHistory, OpeningOdds, OpeningSummaryData,
} from '@/types/api';

export function makeContainer(overrides: Partial<OpeningContainer> = {}): OpeningContainer {
  return {
    itemId: 1,
    name: 'Kilowatt Case',
    localizedName: null,
    catalogId: 'crate-kilowatt',
    imageUrl: null,
    kind: 'CASE',
    acquiredAt: '2026-11-10T12:00:00.000Z',
    effectiveCostUsdCents: 200,
    costEstimated: false,
    tradeLocked: false,
    tradeUnlockAt: null,
    offSale: false,
    requiredKeyName: 'Kilowatt Case Key',
    compatibleKeyCount: 1,
    hasContents: true,
    ...overrides,
  };
}

export function makeContainers(containers: OpeningContainer[], steamStore: OpeningContainers['steamStore'] = null): OpeningContainers {
  return { containers, steamStore };
}

export function makeContentItem(overrides: Partial<OpeningContentItem> = {}): OpeningContentItem {
  return {
    catalogIds: ['skin-ak'], name: 'AK-47 | Redline', localizedName: null, imageUrl: null, category: 'SKIN', phases: [], hasStattrak: true, hasSouvenir: false,
    minFloat: 0.1, maxFloat: 0.7, ...overrides,
  };
}

export function makeGroup(overrides: Partial<OpeningContentGroup> = {}): OpeningContentGroup {
  return { rarity: 'Classified', rareSpecial: false, items: [makeContentItem()], ...overrides };
}

export const CASE_ODDS: OpeningOdds[] = [
  { rarity: 'Mil-Spec Grade', rareSpecial: false, percent: 79.92 },
  { rarity: 'Restricted', rareSpecial: false, percent: 15.98 },
  { rarity: 'Classified', rareSpecial: false, percent: 3.2 },
  { rarity: 'Covert', rareSpecial: false, percent: 0.64 },
  { rarity: null, rareSpecial: true, percent: 0.26 },
];

export function makeContents(overrides: Partial<OpeningContents> = {}): OpeningContents {
  return {
    catalogId: 'crate-kilowatt',
    name: 'Kilowatt Case',
    localizedName: null,
    imageUrl: null,
    kind: 'CASE',
    available: true,
    unavailableReason: null,
    groups: [
      makeGroup({ rarity: null, rareSpecial: true, items: [makeContentItem({ catalogIds: ['knife-1'], name: '★ Karambit | Fade', category: 'FACA' })] }),
      makeGroup({ rarity: 'Covert', items: [makeContentItem({ catalogIds: ['skin-cv'], name: 'AWP | Dragon Lore' })] }),
      makeGroup({ rarity: 'Classified', items: [makeContentItem({ catalogIds: ['skin-ak'], name: 'AK-47 | Redline' })] }),
    ],
    officialOdds: CASE_ODDS,
    ...overrides,
  };
}

export function makeEntry(overrides: Partial<OpeningEntry> = {}): OpeningEntry {
  return {
    operationId: 1,
    occurredAt: '2026-11-15T12:00:00.000Z',
    undoneAt: null,
    note: null,
    containerKind: 'CASE',
    decision: null,
    container: { id: 1, name: 'Kilowatt Case', catalogId: 'crate-kilowatt', imageUrl: null },
    key: { id: 2, name: 'Kilowatt Case Key' },
    result: { id: 3, name: 'AK-47 | Redline', status: 'EM_ESTOQUE', floatValue: 0.2, exterior: 'FT', variant: 'NORMAL' },
    outcome: 'TRANSFERRED',
    consumedCostUsdCents: 500,
    paidPrice: null,
    totalSpentUsdCents: 500,
    lossUsdCents: null,
    costEstimated: false,
    canUndo: true,
    undoBlockedReason: null,
    ...overrides,
  };
}

export function makeSummary(overrides: Partial<OpeningSummaryData> = {}): OpeningSummaryData {
  return {
    count: 1, spentUsdCents: 500, obtainedCount: 1, lostCount: 0, lossUsdCents: 0, estimated: false, obtainedInStockMarketValueUsdCents: null, marketValueMissingCount: 1,
    approxCurrency: 'EUR', approx: { spent: 2750, loss: 0, marketValue: null }, ...overrides,
  };
}

export function makeHistory(openings: OpeningEntry[] = [makeEntry()], summary: OpeningSummaryData = makeSummary()): OpeningHistory {
  return { openings, summary };
}
