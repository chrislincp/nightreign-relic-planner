import type { Build } from '../build/types'
import type { EffectCount, EffectDefinition, EffectPolarity, EffectSelector } from '../effect/types'
import type { Relic } from '../relic/types'
import type { UnlockState, Vessel } from '../vessel/types'

export interface SolveTarget {
  readonly selector: EffectSelector
  readonly basis: 'effective' | 'raw'
  readonly min?: number
  readonly max?: number
  readonly preferWeight?: number
  readonly avoidWeight?: number
  readonly excludeRaw?: boolean
}

export interface SlotLock {
  readonly vesselId: number
  readonly slotId: string
  readonly stableInstanceId: string
}

export type MatchStrategy = 'coverage' | 'quantity'
export type StackingOverflowPolicy = 'warn' | 'penalize' | 'forbid'

export interface SolveInput {
  readonly sourceSaveFingerprint: string
  readonly slotId: string
  readonly heroId: number
  readonly heroUnlockState: UnlockState
  readonly mode: 'normal' | 'deep'
  readonly relics: readonly Relic[]
  readonly vessels: readonly Vessel[]
  readonly dataVersion: string
  readonly definitions: readonly EffectDefinition[]
  /** Catalog evidence that the current version's group membership is complete. */
  readonly verifiedStackGroups?: readonly { polarity: EffectPolarity; stackGroup: string }[]
  readonly contextConditions?: Readonly<Record<string, boolean>>
  readonly locks: readonly SlotLock[]
  readonly requiredInstanceIds: readonly string[]
  readonly targets: readonly SolveTarget[]
  /** Defaults to coverage when callers omit a strategy. */
  readonly matchStrategy?: MatchStrategy
  readonly banCurses: boolean
  readonly curseWeight: number
  readonly wasteWeight: number
  /** Defaults to warn, which reports overflow without changing ranks. */
  readonly stackingOverflowPolicy?: StackingOverflowPolicy
  /** Defaults to 12 per confirmed overflow in penalize mode. */
  readonly overflowPenaltyWeight?: number
  readonly k: 10 | 20 | 50 | 100
  readonly budgetMs: number
}

export interface TargetBreakdown extends EffectCount {
  readonly target: SolveTarget
  readonly preferenceScore: number
  readonly avoidancePenalty: number
}

export interface SolvedBuild {
  readonly build: Build
  readonly dataVersion: string
  readonly slotIds: readonly string[]
  /** Raw matches to distinct desired target groups, in native slot order. */
  readonly slotTargetHits: readonly number[]
  readonly coveredTargetCount: number
  readonly desiredTargetCount: number
  /** Raw occurrences summed across all desired target groups. */
  readonly targetOccurrenceCount: number
  readonly score: number
  readonly targets: readonly TargetBreakdown[]
  readonly curseCount: number
  readonly cursePenalty: number
  readonly wastedCount: number
  readonly wastePenalty: number
  readonly overflowCount: number
  readonly overflowPenalty: number
}

export interface SolveDiagnostic {
  readonly code:
    | 'invalid-input'
    | 'missing-unlock'
    | 'empty-slot'
    | 'excluded-candidates'
    | 'lock-conflict'
    | 'required-instance'
    | 'insufficient-target'
    | 'insufficient-evidence'
    | 'stacking-overflow'
    | 'exhausted'
    | 'runtime-error'
  readonly message: string
  readonly vesselId?: number
  readonly slotId?: string
  readonly targetIndex?: number
}

export interface SolveStatistics {
  readonly elapsedMs: number
  readonly examinedVessels: number
  readonly plannedVessels: number
  readonly nodes: number
  readonly leaves: number
  readonly pruned: number
}

export interface SolveProgress {
  readonly results: readonly SolvedBuild[]
  readonly statistics: SolveStatistics
}

export interface SolveResult extends SolveProgress {
  readonly status: 'exact' | 'no-solution' | 'timeout' | 'cancelled' | 'invalid' | 'error'
  readonly diagnostics: readonly SolveDiagnostic[]
}

export type SolverRequest =
  { type: 'solve'; requestId: string; input: SolveInput } | { type: 'cancel'; requestId: string }

export type SolverResponse =
  | { type: 'progress'; requestId: string; progress: SolveProgress }
  | { type: 'complete'; requestId: string; result: SolveResult }
