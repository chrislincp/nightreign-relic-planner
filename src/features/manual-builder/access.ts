import { gameRules, startingHeroIds } from '@/domain/effect/catalog'
import type { ActiveLoadout, SaveSlot } from '@/domain/save'
import { PRESET_ADD_LAYOUT_ID } from '@/domain/save/transaction/profile/add-layout'
import { recordCount } from '@/domain/save/transaction/profile/record-layout'
import { checkSlotEligibility, resolveVessel, vesselSlots } from '@/domain/vessel/eligibility'
import type { UnlockState } from '@/domain/vessel/types'

// These specific goods grant a rite according to the game's item descriptions
// or a published in-game menu comparison. See the per-ID evidence in SAVE_FORMAT.
const nativeWriteGoods = new Set([
  9600, 9601, 9602, 9603, 9604, 9605, 9606, 9607, 9608, 9609, 9610, 9611, 9612, 9613, 9614, 9615,
  9616, 9617, 9618, 9619, 9620, 9621, 9622, 9623, 9650, 9651, 9652, 9700, 9703, 9706, 9709, 9712,
  9715, 9718, 9721, 9800, 9803, 9806, 9809, 9812, 9815, 9818, 9821, 9660, 9920, 9921,
])

// Only rewards earned through the hero's own remembrance establish hero access on their own.
const remembranceHeroes = new Map([
  [4002, 4],
  [6002, 6],
  [9002, 9],
  [10002, 10],
])

type VesselEvidence = 'unknown' | 'locked' | 'progress' | 'equipped' | 'starting' | 'owned'

export function observedLoadouts(slot: SaveSlot) {
  return [...(slot.activeLoadouts ?? []), ...(slot.presets ?? [])].filter((record) =>
    record.orderedSlotAssignments.some((id) => id !== null),
  )
}

/** Planning may use read-only evidence beyond the supported native write profile. */
export function planningAccess(slot: SaveSlot) {
  return snapshotAccess(slot, 'planning')
}

export function nativePresetAccess(slot: SaveSlot) {
  return snapshotAccess(slot, 'native-preset')
}

function snapshotAccess(slot: SaveSlot, purpose: 'planning' | 'native-preset') {
  const planning = purpose === 'planning'
  // The native write profile predates the verified read-only layout for Undertaker's forgotten vessel.
  const supported = (vesselId: number) => planning || vesselId !== 10006
  const availableHeroes = new Set<number>()
  const equippedVessels = new Set<number>()
  const heldVessels = new Set(slot.ownedVesselIds)
  let equippedDepth = false
  const owned = new Map(slot.relics.map((relic) => [relic.stableInstanceId, relic]))
  function observe(
    { heroId, vesselId, orderedSlotAssignments }: ActiveLoadout,
    evidence: 'equipped' | 'selected' | 'hero-only' = 'equipped',
  ) {
    const definition = gameRules.vessels.get(vesselId)
    if (
      !supported(vesselId) ||
      !definition?.heroEligibility.includes(heroId) ||
      (evidence === 'hero-only' && definition.heroEligibility.length !== 1) ||
      (slot.unlockedHeroes && !slot.unlockedHeroes.includes(heroId)) ||
      (slot.unlockedVessels && !slot.unlockedVessels.includes(vesselId)) ||
      orderedSlotAssignments.length !== 6
    )
      return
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
    for (const [index, id] of orderedSlotAssignments.entries()) {
      if (id === null) continue
      const relic = owned.get(id)
      if (!relic || checkSlotEligibility(relic, positions[index], slot.slotId, used) !== 'eligible')
        return
      used.add(id)
    }
    // A verified preset selection can establish the hero even with all six slots empty.
    if (used.size || evidence === 'selected') availableHeroes.add(heroId)
    if (used.size && evidence !== 'hero-only') {
      equippedVessels.add(vesselId)
      if (orderedSlotAssignments.slice(3).some((id) => id !== null)) equippedDepth = true
    }
    return used.size
  }

  const layout = slot.nativePresetLayout
  const writableLayout =
    slot.nativePresetExport === 'edit' &&
    layout?.id === PRESET_ADD_LAYOUT_ID &&
    Array.isArray(layout.rows) &&
    layout.rows.length === recordCount
      ? layout
      : undefined
  const table = writableLayout?.vessels
  const allVessels = table ? [...Object.values(table.byHero).flat(), ...table.extra] : []
  function hasUniqueHeldVessel({ heroId, vesselId }: ActiveLoadout) {
    return (
      table !== undefined &&
      heldVessels.has(vesselId) &&
      (table.byHero[heroId]?.includes(vesselId) || table.extra.includes(vesselId)) &&
      allVessels.indexOf(vesselId) === allVessels.lastIndexOf(vesselId)
    )
  }
  const currentLoadouts = slot.activeLoadouts ?? []
  const currentVesselIds = currentLoadouts.map((row) => row.vesselId)
  for (const active of currentLoadouts) {
    // Every current pointer is relevant, including a conflicting pointer from an ineligible hero.
    if (
      !planning &&
      gameRules.vessels.get(active.vesselId)?.heroEligibility.length === 1 &&
      currentVesselIds.indexOf(active.vesselId) !== currentVesselIds.lastIndexOf(active.vesselId)
    )
      continue
    // The selector addresses a physical row. Its saved assignments supply no current gear evidence.
    const selected = slot.presets?.some(
      (preset) =>
        preset.selected &&
        preset.heroId === active.heroId &&
        preset.vesselId === active.vesselId &&
        (planning || typeof writableLayout?.rows[preset.recordIndex] === 'number'),
    )
    const assigned = observe(active, selected ? 'selected' : 'equipped')
    // An empty current 6006 plus its held good confirms the cup for an independently known hero.
    if (
      !planning &&
      assigned === 0 &&
      active.heroId === 6 &&
      active.vesselId === 6006 &&
      hasUniqueHeldVessel(active)
    )
      equippedVessels.add(active.vesselId)
  }
  if (planning) {
    for (const loadout of slot.planningLoadouts ?? []) observe(loadout)
    for (const preset of slot.presets ?? []) {
      if (heldVessels.has(preset.vesselId)) observe(preset)
    }
    for (const vesselId of heldVessels) {
      const hero = remembranceHeroes.get(vesselId)
      if (
        hero !== undefined &&
        (!slot.unlockedVessels || slot.unlockedVessels.includes(vesselId))
      ) {
        availableHeroes.add(hero)
      }
    }
  } else if (writableLayout && slot.activeLoadouts) {
    // These 28-byte equipment rows are preserved by every native preset transaction.
    for (const row of slot.planningLoadouts ?? []) {
      if (!currentVesselIds.includes(row.vesselId) && hasUniqueHeldVessel(row))
        observe(row, 'hero-only')
    }
  }

  function heroState(heroId: number): UnlockState {
    if (slot.unlockedHeroes) return slot.unlockedHeroes.includes(heroId) ? 'unlocked' : 'locked'
    return startingHeroIds.has(heroId) || availableHeroes.has(heroId) ? 'unlocked' : 'unknown'
  }

  function vesselEvidence(heroId: number, vesselId: number): VesselEvidence {
    const definition = gameRules.vessels.get(vesselId)
    const hero = heroState(heroId)
    if (
      !supported(vesselId) ||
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
      (planning || nativeWriteGoods.has(definition.goodsId)) &&
      heldVessels.has(vesselId)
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
