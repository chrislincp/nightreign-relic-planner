import { describe, expect, it } from 'vitest'
import { parseSave, type ActiveLoadout, type SaveSlot } from '@/domain/save'
import {
  HANDLE,
  PRESET_MARKER,
  TABLE_COUNT,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '@/domain/save/format.fixture'
import { makePresetAddSlot } from '@/domain/save/preset-add.fixture'
import {
  heroUnlock,
  nativePresetAccess,
  pendingVesselOptions,
  planningAccess,
  vesselAccess,
} from './access'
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

async function emptyDuchessSnapshot(
  currentVesselId: number,
  history?: { heroId: number; vesselId: number; selected: boolean; deepRelic?: boolean },
): Promise<SaveSlot> {
  const raw = makePresetAddSlot(history ? 1 : 0)
  const heroes = PRESET_MARKER + 0x21a + 20
  const vessels = heroes + 10 * 120
  const firstPreset = vessels + 70 * 28 + 4
  raw[heroes + 1] = 0xff // Clear the fixture's Wylder selector.
  raw.fill(0, vessels + 4, vessels + 28) // Remove the fixture's Wylder assignments.
  raw.writeUInt32LE(currentVesselId, heroes + 3 * 120 + 4)
  if (history) {
    raw[firstPreset + 1] = history.heroId
    raw.writeUInt32LE(history.vesselId, firstPreset + 44)
    raw.fill(0, firstPreset + 48, firstPreset + 72)
    if (history.deepRelic) raw.writeUInt32LE(HANDLE + 2, firstPreset + 60)
    if (history.selected) raw[heroes + (history.heroId - 1) * 120 + 1] = 0
  }

  const [slot] = (await parseSave(makeSyntheticContainer(raw))).slots
  expect(slot.ownedVesselIds).toEqual([1002]) // The only held vessel belongs to Wylder.
  expect(
    slot.activeLoadouts?.every((row) => row.orderedSlotAssignments.every((id) => id === null)),
  ).toBe(true)
  expect(slot.activeLoadouts?.find((row) => row.heroId === 4)).toEqual(
    equipped(slot, 4, currentVesselId),
  )
  expect(slot.planningLoadouts).toEqual([])
  expect(slot.presets).toEqual(
    history
      ? [
          {
            ...equipped(
              slot,
              history.heroId,
              history.vesselId,
              null,
              null,
              null,
              history.deepRelic ? 2 : null,
            ),
            name: 'Preset1',
            recordIndex: 0,
            ...(history.selected && { selected: true }),
          },
        ]
      : [],
  )
  return slot
}

describe('ROSTER-EMPTY selected native preset evidence', () => {
  it.each([
    { vesselId: 4000, deepRelic: false },
    { vesselId: 4000, deepRelic: true },
    { vesselId: 4001, deepRelic: false },
  ])(
    'confirms Duchess with vessel $vesselId and saved depth relic $deepRelic',
    async ({ vesselId, deepRelic }) => {
      const slot = await emptyDuchessSnapshot(vesselId, {
        heroId: 4,
        vesselId,
        selected: true,
        deepRelic,
      })
      const planning = planningAccess(slot)
      expect(planning.heroState(4)).toBe('unlocked')
      expect(planning.heroState(6)).toBe('unknown')
      expect(planning.vesselEvidence(4, 4000)).toBe('starting')
      expect(vesselOptions(slot, 4, vesselId)).toEqual([4000])
      expect(planning.deepState).toBe('unknown')

      const native = nativePresetAccess(slot)
      expect(native.heroState(4)).toBe('unlocked')
      expect(native.heroState(6)).toBe('unknown')
      expect(native.vesselEvidence(4, 4000)).toBe('starting')
      expect(native.vesselState(4, 4001)).toBe('unknown')
      expect(native.deepState).toBe('unknown')
    },
  )

  it.each([
    { reason: 'default empty rows', currentVesselId: 4000 },
    {
      reason: 'an unselected preset',
      currentVesselId: 4000,
      history: { heroId: 4, vesselId: 4000, selected: false },
    },
    {
      reason: 'a selected preset for a different vessel',
      currentVesselId: 4000,
      history: { heroId: 4, vesselId: 4001, selected: true },
    },
    {
      reason: 'another hero’s selected preset for the same shared vessel',
      currentVesselId: 19000,
      history: { heroId: 6, vesselId: 19000, selected: true },
    },
  ])('keeps Duchess unknown with $reason', async ({ currentVesselId, history }) => {
    const slot = await emptyDuchessSnapshot(currentVesselId, history)
    expect(planningAccess(slot).heroState(4)).toBe('unknown')
    expect(nativePresetAccess(slot).heroState(4)).toBe('unknown')
    expect(vesselOptions(slot, 4, currentVesselId)).toEqual([])
  })

  it.each([
    ['planning', planningAccess],
    ['native export', nativePresetAccess],
  ] as const)('honors explicit locks in %s', async (_purpose, access) => {
    const slot = await emptyDuchessSnapshot(4000, { heroId: 4, vesselId: 4000, selected: true })
    const heroLocked = access({ ...slot, unlockedHeroes: [1] })
    expect(heroLocked.heroState(4)).toBe('locked')
    expect(heroLocked.vesselState(4, 4000)).toBe('locked')

    const vesselLocked = access({ ...slot, unlockedVessels: [1000] })
    expect(vesselLocked.heroState(4)).toBe('unknown')
    expect(vesselLocked.vesselState(4, 4000)).toBe('locked')

    const depthLocked = access({ ...slot, deepUnlockState: 'locked' })
    expect(depthLocked.heroState(4)).toBe('unlocked')
    expect(depthLocked.deepState).toBe('locked')
  })

  it('requires an editable layout and a live physical row for native selection evidence', async () => {
    const slot = await emptyDuchessSnapshot(4000, { heroId: 4, vesselId: 4000, selected: true })
    const layout = slot.nativePresetLayout!
    for (const candidate of [
      { ...slot, nativePresetExport: undefined },
      { ...slot, nativePresetLayout: undefined },
      { ...slot, nativePresetLayout: { ...layout, rows: layout.rows.slice(0, 1) } },
      { ...slot, presets: slot.presets!.map((row) => ({ ...row, recordIndex: 1 })) },
    ]) {
      expect(nativePresetAccess(candidate).heroState(4)).toBe('unknown')
    }
  })
})

describe('native hero evidence from a held vessel and its equipment row', () => {
  async function revenantSlot(): Promise<SaveSlot> {
    const [slot] = (await parseSave(makeSyntheticContainer(makePresetAddSlot(0)))).slots
    return {
      ...slot,
      activeLoadouts: [equipped(slot, 6, 6000)],
      ownedVesselIds: [6005],
      planningLoadouts: [equipped(slot, 6, 6005, 0, null, null, 2)],
    }
  }

  it('confirms only Revenant from either unique location of the source cup', async () => {
    const slot = await revenantSlot()
    const layout = slot.nativePresetLayout!
    const { byHero, extra } = layout.vessels
    for (const vessels of [
      layout.vessels,
      { byHero: { ...byHero, 6: [6005] }, extra: extra.filter((id) => id !== 6005) },
    ]) {
      const access = nativePresetAccess({ ...slot, nativePresetLayout: { ...layout, vessels } })
      expect(access.heroState(6)).toBe('unlocked')
      expect(access.heroState(4)).toBe('unknown')
      expect(access.vesselEvidence(6, 6000)).toBe('starting')
      expect(access.vesselEvidence(6, 6005)).toBe('unknown')
      expect(access.deepState).toBe('unknown')
    }
  })

  it('requires a writable layout, matching held goods, and a unique and attributable equipment row', async () => {
    const slot = await revenantSlot()
    const layout = slot.nativePresetLayout!
    const { byHero, extra } = layout.vessels
    const [equipment] = slot.planningLoadouts!
    const withoutCup = extra.filter((id) => id !== 6005)
    const withVessels = (locals: typeof byHero, extras: number[]) => ({
      nativePresetLayout: { ...layout, vessels: { byHero: locals, extra: extras } },
    })
    for (const [reason, overrides] of [
      ['read-only', { nativePresetExport: undefined }],
      ['unknown layout', { nativePresetLayout: undefined }],
      ['partial layout', { nativePresetLayout: { ...layout, rows: layout.rows.slice(0, 1) } }],
      [
        'held remembrance and shop cups alone',
        { planningLoadouts: [], ownedVesselIds: [6001, 6002] },
      ],
      ['equipment alone', { ownedVesselIds: undefined }],
      ['different held cup', { ownedVesselIds: [6002] }],
      ['local and extra duplicates', withVessels({ ...byHero, 6: [6005] }, extra)],
      ['duplicate under another hero', withVessels({ ...byHero, 4: [6005] }, extra)],
      ['two local owners', withVessels({ ...byHero, 4: [6005], 6: [6005] }, withoutCup)],
      ['only in another hero’s table', withVessels({ ...byHero, 4: [6005] }, withoutCup)],
      ['no source location', withVessels(byHero, withoutCup)],
      ['wrong owner', { planningLoadouts: [{ ...equipment, heroId: 4 }] }],
      ['explicit source vessel lock', { unlockedVessels: [6000] }],
      ['explicit depth lock with depth gear', { deepUnlockState: 'locked' }],
    ] satisfies [string, Partial<SaveSlot>][]) {
      const access = nativePresetAccess({ ...slot, ...overrides })
      expect(access.heroState(6), reason).toBe('unknown')
      expect(access.heroState(4), reason).toBe('unknown')
    }
    const locked = nativePresetAccess({ ...slot, unlockedHeroes: [1] })
    expect(locked.heroState(6)).toBe('locked')
  })

  it('requires every assignment in a nonempty six-slot row to pass the existing checks', async () => {
    const slot = await revenantSlot()
    const [equipment] = slot.planningLoadouts!
    const [normal, second, deep] = slot.relics.map((relic) => relic.stableInstanceId)
    for (const [reason, orderedSlotAssignments] of [
      ['empty', Array(6).fill(null)],
      ['short', [normal]],
      ['unowned', [normal, 'absent', null, null, null, null]],
      ['duplicate', [normal, normal, null, null, null, null]],
      ['wrong color', [normal, null, second, null, null, null]],
      ['wrong kind', [normal, deep, null, null, null, null]],
    ] satisfies [string, (string | null)[]][]) {
      const planningLoadouts = [{ ...equipment, orderedSlotAssignments }]
      expect(nativePresetAccess({ ...slot, planningLoadouts }).heroState(6), reason).toBe('unknown')
    }
    const relics = slot.relics.map((r) => ({
      ...r,
      rawReference: { ...r.rawReference, slotId: 'other' },
    }))
    expect(nativePresetAccess({ ...slot, relics }).heroState(6)).toBe('unknown')
  })

  it('excludes even valid held shared and 10006 equipment from native hero evidence', async () => {
    const slot = await revenantSlot()
    for (const row of [equipped(slot, 6, 19010, 0), equipped(slot, 10, 10006, null, null, 0)]) {
      const layout = slot.nativePresetLayout!
      const access = nativePresetAccess({
        ...slot,
        ownedVesselIds: [row.vesselId],
        nativePresetLayout: {
          ...layout,
          vessels: {
            ...layout.vessels,
            extra: [...new Set([...layout.vessels.extra, row.vesselId])],
          },
        },
        planningLoadouts: [row],
      })
      expect(access.heroState(row.heroId)).toBe('unknown')
      expect(access.vesselState(10, 10006)).toBe('locked')
    }
  })

  it('recognizes an empty current 6006 only with independent hero, goods and layout evidence', async () => {
    const slot = await revenantSlot()
    slot.ownedVesselIds = [6005, 6006]
    slot.activeLoadouts = [equipped(slot, 6, 6006)]
    const access = nativePresetAccess(slot)
    expect(access.heroState(6)).toBe('unlocked')
    expect(access.vesselState(6, 6006)).toBe('unlocked')
    expect(access.vesselState(6, 6005)).toBe('unknown')
    expect(access.vesselState(10, 10006)).toBe('locked')
    expect(access.deepState).toBe('unknown')

    const layout = slot.nativePresetLayout!
    const { byHero, extra } = layout.vessels
    for (const [reason, overrides] of [
      ['other current cup', { activeLoadouts: [equipped(slot, 6, 6005)] }],
      ['another hero', { activeLoadouts: [equipped(slot, 4, 6006)] }],
      ['no independent hero evidence', { planningLoadouts: [] }],
      ['missing goods', { ownedVesselIds: [6005] }],
      ['read-only layout', { nativePresetExport: undefined }],
      ['unknown layout', { nativePresetLayout: undefined }],
      [
        'globally duplicated 6006',
        { nativePresetLayout: { ...layout, vessels: { byHero: { ...byHero, 4: [6006] }, extra } } },
      ],
      [
        'malformed empty row',
        { activeLoadouts: [{ heroId: 6, vesselId: 6006, orderedSlotAssignments: [null] }] },
      ],
      ['invalid nonempty row', { activeLoadouts: [equipped(slot, 6, 6006, 0)] }],
    ] satisfies [string, Partial<SaveSlot>][]) {
      expect(nativePresetAccess({ ...slot, ...overrides }).vesselState(6, 6006), reason).toBe(
        'unknown',
      )
    }
    expect(nativePresetAccess({ ...slot, unlockedHeroes: [1] }).vesselState(6, 6006)).toBe('locked')
    expect(nativePresetAccess({ ...slot, unlockedVessels: [6005] }).vesselState(6, 6006)).toBe(
      'locked',
    )
    const depthLocked = nativePresetAccess({
      ...slot,
      unlockedHeroes: [6],
      deepUnlockState: 'locked',
    })
    expect(depthLocked.vesselState(6, 6006)).toBe('unlocked')
    expect(depthLocked.deepState).toBe('locked')
  })
})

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
