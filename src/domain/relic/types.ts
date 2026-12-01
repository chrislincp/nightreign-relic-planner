export type KnownRelicKind = 'normal' | 'deep'
export type RelicKind = KnownRelicKind | 'unknown'
export type KnownRelicColor = 'red' | 'blue' | 'yellow' | 'green'
export type RelicColor = KnownRelicColor | 'unknown'
export type RelicQuality = 'delicate' | 'polished' | 'grand' | 'unknown'
export type RelicSource = 'fixed' | 'random'

export interface RelicClassification {
  readonly kind: RelicKind
  readonly color: RelicColor
  readonly quality: RelicQuality
  readonly source?: RelicSource
}

export interface Relic extends RelicClassification {
  readonly stableInstanceId: string
  readonly itemId: number
  readonly positiveEffects: readonly number[]
  readonly negativeEffects: readonly number[]
  /** Stored effect positions preserve the relationship between each benefit and curse. */
  readonly effectSlots?: readonly {
    readonly positive: number | null
    readonly negative: number | null
  }[]
  readonly favorite?: boolean
  readonly acquisitionId?: number
  readonly rawReference: {
    readonly slotId: string
    readonly handle: number
    readonly stateIndex: number
    readonly entryIndex: number
  }
}
