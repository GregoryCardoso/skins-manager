// Fixtures dos testes dos contratos de troca (16.3). Não é arquivo de teste nem entra no app.
import type {
  TradeUpCandidate, TradeUpCandidates, TradeUpContract, TradeUpOutcome, TradeUpRegisterResult, TradeUpSimulation,
} from '@/types/api';
import { makeItem } from './testFixtures';

export function makeCandidate(overrides: Partial<TradeUpCandidate> = {}): TradeUpCandidate {
  return {
    id: 1,
    name: 'AK-47 | Redline',
    localizedName: null,
    catalogId: 'skin-ak-redline',
    imageUrl: null,
    rarity: 'Classified',
    groups: [{ kind: 'COLLECTION', id: 'col-phoenix', name: 'The Phoenix Collection' }],
    variant: 'NORMAL',
    floatValue: 0.2,
    exterior: 'FT',
    acquiredAt: '2026-11-10T12:00:00.000Z',
    effectiveCostUsdCents: 1000,
    costEstimated: false,
    tradeUnlockAt: null,
    saleState: 'FOR_SALE',
    hanging: null,
    eligible: true,
    reason: null,
    ...overrides,
  };
}

export function makeCandidates(units: TradeUpCandidate[], catalogHasCollections = true): TradeUpCandidates {
  return { units, catalogHasCollections };
}

export function makeOutcome(overrides: Partial<TradeUpOutcome> = {}): TradeUpOutcome {
  return {
    catalogIds: ['skin-awp-dragon-lore'],
    name: 'AWP | Dragon Lore',
    localizedName: null,
    imageUrl: null,
    category: 'SKIN',
    rarity: 'Covert',
    phases: [],
    probability: 0.7,
    minFloat: 0,
    maxFloat: 0.7,
    predictedFloat: 0.21,
    predictedExterior: 'MW',
    ...overrides,
  };
}

export function makeSimulation(overrides: Partial<TradeUpSimulation> = {}): TradeUpSimulation {
  return {
    contractKind: 'STANDARD',
    requiredCount: 10,
    complete: false,
    rarity: 'Classified',
    resultRarity: 'Covert',
    stattrak: false,
    averageNormalizedFloat: 0.3,
    outcomes: [makeOutcome(), makeOutcome({ catalogIds: ['skin-m4a4-howl'], name: 'M4A4 | Howl', probability: 0.3, predictedFloat: 0.19 })],
    groups: [{ kind: 'COLLECTION', id: 'col-phoenix', name: 'The Phoenix Collection', inputCount: 3, probability: 1, outcomeCount: 2 }],
    totalCostUsdCents: 3000,
    costEstimated: false,
    errors: [],
    warnings: [],
    hangingLost: [],
    ...overrides,
  };
}

export function makeContract(overrides: Partial<TradeUpContract> = {}): TradeUpContract {
  return {
    operationId: 7,
    occurredAt: '2026-12-01T12:00:00.000Z',
    undoneAt: null,
    note: null,
    contractKind: 'STANDARD',
    stattrak: false,
    inputs: [{ id: 1, name: 'AK-47 | Redline', floatValue: 0.2, variant: 'NORMAL' }, { id: 2, name: 'AK-47 | Vulcan', floatValue: 0.1, variant: 'NORMAL' }],
    result: { id: 99, name: 'AWP | Dragon Lore', floatValue: 0.25, exterior: 'MW', status: 'EM_ESTOQUE' },
    predictedFloat: 0.21,
    resultProbability: 0.7,
    resultExpected: true,
    costUsdCents: 10000,
    costEstimated: false,
    canUndo: true,
    undoBlockedReason: null,
    ...overrides,
  };
}

export function makeRegisterResult(): TradeUpRegisterResult {
  return {
    operation: { id: 7, kind: 'TRADE_UP', outcome: 'TRANSFERRED', occurredAt: '2026-12-01T12:00:00.000Z', undoneAt: null, note: null },
    resultItem: makeItem({ id: 99, name: 'AWP | Dragon Lore' }),
    consumedIds: [1, 2],
    warnings: [],
    hangingLost: [],
  };
}
