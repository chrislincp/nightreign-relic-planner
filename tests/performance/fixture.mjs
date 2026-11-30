import {
  HANDLE,
  STATE_START,
  TABLE_COUNT,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '../../src/domain/save/format.fixture.ts'

const MAX_OWNED_ENTRIES = 3065
const STATE_ENTRIES = 5120
const STATE_BYTES = 80
const EMPTY_STATE_BYTES = 8
const OWNED_BYTES = 14
const STATE_GROWTH = STATE_BYTES - EMPTY_STATE_BYTES

export function benchmarkContainer(count, extraBytes = 0) {
  if (!Number.isInteger(count) || count < 3 || count > MAX_OWNED_ENTRIES) {
    throw new RangeError('Synthetic inventory requires 3 to 3065 owned entries')
  }
  const baseline = makeSyntheticSlot()
  const beforeStateEnd = STATE_START + STATE_ENTRIES * EMPTY_STATE_BYTES + 4 * STATE_GROWTH
  const shift = (count - 4) * STATE_GROWTH
  const stateEnd = beforeStateEnd + shift
  const slot = Buffer.alloc(baseline.length + shift + extraBytes)
  baseline.copy(slot, stateEnd, beforeStateEnd)

  const countOffset = TABLE_COUNT + shift
  const entryStart = countOffset + 4
  slot.writeUInt32LE(count, countOffset)
  slot.fill(0, entryStart, entryStart + MAX_OWNED_ENTRIES * OWNED_BYTES)
  let pos = STATE_START
  for (let index = 0; index < STATE_ENTRIES; index++) {
    if (index >= count) {
      slot.writeUInt32LE(0xffffffff, pos + 4)
      pos += EMPTY_STATE_BYTES
      continue
    }
    const deep = index % 5 >= 3
    const itemId = (deep ? 30000 : 100) + (index % 36)
    const handle = HANDLE + index
    slot.fill(0xff, pos, pos + STATE_BYTES)
    slot.writeUInt32LE(handle, pos)
    slot.writeUInt32LE(0x80000000 + itemId, pos + 4)
    slot.writeUInt32LE(90100 + (index % 64), pos + 16)
    slot.writeUInt32LE(90200 + (index % 32), pos + 20)
    slot.writeUInt32LE(90300 + (index % 16), pos + 24)
    if (deep) slot.writeUInt32LE(99000 + (index % 16), pos + 56)
    pos += STATE_BYTES

    const entry = entryStart + index * OWNED_BYTES
    slot.writeUInt32LE(handle, entry)
    slot.writeUInt32LE(1, entry + 4)
    slot.writeUInt32LE(index + 1, entry + 8)
    slot[entry + 12] = Number(index % 10 === 0)
  }
  if (pos !== stateEnd) throw new Error('Synthetic state table size mismatch')
  return makeSyntheticContainer(slot)
}
