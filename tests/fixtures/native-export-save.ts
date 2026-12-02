import rules from '../../data/nightreign-1.03.5.json' with { type: 'json' }
import {
  HANDLE,
  makeSyntheticContainer,
  makeSyntheticSlot,
  PRESET_MARKER,
  STATE_START,
  TABLE_COUNT,
} from '../../src/domain/save/format.fixture'
import { makePresetAddSlot } from '../../src/domain/save/preset-add.fixture'

export const NATIVE_SLOT_INDEX = 2
export const NATIVE_VESSEL = 1000
export const NATIVE_EXISTING_NAME = 'Synthetic Wylder'
export const NATIVE_OTHER_HERO_NAME = 'Synthetic Guardian'
export const NATIVE_DUPLICATE_NAME = 'Synthetic Twin'
export const NATIVE_SCHOLAR = { heroId: 9, vesselId: 9000 }
export const NATIVE_SCHOLAR_PRESET_NAME = 'Synthetic Scholar'
export const NATIVE_RELIC_IDS = [100, 101, 109, 30000, 30001, 30009]
export const NATIVE_EQUIPPED = [0, 1, 2, 3, 4, 5]
export const NATIVE_EXISTING = [1, 0, 2, 3, 4, 5]
export const NATIVE_TWIN = [0, 1, 2, 4, 3, 5]
export const NATIVE_REVENANT = { heroId: 6, vesselId: 6002 }
export const NATIVE_REVENANT_RELIC_IDS = [109, 127, 100]
export const NATIVE_REVENANT_PRESET_NAME = 'Past Revenant'

const revenantHeroes = PRESET_MARKER + 0x21a + 20
const revenantVessels = revenantHeroes + 10 * 120
export const NATIVE_REVENANT_HERO_HEADER = revenantHeroes + (NATIVE_REVENANT.heroId - 1) * 120
export const NATIVE_REVENANT_STARTER_ROW = revenantVessels + (NATIVE_REVENANT.heroId - 1) * 7 * 28
export const NATIVE_REVENANT_VESSEL_ROW = NATIVE_REVENANT_STARTER_ROW + 2 * 28
export const NATIVE_REVENANT_ROWS_START = revenantVessels + 70 * 28 + 4

export function revenantSolverSave(withVesselEquipment: boolean) {
  const slot = makePresetAddSlot(1)
  const goods = TABLE_COUNT + 4 + 54 * 14
  slot.writeUInt32LE(5, TABLE_COUNT)
  slot.writeUInt32LE(0xb0000000 + 9617, goods) // Owned Revenant remembrance chalice.
  slot.writeUInt32LE(1, goods + 4)
  for (const [i, itemId] of NATIVE_REVENANT_RELIC_IDS.entries()) {
    const state = STATE_START + 84 * 8 + i * 80
    slot.writeUInt32LE(0x80000000 + itemId, state + 4)
    slot.writeUInt32LE(7001000, state + 16)
  }
  slot.fill(0, revenantVessels + 4, revenantVessels + 28) // Clear Wylder's seeded equipment.
  slot[revenantHeroes + 1] = 0xff // Clear Wylder's selector before reassigning the preset.
  const oldPreset = NATIVE_REVENANT_ROWS_START
  slot[oldPreset + 1] = NATIVE_REVENANT.heroId
  slot.fill(0, oldPreset + 4, oldPreset + 40)
  slot.write(NATIVE_REVENANT_PRESET_NAME, oldPreset + 4, 'utf16le')
  slot.writeUInt32LE(NATIVE_REVENANT.vesselId, oldPreset + 44)
  writeHandles(slot, oldPreset + 48, [null, null, 2, null, null, null])
  // The starter vessel remains active and empty. Only the inactive chalice's equipment differs.
  if (withVesselEquipment) writeHandles(slot, NATIVE_REVENANT_VESSEL_ROW + 4, [0])
  return makeSyntheticContainer(slot)
}

const firstRelic = STATE_START + 84 * 8
const extraStateBytes = 2 * (80 - 8)
const tableCount = TABLE_COUNT + extraStateBytes
const anchor = PRESET_MARKER + extraStateBytes + 0x21a
const heroStart = anchor + 20
const extraStart = heroStart + 10 * 120
const extraVesselCount = 70
export const NATIVE_ROW_BYTES = 80
export const NATIVE_ROWS_START = extraStart + extraVesselCount * 28 + 4

export function nativeRelicHandle(index: number | null) {
  return index === null ? 0 : HANDLE + index
}

function writeHandles(slot: Buffer, start: number, relics: readonly (number | null)[]) {
  for (const [i, index] of relics.entries()) {
    slot.writeUInt32LE(nativeRelicHandle(index), start + 4 * i)
  }
}

