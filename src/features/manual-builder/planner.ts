import type { Build } from '@/domain/build/types'
import { gameRules } from '@/domain/effect/catalog'
import type { SaveSlot } from '@/domain/save'
import { planningAccess } from './access'

export interface Planner {
  build: Build
  locks: number[]
}

export function initialPlanner(slot: SaveSlot, sourceSaveFingerprint: string): Planner {
  const access = planningAccess(slot)
  let heroId = 0
  let vesselId = 0
  for (const definition of gameRules.vessels.values()) {
    const hero = definition.heroEligibility.find(
      (id) => access.vesselState(id, definition.vesselId) === 'unlocked',
    )
    if (hero !== undefined) {
      heroId = hero
      vesselId = definition.vesselId
      break
    }
  }
  return {
    build: {
      slotId: slot.slotId,
      sourceSaveFingerprint,
      heroId,
      vesselId,
      mode: 'normal',
      orderedSlotAssignments: Array<string | null>(6).fill(null),
    },
    locks: [],
  }
}

export function vesselOptions(slot: SaveSlot, heroId: number, currentVesselId: number): number[] {
  const access = planningAccess(slot)
  const ids = [...gameRules.vessels.keys()].filter(
    (id) => access.vesselState(heroId, id) === 'unlocked',
  )
  return ids.sort((a, b) => Number(b === currentVesselId) - Number(a === currentVesselId) || a - b)
}
