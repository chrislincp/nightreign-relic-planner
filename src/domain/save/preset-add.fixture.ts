import {
  HANDLE,
  makeSyntheticContainer,
  makeSyntheticSlot,
  PRESET,
  PRESET_MARKER,
  TABLE_COUNT,
} from './format.fixture'

/** Node-only, entirely generated data for the native add layout and browser File uploads. */
export function makePresetAddSlot(occupied = 2) {
  if (!Number.isInteger(occupied) || occupied < 0 || occupied > 100)
    throw new RangeError('occupied')
  const source = makeSyntheticSlot()
  const anchor = PRESET_MARKER + 0x21a
  const heroes = anchor + 20
  const vessels = heroes + 1200
  const rows = vessels + 70 * 28 + 4
  const data = Buffer.alloc(anchor + 8 + 0x2c00 + 32)
  source.copy(data, 0, 0, PRESET_MARKER)
  source.copy(data, anchor, PRESET_MARKER, PRESET - 4)
  data.writeUInt32LE(4, TABLE_COUNT)
  const goods = TABLE_COUNT + 4 + 53 * 14
  data.writeUInt32LE(0xb0000000 + 9602, goods)
  data.writeUInt32LE(1, goods + 4)
  for (let i = 0; i < 10; i++) {
    const header = heroes + i * 120
    data[header + 1] = i < occupied && i < 2 ? i : 0xff
    data.writeUInt32LE((i + 1) * 1000, header + 4)
    data.fill(0, header + 8, header + 120)
    for (let j = 0; j < 4; j++) data.writeUInt32LE(19000 + j, header + 8 + j * 28)
    for (let j = 0; j < 7; j++) data.writeUInt32LE((i + 1) * 1000 + j, vessels + (i * 7 + j) * 28)
  }
  data.writeUInt32LE(HANDLE, vessels + 4)
  data.writeUInt32LE(HANDLE + 2, vessels + 16)
  for (let i = 0; i < 100; i++) {
    const p = rows + i * 80
    if (i >= occupied) {
      data.writeUInt32LE(0xffffffff, p + 44)
      continue
    }
    const hero = 1 + (i % 2)
    data[p] = 1
    data[p + 1] = hero
    data[p + 3] = occupied - i - 1
    data.write('Preset' + (i + 1), p + 4, 'utf16le')
    data.writeUInt32LE(hero * 1000, p + 44)
    data.writeUInt32LE(HANDLE + 1, p + 48)
    data.writeBigUInt64LE(133_987_654_321_230_000n + BigInt(i) * 10_000n, p + 72)
  }
  return data
}

export function makePresetAddContainer(occupied = 2) {
  return makeSyntheticContainer(makePresetAddSlot(occupied))
}