export function nativeExportSave(
  presetCount = 2,
  {
    opaqueEmptyRow,
    selectedScholar = false,
  }: { opaqueEmptyRow?: number; selectedScholar?: boolean } = {},
) {
  const totalPresets = presetCount + Number(selectedScholar)
  if (totalPresets > 100) throw new Error('Fixture exceeds the native preset capacity')
  const baseline = makeSyntheticSlot()
  const slot = Buffer.alloc(anchor + 8 + 0x2c00 + 32)
  const fourRelicsEnd = firstRelic + 4 * 80
  baseline.copy(slot, 0, 0, fourRelicsEnd)
  baseline.copy(slot, fourRelicsEnd + 2 * 80, fourRelicsEnd + 2 * 8, PRESET_MARKER)
  baseline.copy(slot, anchor, PRESET_MARKER, PRESET_MARKER + 20)

  for (const [i, itemId] of NATIVE_RELIC_IDS.entries()) {
    const state = firstRelic + i * 80
    const entry = tableCount + 4 + (50 + i) * 14
    const handle = nativeRelicHandle(i)
    slot.fill(0xff, state, state + 80)
    slot.writeUInt32LE(handle, state)
    slot.writeUInt32LE(0x80000000 + itemId, state + 4)
    slot.writeUInt32LE(7001000, state + 16)
    slot.writeUInt32LE(handle, entry)
    slot.writeUInt32LE(1, entry + 4)
    slot.writeUInt32LE(70000 + i, entry + 8)
    slot[entry + 12] = i % 2
  }

  const goodsIds = [9600, 9603]
  slot.writeUInt32LE(NATIVE_RELIC_IDS.length + goodsIds.length, tableCount)
  for (const [i, goodsId] of goodsIds.entries()) {
    const entry = tableCount + 4 + (50 + NATIVE_RELIC_IDS.length + i) * 14
    slot.writeUInt32LE(0xb0000000 + goodsId, entry)
    slot.writeUInt32LE(1, entry + 4)
  }

  const inlineVessels = [NATIVE_VESSEL, 2000, 3000]
  const selectedRows = [0, presetCount > 4 ? 4 : 1]
  if (selectedScholar) selectedRows[NATIVE_SCHOLAR.heroId - 1] = presetCount
  for (let i = 0; i < 10; i++) {
    const hero = heroStart + i * 120
    slot[hero] = i + 1
    slot[hero + 1] = selectedRows[i] ?? 0xff
    slot.writeUInt32LE((i + 1) * 1000, hero + 4)
    if (i < inlineVessels.length) slot.writeUInt32LE(inlineVessels[i], hero + 8)
  }
  writeHandles(slot, heroStart + 12, NATIVE_EQUIPPED)
  writeHandles(slot, heroStart + 120 + 12, [0])

  // Keep the original export profile's vessel rows and fixed preset offset.
  // The later 10006 catalog entry is covered by read-only planning tests.
  const extraVessels = rules.vessels.filter(
    ({ vesselId }) => !inlineVessels.includes(vesselId) && vesselId !== 10006,
  )
  if (extraVessels.length !== extraVesselCount) throw new Error('Unexpected fixture vessel count')
  for (const [i, { vesselId }] of extraVessels.entries()) {
    slot.writeUInt32LE(vesselId, extraStart + i * 28)
  }

  const existing = [
    { name: NATIVE_EXISTING_NAME, hero: 1, vessel: NATIVE_VESSEL, relics: NATIVE_EXISTING },
    { name: NATIVE_OTHER_HERO_NAME, hero: 2, vessel: 2000, relics: [1] },
    { name: NATIVE_DUPLICATE_NAME, hero: 1, vessel: NATIVE_VESSEL, relics: NATIVE_EXISTING },
    { name: NATIVE_DUPLICATE_NAME, hero: 1, vessel: NATIVE_VESSEL, relics: NATIVE_TWIN },
    { name: 'Selected Guardian', hero: 2, vessel: 2000, relics: [0] },
  ]
  if (selectedScholar) {
    // Scholar's active starter vessel in the extra table has six empty slots.
    existing[presetCount] = {
      name: NATIVE_SCHOLAR_PRESET_NAME,
      hero: NATIVE_SCHOLAR.heroId,
      vessel: NATIVE_SCHOLAR.vesselId,
      relics: [],
    }
  }
  for (let i = 0; i < 100; i++) {
    const row = NATIVE_ROWS_START + i * NATIVE_ROW_BYTES
    if (i >= totalPresets) {
      slot.writeUInt32LE(0xffffffff, row + 44)
      continue
    }
    const preset = existing[i] ?? {
      name: `Synthetic #${i}`,
      hero: 1,
      vessel: NATIVE_VESSEL,
      relics: NATIVE_EQUIPPED,
    }
    slot[row] = 1
    slot[row + 1] = preset.hero
    slot[row + 3] = totalPresets - 1 - i
    slot.write(preset.name, row + 4, 'utf16le')
    if (i < 2) slot[row + 40] = 0x73
    slot.writeUInt32LE(preset.vessel, row + 44)
    writeHandles(slot, row + 48, preset.relics)
    slot.writeBigUInt64LE(133_987_654_321_230_000n + BigInt(i) * 10_000n, row + 72)
  }
  if (opaqueEmptyRow !== undefined) {
    slot[NATIVE_ROWS_START + opaqueEmptyRow * NATIVE_ROW_BYTES + 40] = 0x73
  }
  slot.fill(0xb3, NATIVE_ROWS_START + 100 * NATIVE_ROW_BYTES)
  return makeSyntheticContainer(slot)
}
