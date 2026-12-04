import {
  HANDLE,
  PRESET,
  PRESET_MARKER,
  STATE_START,
  TABLE_COUNT,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '../../src/domain/save/format.fixture'
import { makePresetAddSlot } from '../../src/domain/save/preset-add.fixture'

export const FIXTURE_NAME = 'synth-planner-local-only.sl2'
export const PRESET_NAME = 'Local Test'
export const FIXTURE_IDS = [100, 100, 109, 30000, 30000, 30009]
export const WYLDER_SECOND_PRESET_NAME = 'Synthetic Wylder'
export const GUARDIAN_PRESET_NAME = 'Synthetic Guardian'
const WYLDER_STARTER_VESSEL_ID = 1000
const GUARDIAN_STARTER_VESSEL_ID = 2000
const REVENANT_HERO_ID = 6
const OWNED_ENTRY_START = 50
const ENTRY_SIZE = 14
const NAMELESS_STATE_BYTES = 8
const RELIC_STATE_BYTES = 80
const FIRST_RELIC = STATE_START + 84 * NAMELESS_STATE_BYTES
const EXTRA_STATE_BYTES = 2 * (RELIC_STATE_BYTES - NAMELESS_STATE_BYTES)
const HERO_RECORD_BYTES = 120
const PRESET_RECORD_BYTES = 80
const ACTIVE_LOADOUT_START = PRESET - 10 * HERO_RECORD_BYTES - 4 + EXTRA_STATE_BYTES
const PRESET_START = PRESET + EXTRA_STATE_BYTES

function makePlannerSlot() {
  const baseline = makeSyntheticSlot()
  const fourRelicsEnd = FIRST_RELIC + 4 * RELIC_STATE_BYTES
  const slot = Buffer.concat([
    baseline.subarray(0, fourRelicsEnd),
    Buffer.alloc(2 * RELIC_STATE_BYTES),
    baseline.subarray(fourRelicsEnd + 2 * NAMELESS_STATE_BYTES),
  ])

  const tableCount = TABLE_COUNT + EXTRA_STATE_BYTES
  slot.writeUInt32LE(FIXTURE_IDS.length, tableCount)
  slot.writeUInt32LE(WYLDER_STARTER_VESSEL_ID, ACTIVE_LOADOUT_START + 4)
  slot.writeUInt32LE(WYLDER_STARTER_VESSEL_ID, ACTIVE_LOADOUT_START + 8)
  slot.fill(0, PRESET_START + 4, PRESET_START + 40)
  slot.write(PRESET_NAME, PRESET_START + 4, 'utf16le')
  slot.writeUInt32LE(WYLDER_STARTER_VESSEL_ID, PRESET_START + 44)

  for (const [index, itemId] of FIXTURE_IDS.entries()) {
    const state = FIRST_RELIC + index * RELIC_STATE_BYTES
    const handle = HANDLE + index
    slot.fill(0xff, state, state + RELIC_STATE_BYTES)
    slot.writeUInt32LE(handle, state)
    slot.writeUInt32LE(0x80000000 + itemId, state + 4)
    slot.writeUInt32LE(index === 2 ? 90125 : 90123, state + 20)
    if (index === 1 || index === 3) slot.writeUInt32LE(90124, state + 60)

    const entry = tableCount + 4 + (OWNED_ENTRY_START + index) * ENTRY_SIZE
    slot.writeUInt32LE(handle, entry)
    slot.writeUInt32LE(1, entry + 4)
    slot.writeUInt32LE(70000 + index, entry + 8)
    slot[entry + 12] = index % 2
    slot.writeUInt32LE(handle, ACTIVE_LOADOUT_START + 12 + 4 * index)
    slot.writeUInt32LE(handle, PRESET_START + 48 + 4 * index)
  }
  return slot
}

function addHeldVesselGoods(slot: Buffer, goodsIds: number[]) {
  const tableCount = TABLE_COUNT + EXTRA_STATE_BYTES
  slot.writeUInt32LE(FIXTURE_IDS.length + goodsIds.length, tableCount)
  for (const [index, goodsId] of goodsIds.entries()) {
    const entry = tableCount + 4 + (OWNED_ENTRY_START + FIXTURE_IDS.length + index) * ENTRY_SIZE
    slot.writeUInt32LE(0xb0000000 + goodsId, entry)
    slot.writeUInt32LE(1, entry + 4)
  }
}

export function plannerSave() {
  return makeSyntheticContainer(makePlannerSlot())
}

export function plannerEffectsSave() {
  const slot = makePlannerSlot()
  const ordinaryRelic = FIRST_RELIC + 2 * RELIC_STATE_BYTES
  const deepRelic = FIRST_RELIC + 3 * RELIC_STATE_BYTES
  slot.writeUInt32LE(7001000, ordinaryRelic + 16)
  slot.writeUInt32LE(7122700, ordinaryRelic + 24)
  slot.writeUInt32LE(6001400, deepRelic + 16)
  slot.writeUInt32LE(7000002, deepRelic + 24)
  slot.writeUInt32LE(6820000, deepRelic + 56)
  return makeSyntheticContainer(slot)
}

export function plannerCleanupSave({ name = '合成清理甲', malformed = false } = {}) {
  const addTemplate = makePresetAddSlot(1)
  const inventoryEnd = PRESET_MARKER + EXTRA_STATE_BYTES
  const firstVessel = inventoryEnd + 0x21a + 20 + 10 * HERO_RECORD_BYTES
  const firstPreset = firstVessel + 70 * 28 + 4
  function cleanupSlot(slotName: string) {
    // Use the six generated holdings with the writable profile's fixed-length tail.
    const slot = Buffer.concat([
      makePlannerSlot().subarray(0, inventoryEnd),
      addTemplate.subarray(PRESET_MARKER),
    ])
    const tableCount = TABLE_COUNT + EXTRA_STATE_BYTES
    const nameOffset = tableCount - 0x5b8
    slot.fill(0, nameOffset, nameOffset + 32)
    slot.write(slotName, nameOffset, 'utf16le')
    slot.fill(0, firstVessel + 4, firstVessel + 28)
    slot.writeUInt32LE(HANDLE, firstVessel + 4)
    slot.writeUInt32LE(HANDLE + 4, firstVessel + 12)
    slot.writeUInt32LE(HANDLE, firstPreset + 48)
    slot.writeUInt32LE(HANDLE + 4, firstPreset + 56)

    const inventory = [
      [100, [7_000_700]],
      [100, [7_000_700]],
      [101, [7_000_700, 7_001_000]],
      [100, [7_001_000]],
      [109, [7_001_000]],
      [109, [malformed ? 99_999_999 : 7_001_000]],
    ] as const
    for (const [index, [itemId, effects]] of inventory.entries()) {
      const state = FIRST_RELIC + index * RELIC_STATE_BYTES
      const entry = tableCount + 4 + (OWNED_ENTRY_START + index) * ENTRY_SIZE
      slot.writeUInt32LE(0x80000000 + itemId, state + 4)
      slot.fill(0xff, state + 16, state + 28)
      slot.fill(0xff, state + 56, state + 68)
      effects.forEach((effect, position) => slot.writeUInt32LE(effect, state + 16 + 4 * position))
      slot[entry + 12] = 0
    }
    if (malformed) slot.writeUInt32LE(inventory.length - 1, tableCount)
    return slot
  }

  return makeSyntheticContainer(cleanupSlot(name), cleanupSlot('合成清理乙'))
}

export function plannerBalancersSave() {
  const slot = makePlannerSlot()
  // Spare red, blue, and yellow relics make each search constraint observable.
  const itemIds = [100, 118, 2070, 101, 109, 119]
  for (const [index, itemId] of itemIds.entries()) {
    slot.writeUInt32LE(0x80000000 + itemId, FIRST_RELIC + index * RELIC_STATE_BYTES + 4)
  }
  slot.writeUInt32LE(7_001_000, FIRST_RELIC + RELIC_STATE_BYTES + 16)
  slot.writeUInt32LE(1002, ACTIVE_LOADOUT_START + 4)
  slot.writeUInt32LE(1002, ACTIVE_LOADOUT_START + 8)
  slot.writeUInt32LE(1002, PRESET_START + 44)
  // Only the three normal slots are occupied on this vessel.
  slot.fill(0, ACTIVE_LOADOUT_START + 24, ACTIVE_LOADOUT_START + 36)
  slot.fill(0, PRESET_START + 60, PRESET_START + 72)
  return makeSyntheticContainer(slot)
}

export function plannerVesselEvidenceSave() {
  const slot = makePlannerSlot()
  const historicalVesselId = 1003
  // The inventory contains Wylder's remembrance and two DLC vessels, the shared red vessel,
  // and Guardian's DLC vessel. Wylder's historical soot-covered vessel is not held.
  addHeldVesselGoods(slot, [9602, 9660, 9920, 9921, 9925])
  // Register a secondary vessel with a preset but leave the equipped vessel at its starter ID.
  slot.writeUInt32LE(historicalVesselId, ACTIVE_LOADOUT_START + 36)
  slot.writeUInt32LE(historicalVesselId, PRESET_START + 44)
  slot.writeUInt32LE(HANDLE + 2, PRESET_START + 48)
  slot.fill(0, PRESET_START + 52, PRESET_START + 72)
  return makeSyntheticContainer(slot)
}

export function plannerRevenantVesselSave(evidence: 'remembrance' | 'shop-and-preset') {
  const slot = makePlannerSlot()
  for (let index = 0; index < 10; index++) {
    const equipment = ACTIVE_LOADOUT_START + index * HERO_RECORD_BYTES
    slot.fill(0, equipment + 12, equipment + 36)
  }
  slot.fill(0, PRESET_START, PRESET_START + PRESET_RECORD_BYTES)
  if (evidence === 'remembrance') {
    // A blue, green and red relic fit the blue, green and wildcard slots.
    slot.writeUInt32LE(0x80000000 + 127, FIRST_RELIC + 4)
    addHeldVesselGoods(slot, [9617, 9660])
  } else {
    // Two red relics and one green relic fit the shop vessel's native preset.
    slot.writeUInt32LE(0x80000000 + 127, FIRST_RELIC + 2 * RELIC_STATE_BYTES + 4)
    const revenantEquipment = ACTIVE_LOADOUT_START + (REVENANT_HERO_ID - 1) * HERO_RECORD_BYTES
    slot.writeUInt32LE(6001, revenantEquipment + 36)
    slot[PRESET_START + 1] = REVENANT_HERO_ID
    slot.write(PRESET_NAME, PRESET_START + 4, 'utf16le')
    slot.writeUInt32LE(6001, PRESET_START + 44)
    slot.writeUInt32LE(HANDLE, PRESET_START + 48)
    slot.writeUInt32LE(HANDLE + 1, PRESET_START + 52)
    slot.writeUInt32LE(HANDLE + 2, PRESET_START + 56)
    addHeldVesselGoods(slot, [9616, 9660])
  }
  return makeSyntheticContainer(slot)
}

export function plannerPresetsSave() {
  const slot = makePlannerSlot()
  const guardian = ACTIVE_LOADOUT_START + HERO_RECORD_BYTES
  slot.writeUInt32LE(GUARDIAN_STARTER_VESSEL_ID, guardian + 4)
  slot.writeUInt32LE(GUARDIAN_STARTER_VESSEL_ID, guardian + 8)
  for (let index = 2; index < 10; index++) {
    slot.writeUInt32LE(0, ACTIVE_LOADOUT_START + index * HERO_RECORD_BYTES + 12)
  }

  const presets = [
    { hero: 2, name: GUARDIAN_PRESET_NAME, vessel: GUARDIAN_STARTER_VESSEL_ID },
    { hero: 1, name: WYLDER_SECOND_PRESET_NAME, vessel: WYLDER_STARTER_VESSEL_ID },
  ]
  for (const [index, { hero, name, vessel }] of presets.entries()) {
    const record = PRESET_START + (index + 1) * PRESET_RECORD_BYTES
    slot[record + 1] = hero
    slot.write(name, record + 4, 'utf16le')
    slot.writeUInt32LE(vessel, record + 44)
    slot.writeUInt32LE(HANDLE, record + 48)
  }

  return makeSyntheticContainer(slot)
}
