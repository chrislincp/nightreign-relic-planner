import { gameRules, startingHeroIds } from '@/domain/effect/catalog'
import type { SaveSlot } from '@/domain/save'
import { checkSlotEligibility, resolveVessel, vesselSlots } from '@/domain/vessel/eligibility'
import type { UnlockState } from '@/domain/vessel/types'

// These specific goods grant a rite according to the game's item descriptions
// or a published in-game menu comparison. See the per-ID evidence in SAVE_FORMAT.
const riteGrantingGoods = new Set([
  9600, 9601, 9602, 9603, 9604, 9605, 9606, 9607, 9608, 9609, 9610, 9611, 9612, 9613, 9614, 9615,
  9616, 9617, 9618, 9619, 9620, 9621, 9622, 9623, 9650, 9651, 9652, 9700, 9703, 9706, 9709, 9712,
  9715, 9718, 9721, 9800, 9803, 9806, 9809, 9812, 9815, 9818, 9821, 9660, 9920, 9921,
])

type VesselEvidence = 'unknown' | 'locked' | 'progress' | 'equipped' | 'starting' | 'owned'

export function observedLoadouts(slot: SaveSlot) {
  return [...(slot.activeLoadouts ?? []), ...(slot.presets ?? [])].filter((record) =>
    record.orderedSlotAssignments.some((id) => id !== null),
  )
}

/** Build the access context once when enumerating vessels for a snapshot. */
export function planningAccess(slot: SaveSlot) {
  const equippedHeroes = new Set<number>()
  const equippedVessels = new Set<number>()
  let equippedDepth = false
  const owned = new Map(slot.relics.map((relic) => [relic.stableInstanceId, relic]))
  for (const { heroId, vesselId, orderedSlotAssignments } of slot.activeLoadouts ?? []) {
    const definition = gameRules.vessels.get(vesselId)
    if (
      !definition?.heroEligibility.includes(heroId) ||
      (slot.unlockedHeroes && !slot.unlockedHeroes.includes(heroId)) ||
      (slot.unlockedVessels && !slot.unlockedVessels.includes(vesselId)) ||
      orderedSlotAssignments.length !== 6
    )
      continue
    // Judge the actual references against the layout, independently of the
    // progress we are trying to infer. An explicit lock still wins.
    const positions = vesselSlots(
      resolveVessel(definition, {
        heroId,
        vesselUnlockState: 'unlocked',
        deepUnlockState: slot.deepUnlockState === 'locked' ? 'locked' : 'unlocked',
      }),
      'deep',
    )
    const used = new Set<string>()
    const valid = orderedSlotAssignments.every((id, index) => {
      if (id === null) return true
      const relic = owned.get(id)
      if (!relic || checkSlotEligibility(relic, positions[index], slot.slotId, used) !== 'eligible')
        return false
      used.add(id)
      return true
    })
    if (valid && used.size > 0) {
      equippedHeroes.add(heroId)
      equippedVessels.add(vesselId)
      if (orderedSlotAssignments.slice(3).some((id) => id !== null)) equippedDepth = true
    }
  }

  function heroState(heroId: number): UnlockState {
    if (slot.unlockedHeroes) return slot.unlockedHeroes.includes(heroId) ? 'unlocked' : 'locked'
    return startingHeroIds.has(heroId) || equippedHeroes.has(heroId) ? 'unlocked' : 'unknown'
  }

  function vesselEvidence(heroId: number, vesselId: number): VesselEvidence {
    const definition = gameRules.vessels.get(vesselId)
    const hero = heroState(heroId)
    if (
      !definition?.heroEligibility.includes(heroId) ||
      hero === 'locked' ||
      (slot.unlockedVessels && !slot.unlockedVessels.includes(vesselId))
    )
      return 'locked'
    if (hero === 'unknown') return 'unknown'
    if (slot.unlockedVessels?.includes(vesselId)) return 'progress'
    if (equippedVessels.has(vesselId)) return 'equipped'
    if (definition.starting) return 'starting'
    if (
      definition.goodsId !== undefined &&
      riteGrantingGoods.has(definition.goodsId) &&
      slot.ownedVesselIds?.includes(vesselId)
    )
      return 'owned'
    return 'unknown'
  }

  function vesselState(heroId: number, vesselId: number): UnlockState {
    const evidence = vesselEvidence(heroId, vesselId)
    return evidence === 'unknown' || evidence === 'locked' ? evidence : 'unlocked'
  }

  const deepState: UnlockState =
    slot.deepUnlockState === 'unknown' && equippedDepth ? 'unlocked' : slot.deepUnlockState
  return { heroState, vesselState, vesselEvidence, deepState }
}

export function heroUnlock(slot: SaveSlot, heroId: number): UnlockState {
  return planningAccess(slot).heroState(heroId)
}

export function vesselAccess(slot: SaveSlot, heroId: number, vesselId: number) {
  const definition = gameRules.vessels.get(vesselId)
  if (!definition) return
  const access = planningAccess(slot)
  return {
    ...resolveVessel(definition, {
      heroId,
      vesselUnlockState: access.vesselState(heroId, vesselId),
      deepUnlockState: access.deepState,
    }),
    planningEvidence: access.vesselEvidence(heroId, vesselId),
  }
}

export function pendingVesselOptions(slot: SaveSlot, heroId: number) {
  const access = planningAccess(slot)
  const heldIds = new Set(slot.ownedVesselIds)
  const historicalIds = new Set(
    observedLoadouts(slot)
      .filter((record) => record.heroId === heroId)
      .map((record) => record.vesselId),
  )
  return [...gameRules.vessels.values()].flatMap(({ vesselId }) => {
    const held = heldIds.has(vesselId)
    const historical = historicalIds.has(vesselId)
    return (held || historical) && access.vesselState(heroId, vesselId) === 'unknown'
      ? [{ vesselId, held, historical }]
      : []
  })
}
