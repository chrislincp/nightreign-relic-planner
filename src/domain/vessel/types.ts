import type { KnownRelicColor, KnownRelicKind } from '../relic/types'

export type UnlockState = 'unlocked' | 'locked' | 'unknown'

export interface VesselSlot {
  readonly id: string
  readonly kind: KnownRelicKind
  readonly colors: readonly KnownRelicColor[] | 'any'
  readonly unlockState: UnlockState
}

export interface Vessel {
  readonly vesselId: number
  readonly heroEligibility: readonly number[]
  readonly unlockState: UnlockState
  readonly normalSlots: readonly VesselSlot[]
  readonly deepSlots: readonly VesselSlot[]
}

export interface VesselDefinition extends Omit<
  Vessel,
  'unlockState' | 'normalSlots' | 'deepSlots'
> {
  readonly normalSlots: readonly Omit<VesselSlot, 'unlockState'>[]
  readonly deepSlots: readonly Omit<VesselSlot, 'unlockState'>[]
  readonly localizations?: Readonly<Record<string, string>>
  readonly evidence?: readonly string[]
  /** This vessel is granted when its owning hero becomes available. */
  readonly starting?: boolean
  readonly goodsId?: number
  readonly unlockFlagId?: number
}
