import { check } from '../plan'
import { recordArea, recordBytes, recordCount } from './record-layout'

export const PRESET_ADD_LAYOUT_ID = 'pc-steam-c2-v3-100' as const

const emptyRecord = new Uint8Array(recordBytes)
emptyRecord.fill(0xff, 44, 48)

function checkRows(
  data: Uint8Array,
  view: DataView,
  base: number,
  occupied: number,
  heroStart: number,
) {
  const ranks = new Set<number>()
  for (let index = 0; index < recordCount; index++) {
    const p = base + index * recordBytes
    if (index >= occupied) {
      check(
        emptyRecord.every((v, i) => data[p + i] === v),
        'profile',
        '空预设行不符合已核实的模板。',
      )
      continue
    }
    const rank = data[p + 3]
    check(
      data[p] === 1 && data[p + 1] >= 1 && data[p + 1] <= 10 && data[p + 2] === 0,
      'profile',
      '预设占用行不连续或行头未知。',
    )
    check(rank < occupied && !ranks.has(rank), 'profile', '预设顺序值未构成稠密排列。')
    ranks.add(rank)
    const timestamp = view.getBigUint64(p + 72, true)
    check(timestamp > 0n && timestamp % 10_000n === 0n, 'profile', '已有预设的时间字段形态未知。')
  }
  for (let i = 0; i < 10; i++) {
    const hero = heroStart + 120 * i
    check(view.getUint16(hero + 2, true) === 0, 'profile', '角色选择器的保留字节未知。')
    const selected = data[hero + 1]
    check(
      selected === 0xff ||
        (selected < occupied && data[base + selected * recordBytes + 1] === data[hero]),
      'profile',
      '当前预设索引未指向该角色的已占用行。',
    )
  }
}

export function inspectAddLayout(data: Uint8Array, tableEnd: number, occupied: number) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const area = recordArea(data, view)
  check(
    area.anchor === tableEnd + 0x21a &&
      area.base === area.heroStart + 120 * 10 + 28 * 70 + 4 &&
      area.anchor + 8 + 0x2c00 <= data.length,
    'profile',
    '配装区与已知定长布局不符。',
  )
  checkRows(data, view, area.base, occupied, area.heroStart)
  return area
}
