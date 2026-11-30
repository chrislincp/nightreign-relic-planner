import type { Build } from '@/domain/build/types'
import { gameRules } from '@/domain/effect/catalog'
import type { SaveSlot } from '@/domain/save'
import { heroUnlock, observedLoadouts, vesselAccess } from './access'

export interface Planner {
  build: Build
  locks: number[]
}

export function initialPlanner(slot: SaveSlot, sourceSaveFingerprint: string): Planner {
  const starter = [...gameRules.vessels.values()].find(
    (vessel) =>
      vessel.starting &&
      vessel.heroEligibility.some((hero) => heroUnlock(slot, hero) === 'unlocked'),
  )
  const observed = observedLoadouts(slot)[0]
  return {
    build: {
      slotId: slot.slotId,
      sourceSaveFingerprint,
      heroId: starter?.heroEligibility[0] ?? observed?.heroId ?? 1,
      vesselId: starter?.vesselId ?? observed?.vesselId ?? 0,
      mode: 'normal',
      orderedSlotAssignments: Array<string | null>(6).fill(null),
    },
    locks: [],
  }
}
export function vesselOptions(slot: SaveSlot, heroId: number, currentVesselId: number) {
  const options = new Set(
    [...gameRules.vessels.values()]
      .filter(
        (vessel) =>
          vessel.heroEligibility.includes(heroId) &&
          vesselAccess(slot, heroId, vessel.vesselId)?.unlockState === 'unlocked',
      )
      .map((vessel) => vessel.vesselId),
  )
  observedLoadouts(slot)
    .filter((loadout) => loadout.heroId === heroId)
    .forEach((loadout) => options.add(loadout.vesselId))
  if (currentVesselId) options.add(currentVesselId)
  return [...options].sort((a, b) => a - b)
}
