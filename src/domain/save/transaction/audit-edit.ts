import type { Build } from '../../build/types'
import { firstDifference } from '../../integrity/first-difference'
import type { SaveSlot } from '..'
import { openContainer } from '../container'
import { locate } from '../errors'
import { instanceKey, readInventory, readText } from '../inventory'
import { presetNameError } from '../preset-limits'
import { check, TransactionError, type TransactionPatch } from './plan'

const rowSize = 80
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const retainedOnDelete = (offset: number) => offset >= 3 && offset < 40
const emptyByte = (offset: number) => (offset >= 44 && offset < 48 ? 0xff : 0)

function verify(condition: unknown, message: string): asserts condition {
  check(condition, 'verification', message)
}

function originalName(row: Uint8Array) {
  try {
    return readText(row, 4, 36)
  } catch {
    throw new TransactionError('verification', '原始预设名称编码无效。')
  }
}

// Derive the table from the original inventory boundary and declared chunk dimensions.
// Neither the writer's sentinel walk nor its list of changed ranges is used here.
function inspectTable(bytes: Uint8Array, slotId: string) {
  const { tableEnd } = readInventory(bytes, slotId)
  const head = tableEnd + 0x21a
  const v = viewOf(bytes)
  verify(head + 20 <= bytes.length, '配装区头截断。')
  const size = v.getUint32(head + 4, true)
  const heroes = v.getUint16(head + 10, true)
  const local = v.getUint16(head + 12, true)
  const extra = v.getUint16(head + 14, true)
  const count = v.getUint16(head + 16, true)
  verify(
    v.getUint16(head, true) === 194 &&
      v.getUint16(head + 2, true) === 3 &&
      size === 0x2c00 &&
      v.getUint16(head + 8, true) === 3 &&
      heroes === 10 &&
      local === 4 &&
      extra === 70 &&
      count === 100 &&
      v.getUint16(head + 18, true) === 0,
    '独立读取的配装区头不符。',
  )
  const payload = head + 8
  const heroSize = 8 + 28 * local
  const prefixSize = 12 + heroes * heroSize + extra * 28
  const start = payload + Math.ceil(prefixSize / 8) * 8
  const end = start + count * rowSize
  verify(end <= payload + size && payload + size <= bytes.length, '预设表越界。')
  const marker = Array.from(bytes.subarray(head, head + 20))
  verify(locate(bytes, marker) === head && locate(bytes, marker, head + 1) < 0, '配装区头不唯一。')
  const extrasStart = payload + 12 + heroes * heroSize
  for (let i = 0; i < extra; i++)
    verify(v.getUint32(extrasStart + i * 28, true) !== 0, '附加容器表提前结束。')
  verify(v.getUint32(payload + prefixSize, true) === 0, '附加容器表缺少结束项。')

  const selected = new Set<number>()
  const heroIds = new Set<number>()
  for (let i = 0; i < heroes; i++) {
    const p = payload + 12 + i * heroSize
    const hero = bytes[p]
    verify(
      hero >= 1 && hero <= heroes && !heroIds.has(hero) && v.getUint16(p + 2, true) === 0,
      '角色头或选择器保留字段异常。',
    )
    heroIds.add(hero)
    const index = bytes[p + 1]
    if (index === 0xff) continue
    const row = start + index * rowSize
    verify(
      index < count && bytes[row] === 1 && bytes[row + 1] === hero,
      '角色选择器指向无效物理行。',
    )
    selected.add(index)
  }

  let firstFree = -1
  let lastOccupied = -1
  const ranks = new Set<number>()
  for (let i = 0; i < count; i++) {
    const p = start + i * rowSize
    const row = bytes.subarray(p, p + rowSize)
    originalName(row)
    if (row[0] === 0) {
      verify(
        row[3] < count && row.every((b, j) => retainedOnDelete(j) || b === emptyByte(j)),
        '空行含未知字段。',
      )
      if (firstFree < 0) firstFree = i
      continue
    }
    const rank = row[3]
    const time = v.getBigUint64(p + 72, true)
    verify(
      row[0] === 1 &&
        heroIds.has(row[1]) &&
        row[2] === 0 &&
        !ranks.has(rank) &&
        time > 0n &&
        time % 10000n === 0n,
      '占用行头、顺序或时间异常。',
    )
    ranks.add(rank)
    lastOccupied = i
  }
  verify(
    [...ranks].every((rank) => rank < ranks.size),
    '占用行的顺序值不稠密。',
  )
  const interiorHoles = lastOccupied + 1 - ranks.size
  return { start, end, count, firstFree, selected, head, marker, interiorHoles }
}

// Every vacancy has already passed the empty-template and retained-name checks.
// A canonical interior gap carries no evidence of a deleted row. A sole interior
// tombstone is distinguishable by its retained name buffer or historical rank.
function verifyAllocation(interiorHoles: number, old: Uint8Array) {
  verify(
    interiorHoles === 0 || (interiorHoles === 1 && old.some((byte, j) => byte !== emptyByte(j))),
    '新增仅支持连续占用行后的首个空行，或唯一且可辨认的内部删除残留行。',
  )
}

