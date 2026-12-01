export type EffectPolarity = 'positive' | 'negative'
export type EffectConfidence = 'verified' | 'provisional' | 'unknown'
export type EffectStackRule =
  'additive' | 'capped' | 'capped-per-tier' | 'strongest' | 'first' | 'unknown'

export interface EffectDefinition {
  readonly effectId: number
  readonly localizations: Readonly<Record<string, string>>
  readonly polarity: EffectPolarity
  readonly tier?: number
  /** Undefined means hero applicability is unknown. */
  readonly applicableHeroes?: readonly number[] | 'any'
  readonly stackGroup?: string
  readonly stackRule: EffectStackRule
  readonly cap?: number
  /** All conditions must be true. An empty array explicitly indicates no condition. */
  readonly conditions: readonly string[]
  readonly evidence: readonly string[]
  readonly dataVersion: string
  readonly confidence: EffectConfidence
}

export interface EffectOccurrence {
  readonly effectId: number
  readonly polarity: EffectPolarity
}

export interface VerifiedEffectFamily {
  readonly polarity: EffectPolarity
  readonly stackGroup: string
  readonly localizations: Readonly<Record<string, string>>
  readonly memberEffectIds: readonly number[]
  readonly evidence: readonly string[]
}

export interface EvaluationContext {
  readonly heroId?: number
  readonly conditions?: Readonly<Record<string, boolean>>
}

export interface EffectCount {
  readonly raw: number
  /** The minimum count supported by the evidence and supplied context. */
  readonly effective: number
  /** The maximum count still possible under the available evidence. */
  readonly possibleEffective: number
}

export type EffectSelector = {
  readonly polarity: EffectPolarity
} & (
  | { readonly effectId: number }
  /** Accept any listed ID and apply stacking rules to the combined occurrences. */
  | { readonly effectIds: readonly number[] }
  | { readonly stackGroup: string; readonly tiers?: readonly number[] }
)

export interface EffectOccurrenceEvaluation extends EffectOccurrence {
  readonly occurrenceIndex: number
  readonly status:
    | 'effective'
    | 'inapplicable-hero'
    | 'condition-unmet'
    | 'stack-limit'
    | 'unknown-definition'
    | 'unknown-rule'
    | 'unknown-context'
    | 'uncertain-stack'
}
