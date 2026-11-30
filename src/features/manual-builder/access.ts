import { gameRules, startingHeroIds } from '@/domain/effect/catalog'
import type { SaveSlot } from '@/domain/save'
import { resolveVessel } from '@/domain/vessel/eligibility'
import type { UnlockState } from '@/domain/vessel/types'

export function heroUnlock(slot: SaveSlot, heroId: number): UnlockState {
  if (slot.unlockedHeroes) return slot.unlockedHeroes.includes(heroId) ? 'unlocked' : 'locked'
  return startingHeroIds.has(heroId) ? 'unlocked' : 'unknown'
}

export function observedLoadouts(slot: SaveSlot) {
  return [...(slot.activeLoadouts ?? []), ...(slot.presets ?? [])].filter((record) =>
    record.orderedSlotAssignments.some((id) => id !== null),
  )
}

export function vesselAccess(slot: SaveSlot, heroId: number, vesselId: number) {
  const definition = gameRules.vessels.get(vesselId)
  if (!definition) return
  const hero = heroUnlock(slot, heroId)
  const vesselUnlockState: UnlockState =
    hero === 'locked'
      ? 'locked'
      : slot.unlockedVessels
        ? slot.unlockedVessels.includes(vesselId)
          ? 'unlocked'
          : 'locked'
        : hero === 'unlocked' && definition.starting
          ? 'unlocked'
          : 'unknown'
  return resolveVessel(definition, {
    heroId,
    vesselUnlockState,
    deepUnlockState: slot.deepUnlockState,
  })
}