function matchesName(row: Uint8Array, name: string) {
  const v = viewOf(row)
  if (name.length > 18) return false
  for (let i = 0; i < 18; i++) {
    if (v.getUint16(4 + 2 * i, true) !== (i < name.length ? name.charCodeAt(i) : 0)) return false
  }
  return true
}

function matchesLoadout(
  row: Uint8Array,
  slotId: string,
  value: Pick<Build, 'heroId' | 'vesselId' | 'orderedSlotAssignments'>,
) {
  const v = viewOf(row)
  if (
    row[1] !== value.heroId ||
    v.getUint32(44, true) !== value.vesselId ||
    value.orderedSlotAssignments.length !== 6
  )
    return false
  for (let i = 0; i < 6; i++) {
    const handle = v.getUint32(48 + 4 * i, true)
    if ((handle === 0 ? null : instanceKey(slotId, handle)) !== value.orderedSlotAssignments[i])
      return false
  }
  return true
}

/** Verify one transaction step against both packed snapshots. The caller audits
 * the surrounding container and non-target ciphertext with auditBytes. */
export async function auditNativeEdit(
  original: Uint8Array<ArrayBuffer>,
  candidate: Uint8Array<ArrayBuffer>,
  index: number,
  slot: SaveSlot,
  patch: TransactionPatch,
  filetime: bigint,
): Promise<void> {
  verify(
    patch.action === 'add' || patch.action === 'rename' || patch.action === 'delete',
    '此布局未验证该变更操作。',
  )
  const slotId = patch.action === 'add' ? patch.build.slotId : patch.slotId
  verify(
    Number.isInteger(index) &&
      index >= 0 &&
      index < 10 &&
      slotId === slot.slotId &&
      slotId === 'USERDATA_' + String(index).padStart(2, '0'),
    '目标角色槽不符。',
  )
  const a = await (await openContainer(original))(index)
  const b = await (await openContainer(candidate))(index)
  const { start, end, count, firstFree, selected, head, marker, interiorHoles } = inspectTable(
    a,
    slotId,
  )
  verify(
    a.length === b.length &&
      (await firstDifference(a.subarray(0, start), b.subarray(0, start))) === -1 &&
      (await firstDifference(a.subarray(end), b.subarray(end))) === -1,
    '预设表外的角色、容器或其他数据发生变化。',
  )
  verify(locate(b, marker, head + 1) < 0, '候选配装区头不唯一。')
  const target = patch.action === 'add' ? firstFree : patch.recordIndex
  verify(Number.isInteger(target) && target >= 0 && target < count, '目标物理行无效或容量已满。')
  const p = start + target * rowSize
  const old = a.subarray(p, p + rowSize)
  const next = b.subarray(p, p + rowSize)
  if (patch.action === 'add') {
    verify(
      presetNameError(patch.name) === null &&
        matchesName(next, patch.name) &&
        next[0] === 1 &&
        next[1] >= 1 &&
        next[1] <= 10 &&
        next[2] === 0 &&
        next[3] === 0 &&
        viewOf(next).getUint32(40, true) === 0 &&
        matchesLoadout(next, slotId, patch.build) &&
        filetime > 0n &&
        filetime % 10000n === 0n &&
        viewOf(next).getBigUint64(72, true) === filetime,
      '新增行字段、顺序、名称尾部或时间不符。',
    )
  } else {
    verify(
      old[0] === 1 &&
        originalName(old) === patch.expected.name &&
        matchesLoadout(old, slotId, patch.expected),
      '原物理行与变更清单不符。',
    )
    if (patch.action === 'rename') {
      verify(
        matchesName(old, patch.expected.name) &&
          presetNameError(patch.name) === null &&
          matchesName(next, patch.name) &&
          next.every((byte, j) => (j >= 4 && j < 40) || byte === old[j]),
        '改名后的名称、尾部或其余字节不符。',
      )
    } else {
      verify(patch.confirmed === true && !selected.has(target), '删除目标缺少确认或正被角色选中。')
      verify(
        viewOf(old).getUint32(40, true) === 0 &&
          next.every((byte, j) => byte === (retainedOnDelete(j) ? old[j] : emptyByte(j))),
        '删除行未保留原始名称和顺序，或清空字段不符。',
      )
    }
  }

  for (let i = 0; i < count; i++) {
    if (i === target) continue
    const offset = start + i * rowSize
    const row = a.subarray(offset, offset + rowSize)
    let rank = row[3]
    if (row[0] === 1) {
      if (patch.action === 'add') rank++
      if (patch.action === 'delete' && rank > old[3]) rank--
    }
    verify(
      row.every((byte, j) => b[offset + j] === (j === 3 ? rank : byte)),
      '非目标物理行的顺序或其余字节不符。',
    )
  }
  if (patch.action === 'add') verifyAllocation(interiorHoles, old)
}
