import type { PresetPatch } from '../../build/types'
import { firstDifference } from '../../integrity/first-difference'
import type { SaveSlot } from '..'
import { openContainer } from '../container'
import { instanceKey, readInventory } from '../inventory'
import { check } from './plan'

type Add = Extract<PresetPatch, { action: 'add' }>

// Read the actual packed files. This path uses the chunk header's declared counts
// and alignment; it accepts no offsets, name bytes or allow-list from the encoder.
export async function auditAddedRecord(
  original: Uint8Array<ArrayBuffer>,
  candidate: Uint8Array<ArrayBuffer>,
  index: number,
  slot: SaveSlot,
  patch: Add,
  filetime: bigint,
) {
  const a = await (await openContainer(original))(index)
  const b = await (await openContainer(candidate))(index)
  const left = new DataView(a.buffer, a.byteOffset, a.byteLength)
  const right = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const { tableEnd } = readInventory(a, slot.slotId)
  const header = tableEnd + 0x21a
  check(
    a.length === b.length &&
      header + 20 <= a.length &&
      left.getUint16(header, true) === 194 &&
      left.getUint16(header + 2, true) === 3,
    'verification',
    '独立读取未找到固定配装区。',
  )
  const heroCount = left.getUint16(header + 10, true)
  const localVessels = left.getUint16(header + 12, true)
  const extraVessels = left.getUint16(header + 14, true)
  const rowCount = left.getUint16(header + 16, true)
  const payload = header + 8
  const prefix = 12 + heroCount * (8 + localVessels * 28) + extraVessels * 28
  const rows = payload + Math.ceil(prefix / 8) * 8
  const end = payload + left.getUint32(header + 4, true)
  check(
    heroCount === 10 &&
      localVessels === 4 &&
      extraVessels === 70 &&
      rowCount === 100 &&
      end <= a.length &&
      rows + rowCount * 80 <= end,
    'verification',
    '独立读取的预设表边界不符。',
  )
  check(
    (await firstDifference(a.subarray(0, rows), b.subarray(0, rows))) === -1,
    'verification',
    '角色选择器、当前装备或表前数据发生变化。',
  )
  let occupied = 0
  while (occupied < rowCount && a[rows + 80 * occupied] === 1) {
    const p = rows + 80 * occupied
    for (let j = 0; j < 80; j++) {
      check(
        b[p + j] === a[p + j] + (j === 3 ? 1 : 0),
        'verification',
        '已有行的顺序或其余字节不符。',
      )
    }
    occupied++
  }
  check(
    occupied === slot.presets?.length && occupied < rowCount,
    'verification',
    '追加的物理行不符。',
  )
  const p = rows + 80 * occupied
  const { build, name } = patch
  for (let i = 0; i < 80; i++)
    check(
      a[p + i] === (i >= 44 && i < 48 ? 255 : 0),
      'verification',
      '追加前的目标行不是规范空行。',
    )
  check(
    b[p] === 1 &&
      b[p + 1] === build.heroId &&
      b[p + 2] === 0 &&
      b[p + 3] === 0 &&
      right.getUint32(p + 40, true) === 0 &&
      right.getUint32(p + 44, true) === build.vesselId &&
      right.getBigUint64(p + 72, true) === filetime,
    'verification',
    '新增行头、顺序、填充、容器或时间不符。',
  )
  for (let i = 0; i < 18; i++)
    check(
      right.getUint16(p + 4 + 2 * i, true) === (i < name.length ? name.charCodeAt(i) : 0),
      'verification',
      '新增名称或名称尾部不符。',
    )
  for (let i = 0; i < 6; i++) {
    const handle = right.getUint32(p + 48 + 4 * i, true)
    check(
      (handle === 0 ? null : instanceKey(slot.slotId, handle)) === build.orderedSlotAssignments[i],
      'verification',
      '新增行的有序实例引用不符。',
    )
  }
  check(
    (await firstDifference(a.subarray(p + 80), b.subarray(p + 80))) === -1,
    'verification',
    '新增记录后的非目标字节发生变化。',
  )
}
