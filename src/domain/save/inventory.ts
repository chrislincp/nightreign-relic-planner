import { vessels } from '../../../data/nightreign-1.03.5.json'
import { classifyRelic } from '../relic/classify'
import { requireSave, SaveError } from './errors'

export interface ParsedRelic extends ReturnType<typeof classifyRelic> {
  stableInstanceId: string
  itemId: number
  positiveEffects: number[]
  negativeEffects: number[]
  effectSlots: { positive: number | null; negative: number | null }[]
  unclassifiedWords: number[]
  acquisitionId: number
  favorite: boolean
  rawReference: { slotId: string; handle: number; stateIndex: number; entryIndex: number }
}

const STATE_COUNT = 5120
const ENTRY_COUNT = 3065
const NO_EFFECT = 0xffffffff
const vesselByGoodsId = new Map(vessels.map(({ goodsId, vesselId }) => [goodsId, vesselId]))

export function instanceKey(slotId: string, handle: number) {
  return slotId + '/' + handle.toString(16).padStart(8, '0')
}

export function readText(bytes: Uint8Array, offset: number, size: number) {
  const field = bytes.subarray(offset, offset + size)
  let end = 0
  while (end < size && (field[end] !== 0 || field[end + 1] !== 0)) end += 2
  return new TextDecoder('utf-16le', { fatal: true }).decode(field.subarray(0, end))
}

export function readInventory(bytes: Uint8Array, slotId: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u32 = (p: number) => view.getUint32(p, true)
  const states = new Map<number, { offset: number; index: number }>()
  let cursor = 0x14
  for (let index = 0; index < STATE_COUNT; index++) {
    requireSave(cursor + 8 <= bytes.length, 'inventory', '物品状态表截断。')
    const handle = u32(cursor)
    let size = 8
    switch (handle >>> 28) {
      case 0:
        requireSave(handle === 0, 'inventory', '未识别的状态引用。')
        break
      case 8:
        size = 88
        break
      case 9:
        size = 16
        break
      case 12:
        requireSave(!states.has(handle), 'inventory', '物品状态表含重复的遗物实例。')
        states.set(handle, { offset: cursor, index })
        size = 80
        break
      default:
        throw new SaveError('unsupported', '未知的物品记录类型。')
    }
    cursor += size
  }
  const nameOffset = cursor + 0x94
  const countOffset = nameOffset + 0x5b8
  const tableStart = countOffset + 4
  const tableEnd = tableStart + ENTRY_COUNT * 14
  requireSave(tableEnd <= bytes.length, 'inventory', '持有物品表截断。')
  const name = readText(bytes, nameOffset, 32)
  const relics: ParsedRelic[] = []
  const ownedVessels = new Set<number>()
  const seen = new Set<number>()
  let count = 0
  for (let index = 0; index < ENTRY_COUNT; index++) {
    const p = tableStart + index * 14
    const handle = u32(p)
    if (handle === 0) continue
    count++
    if (handle >>> 28 === 0xb && u32(p + 4) > 0) {
      const vesselId = vesselByGoodsId.get(handle & 0xffffff)
      if (vesselId !== undefined) ownedVessels.add(vesselId)
    }
    if (handle >>> 28 !== 12) continue
    const state = states.get(handle)
    requireSave(
      state && !seen.has(handle) && u32(p + 4) === 1,
      'inventory',
      '遗物持有引用缺失、重复或数量异常。',
    )
    seen.add(handle)
    requireSave(bytes[p + 12]! <= 1, 'inventory', '遗物收藏标志无效。')
    const itemId = u32(state.offset + 4) & 0xffffff
    const effectSlots = [0, 1, 2].map((i) => {
      const effect = u32(state.offset + 16 + 4 * i)
      const curse = u32(state.offset + 56 + 4 * i)
      return {
        positive: effect === NO_EFFECT ? null : effect,
        negative: curse === NO_EFFECT ? null : curse,
      }
    })
    relics.push({
      ...classifyRelic(itemId),
      itemId,
      stableInstanceId: instanceKey(slotId, handle),
      positiveEffects: effectSlots.flatMap((e) => (e.positive === null ? [] : [e.positive])),
      negativeEffects: effectSlots.flatMap((e) => (e.negative === null ? [] : [e.negative])),
      effectSlots,
      unclassifiedWords: [u32(state.offset + 28), u32(state.offset + 68)],
      acquisitionId: u32(p + 8),
      favorite: bytes[p + 12] === 1,
      rawReference: { slotId, handle, stateIndex: state.index, entryIndex: index },
    })
  }
  const headerCount = u32(countOffset)
  const countMismatch = count === headerCount ? undefined : { scanned: count, header: headerCount }
  return {
    name,
    relics,
    tableEnd,
    ownedVesselIds: [...ownedVessels].sort((a, b) => a - b),
    countMismatch,
  }
}
