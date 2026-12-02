import { describe, expect, it } from 'vitest'
import { parseSave, type ActiveLoadout, type SaveSlot } from '@/domain/save'
import {
  HANDLE,
  PRESET_MARKER,
  TABLE_COUNT,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '@/domain/save/format.fixture'
import { heroUnlock, nativePresetAccess, pendingVesselOptions, vesselAccess } from './access'
import { initialPlanner, vesselOptions } from './planner'

async function snapshot(): Promise<SaveSlot> {
  const {
    slots: [slot],
  } = await parseSave(makeSyntheticContainer())
  return { ...slot, presets: [], activeLoadouts: [] }
}

function equipped(
  slot: SaveSlot,
  heroId: number,
  vesselId: number,
  ...indices: (number | null)[]
): ActiveLoadout {
  return {
    heroId,
    vesselId,
    orderedSlotAssignments: Array.from({ length: 6 }, (_, i) =>
      indices[i] == null ? null : slot.relics[indices[i]!].stableInstanceId,
    ),
  }
}

describe('snapshot evidence for local planning', () => {
  it('reads positive held goods independently of loadouts, resolving the reviewed vessel item IDs', async () => {
    const raw = makeSyntheticSlot()
    const goods = [
      [0xb0000000 + 9601, 1], // Wylder shop vessel
      [0xb0000000 + 9650, 1], // shared grail
      [0xb0000000 + 9920, 1], // expansion vessel
      [0xb0000000 + 9925, 1], // Guardian expansion vessel
      [0xb0000000 + 9660, 1], // shared expansion grail
      [0xb0000000 + 9700, 0], // no quantity
      [0xa0000000 + 9800, 1], // not a goods handle
      [0xb0000000 + 7999, 1], // unrelated goods
    ]
    raw.writeUInt32LE(goods.length + 3, TABLE_COUNT)
    goods.forEach(([handle, amount], i) => {
      const entry = TABLE_COUNT + 4 + i * 14
      raw.writeUInt32LE(handle, entry)
      raw.writeUInt32LE(amount, entry + 4)
    })
    raw[PRESET_MARKER] = 0
    const input = makeSyntheticContainer(raw)
    const original = Buffer.from(input)
    const {
      slots: [slot],
      writeCapability,
    } = await parseSave(input)
    expect(input.equals(original)).toBe(true)
    expect(writeCapability).toBe('read-only')
    expect(slot.ownedVesselIds).toEqual([1001, 1005, 2005, 19000, 19010])
    expect(slot.unlockedVessels).toBeNull()
    expect(slot.activeLoadouts).toBeNull()
    expect(vesselOptions(slot, 1, 1005)).toEqual([1005, 1000, 1001, 19000, 19010])
    expect(vesselAccess(slot, 1, 1001)?.planningEvidence).toBe('owned')
    expect(vesselOptions(slot, 2, 0)).toEqual([2000, 2005, 19000, 19010])
    expect(vesselOptions(slot, 4, 0)).toEqual([])
    expect(pendingVesselOptions(slot, 2)).toEqual([])
    expect(nativePresetAccess(slot).vesselState(2, 2005)).toBe('unknown')
  })

  it('uses a current, correctly filled shared vessel as evidence for the hero, the vessel and the depth slots', async () => {
    const slot = await snapshot()
    slot.activeLoadouts = [equipped(slot, 4, 19010, 0, null, null, 2)]
    expect(heroUnlock(slot, 4)).toBe('unlocked')
    expect(vesselOptions(slot, 4, 19010)).toEqual([19010, 4000])
    expect(vesselAccess(slot, 1, 19010)?.planningEvidence).toBe('equipped')
    expect(vesselAccess(slot, 1, 1000)?.deepSlots.every((s) => s.unlockState === 'unlocked')).toBe(
      true,
    )
    expect(slot.deepUnlockState).toBe('unknown')
  })

  it('requires matching held goods before using a historical preset as planning evidence', async () => {
    const slot = await snapshot()
    slot.activeLoadouts = [equipped(slot, 4, 4000)]
    slot.presets = [{ ...equipped(slot, 4, 19010, 0, null, null, 2), name: 'Past', recordIndex: 0 }]
    slot.ownedVesselIds = [4001]
    expect(heroUnlock(slot, 4)).toBe('unknown')
    expect(vesselOptions(slot, 4, 19010)).toEqual([])
    expect(pendingVesselOptions(slot, 4)).toEqual([
      { vesselId: 4001, held: true, historical: false },
      { vesselId: 19010, held: false, historical: true },
    ])
    expect(vesselAccess(slot, 1, 1000)?.deepSlots[0].unlockState).toBe('unknown')
  })

  it('uses corroborated native presets, including the hero recorded on a shared cup, for planning', async () => {
    const slot = await snapshot()
    slot.presets = [{ ...equipped(slot, 6, 19010, 0, null, null, 2), name: 'Past', recordIndex: 0 }]
    slot.ownedVesselIds = [19010]
    expect(heroUnlock(slot, 6)).toBe('unlocked')
    expect(heroUnlock(slot, 4)).toBe('unknown')
    expect(vesselOptions(slot, 6, 0)).toEqual([6000, 19010])
    expect(nativePresetAccess(slot).heroState(6)).toBe('unknown')
    expect(nativePresetAccess(slot).deepState).toBe('unknown')
    expect(heroUnlock({ ...slot, unlockedHeroes: [1] }, 6)).toBe('locked')
  })

  it('reserves hero-specific remembrance rewards and non-current equipment for planning', async () => {
    const slot = await snapshot()
    for (const [heroId, cup] of [
      [4, 4002],
      [6, 6002],
      [9, 9002],
      [10, 10002],
    ]) {
      slot.ownedVesselIds = [cup]
      expect(heroUnlock(slot, heroId)).toBe('unlocked')
      expect(nativePresetAccess(slot).heroState(heroId)).toBe('unknown')
    }
    slot.ownedVesselIds = []
    slot.planningLoadouts = [equipped(slot, 6, 19010, 0)]
    expect(heroUnlock(slot, 6)).toBe('unlocked')
    expect(nativePresetAccess(slot).heroState(6)).toBe('unknown')
    slot.unlockedHeroes = [10]
    slot.ownedVesselIds = [10006]
    expect(vesselOptions(slot, 10, 0)).toContain(10006)
    expect(nativePresetAccess(slot).vesselState(10, 10006)).toBe('locked')
  })

  it('checks color, kind, unique owned instance, hero eligibility and save slot before trusting current gear', async () => {
    const slot = await snapshot()
    for (const invalid of [
      equipped(slot, 4, 4001, 0), // red in yellow
      equipped(slot, 4, 4000, 2), // deep in normal
      equipped(slot, 4, 19010, 0, 0), // two copies of one handle
      equipped(slot, 4, 1000, 0), // belongs to another hero
      {
        ...equipped(slot, 4, 19010),
        orderedSlotAssignments: [String(HANDLE), null, null, null, null, null],
      },
    ]) {
      expect(heroUnlock({ ...slot, activeLoadouts: [invalid] }, 4)).toBe('unknown')
    }
    slot.relics = slot.relics.map((relic) => ({
      ...relic,
      rawReference: { ...relic.rawReference, slotId: 'OTHER' },
    }))
    slot.activeLoadouts = [equipped(slot, 4, 19010, 0)]
    expect(vesselOptions(slot, 4, 19010)).toEqual([])
  })

  it('preserves explicit locks and initializes a confirmed combination when the starter is locked', async () => {
    const slot = await snapshot()
    slot.activeLoadouts = [equipped(slot, 4, 19010, 0, null, null, 2)]
    slot.ownedVesselIds = [1001, 19010]
    slot.unlockedHeroes = [1]
    slot.unlockedVessels = [1001]
    expect(vesselOptions(slot, 1, 19010)).toEqual([1001])
    expect(vesselOptions(slot, 4, 19010)).toEqual([])
    expect(vesselAccess(slot, 1, 19010)?.planningEvidence).toBe('locked')
    expect(initialPlanner(slot, 'snapshot').build).toMatchObject({ heroId: 1, vesselId: 1001 })
    slot.unlockedVessels = []
    expect(initialPlanner(slot, 'snapshot').build.vesselId).toBe(0)
    const depthLocked = {
      ...slot,
      unlockedHeroes: null,
      unlockedVessels: null,
      deepUnlockState: 'locked' as const,
    }
    expect(
      vesselAccess(depthLocked, 1, 1000)?.deepSlots.every((s) => s.unlockState === 'locked'),
    ).toBe(true)
  })
})
