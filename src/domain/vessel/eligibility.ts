import type { KnownRelicKind, Relic } from '../relic/types'
import type { UnlockState, Vessel, VesselDefinition, VesselSlot } from './types'

export interface VesselAccess {
  readonly heroId: number
  readonly vesselUnlockState: UnlockState
  readonly deepUnlockState: UnlockState
}

export function resolveVessel(definition: VesselDefinition, access: VesselAccess): Vessel {
  const unlockState = definition.heroEligibility.includes(access.heroId)
    ? access.vesselUnlockState
    : 'locked'
  const deepUnlockState =
    unlockState === 'locked' || access.deepUnlockState === 'locked'
      ? 'locked'
      : unlockState === 'unlocked' && access.deepUnlockState === 'unlocked'
        ? 'unlocked'
        : 'unknown'

  return {
    vesselId: definition.vesselId,
    heroEligibility: definition.heroEligibility,
    unlockState,
    normalSlots: definition.normalSlots.map((slot) => ({ ...slot, unlockState })),
    deepSlots: definition.deepSlots.map((slot) => ({ ...slot, unlockState: deepUnlockState })),
  }
}

export function vesselSlots(vessel: Vessel, mode: KnownRelicKind): readonly VesselSlot[] {
  return mode === 'deep' ? [...vessel.normalSlots, ...vessel.deepSlots] : vessel.normalSlots
}

export type SlotEligibility =
  | 'eligible'
  | 'different-save-slot'
  | 'duplicate-instance'
  | 'slot-locked'
  | 'slot-unlock-unknown'
  | 'different-kind'
  | 'kind-unknown'
  | 'different-color'
  | 'color-unknown'

export function checkSlotEligibility(
  relic: Relic,
  slot: VesselSlot,
  saveSlotId: string,
  usedInstanceIds: ReadonlySet<string>,
): SlotEligibility {
  if (relic.rawReference.slotId !== saveSlotId) return 'different-save-slot'
  if (usedInstanceIds.has(relic.stableInstanceId)) return 'duplicate-instance'
  if (slot.unlockState === 'locked') return 'slot-locked'
  if (relic.kind === 'unknown') return 'kind-unknown'
  if (relic.kind !== slot.kind) return 'different-kind'
  if (relic.color === 'unknown') return 'color-unknown'
  if (slot.colors !== 'any' && !slot.colors.includes(relic.color)) return 'different-color'
  return slot.unlockState === 'unknown' ? 'slot-unlock-unknown' : 'eligible'
}
