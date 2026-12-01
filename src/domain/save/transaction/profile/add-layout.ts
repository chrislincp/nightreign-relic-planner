import { check, TransactionError } from '../plan'
import { readText } from '../../inventory'
import { recordArea, recordBytes, recordCount } from './record-layout'

export const PRESET_ADD_LAYOUT_ID = 'pc-steam-c2-v3-100' as const

const emptyRecord = new Uint8Array(recordBytes)
emptyRecord.fill(0xff, 44, 48)

/** Live rows carry their dense rank. Vacant rows have no live rank. */
export type PresetRowState = number | 'empty' | 'tombstone'

export function firstAddRow(rows: readonly PresetRowState[]) {
  check(rows.length === recordCount, 'profile', '未识别完整预设表。')
  const first = rows.findIndex((state) => typeof state !== 'number')
  check(first >= 0, 'request', '当前存档槽已达到 100 条预设容量。')
  let lastLive = rows.length - 1
  while (lastLive >= 0 && typeof rows[lastLive] !== 'number') lastLive--
  if (first < lastLive) {
    check(
      rows[first] === 'tombstone' &&
        rows.slice(first + 1, lastLive + 1).every((state) => typeof state === 'number'),
      'profile',
      '稀疏表仅支持在唯一且有已识别删除残留的内部空行中新增。',
    )
  }
  return first
}

function checkRows(
  data: Uint8Array,
  view: DataView,
  base: number,
  occupied: number,
  heroStart: number,
) {
  const ranks = new Set<number>()
  const rows: PresetRowState[] = []
  for (let index = 0; index < recordCount; index++) {
    const p = base + index * recordBytes
    if (data[p] === 0 && data[p + 1] === 0) {
      // A deleted row retains its former rank and complete name buffer.
      // Neither participates in occupied rank or physical identity checks.
      check(
        data[p + 3] < recordCount &&
          emptyRecord.every((v, i) => (i >= 3 && i < 40) || data[p + i] === v),
        'profile',
        '空预设行不符合已核实的模板。',
      )
      try {
        readText(data, p + 4, 36)
      } catch {
        throw new TransactionError('profile', '空预设行保留的名称编码无效。')
      }
      rows.push(data.subarray(p + 3, p + 40).some((byte) => byte !== 0) ? 'tombstone' : 'empty')
      continue
    }
    const rank = data[p + 3]
    check(
      data[p] === 1 && data[p + 1] >= 1 && data[p + 1] <= 10 && data[p + 2] === 0,
      'profile',
      '预设占用行的行头未知。',
    )
    check(rank < occupied && !ranks.has(rank), 'profile', '预设顺序值未构成稠密排列。')
    ranks.add(rank)
    rows.push(rank)
    const timestamp = view.getBigUint64(p + 72, true)
    check(timestamp > 0n && timestamp % 10_000n === 0n, 'profile', '已有预设的时间字段形态未知。')
  }
  check(ranks.size === occupied, 'profile', '已占用的物理行数与读取结果不符。')
  const selectedRows = new Set<number>()
  for (let i = 0; i < 10; i++) {
    const hero = heroStart + 120 * i
    check(view.getUint16(hero + 2, true) === 0, 'profile', '角色选择器的保留字节未知。')
    const selected = data[hero + 1]
    check(
      selected === 0xff ||
        (selected < recordCount &&
          data[base + selected * recordBytes] === 1 &&
          data[base + selected * recordBytes + 1] === data[hero]),
      'profile',
      '当前预设索引未指向该角色的已占用行。',
    )
    if (selected !== 0xff) selectedRows.add(selected)
  }
  return { rows, selectedRows }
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
  return { ...area, ...checkRows(data, view, area.base, occupied, area.heroStart) }
}
