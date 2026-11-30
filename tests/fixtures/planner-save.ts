import {
  HANDLE,
  PRESET,
  STATE_START,
  TABLE_COUNT,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '../../src/domain/save/format.fixture'

export const FIXTURE_NAME = 'synth-planner-local-only.sl2'
export const PRESET_NAME = 'Local Test'
export const FIXTURE_IDS = [100, 100, 109, 30000, 30000, 30009]
const WYLDER_STARTER_VESSEL_ID = 1000
const OWNED_ENTRY_START = 50
const ENTRY_SIZE = 14
const NAMELESS_STATE_BYTES = 8
const RELIC_STATE_BYTES = 80

export function plannerSave() {
  const baseline = makeSyntheticSlot()
  const firstRelic = STATE_START + 84 * NAMELESS_STATE_BYTES
  const fourRelicsEnd = firstRelic + 4 * RELIC_STATE_BYTES
  const extraStateBytes = 2 * (RELIC_STATE_BYTES - NAMELESS_STATE_BYTES)
  const slot = Buffer.concat([
    baseline.subarray(0, fourRelicsEnd),
    Buffer.alloc(2 * RELIC_STATE_BYTES),
    baseline.subarray(fourRelicsEnd + 2 * NAMELESS_STATE_BYTES),
  ])

  const tableCount = TABLE_COUNT + extraStateBytes
  const active = PRESET - 10 * 120 - 4 + extraStateBytes
  const preset = PRESET + extraStateBytes
  slot.writeUInt32LE(FIXTURE_IDS.length, tableCount)
  slot.writeUInt32LE(WYLDER_STARTER_VESSEL_ID, active + 4)
  slot.writeUInt32LE(WYLDER_STARTER_VESSEL_ID, active + 8)
  slot.fill(0, preset + 4, preset + 40)
  slot.write(PRESET_NAME, preset + 4, 'utf16le')
  slot.writeUInt32LE(WYLDER_STARTER_VESSEL_ID, preset + 44)

  for (const [index, itemId] of FIXTURE_IDS.entries()) {
    const state = firstRelic + index * RELIC_STATE_BYTES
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
    slot.writeUInt32LE(handle, active + 12 + 4 * index)
    slot.writeUInt32LE(handle, preset + 48 + 4 * index)
  }
  return makeSyntheticContainer(slot)
}
