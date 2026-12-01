import type { PresetPatch } from '../../../build/types'
import type { SaveDocument } from '../..'
import { instanceKey, readInventory } from '../../inventory'
import { readLoadouts } from '../../loadouts'
import type { FieldRange } from '../audit'
import { check, planPatches, samePreset } from '../plan'
import { encodeName, nameBytes, recordArea, recordBytes, recordCount } from './record-layout'

type Add = Extract<PresetPatch, { action: 'add' }>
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
    const selected = data[hero + 1]
    check(
      selected === 0xff ||
        (selected < occupied && data[base + selected * recordBytes + 1] === data[hero]),
      'profile',
      '当前预设索引未指向该角色的已占用行。',
    )
  }
}

/** Research encoder for one append to the original, normalized character entry.
 * A trusted caller supplies the FILETIME. This does not select a version or authorize export. */
export function planAddFields(
  content: Uint8Array,
  document: SaveDocument,
  patch: Add,
  filetime: bigint,
) {
  check(patch?.action === 'add', 'request', '此编码器仅处理单条新增。')
  check(
    typeof filetime === 'bigint' &&
      filetime > 0n &&
      filetime <= 0xffffffffffffffffn &&
      filetime % 10_000n === 0n,
    'request',
    '预设时间必须是整毫秒的有效 FILETIME。',
  )
  const plan = planPatches(document, { sourceHash: document.sourceHash, patches: [patch] })
  const slotId = patch.build.slotId
  const slot = document.slots.find((s) => s.slotId === slotId)!
  const value = plan.get(slotId)!.additions[0]
  const copy = new Uint8Array(content)
  const view = new DataView(copy.buffer)
  const { anchor, base, heroStart } = recordArea(copy, view)
  const { tableEnd, relics } = readInventory(copy, slotId)
  check(
    anchor === tableEnd + 0x21a &&
      base === heroStart + 120 * 10 + 28 * 70 + 4 &&
      anchor + 8 + 0x2c00 <= copy.length,
    'profile',
    '配装区与已知定长布局不符。',
  )
  const owned = new Map(relics.map((r) => [r.stableInstanceId, r]))
  const { presets, activeLoadouts } = readLoadouts(copy, slotId, tableEnd, new Set(owned.keys()))
  check(
    presets.length === slot.presets!.length &&
      presets.every(
        (row, i) =>
          row.recordIndex === slot.presets![i].recordIndex && samePreset(row, slot.presets![i]),
      ) &&
      JSON.stringify(activeLoadouts) === JSON.stringify(slot.activeLoadouts) &&
      JSON.stringify(relics) === JSON.stringify(slot.relics),
    'stale',
    '目标明文与导入时的预设、持有实例或当前装备不符。',
  )
  const occupied = presets.length
  check(occupied < recordCount, 'request', '当前存档槽已达到 100 条预设容量。')
  checkRows(copy, view, base, occupied, heroStart)
  check(
    [...activeLoadouts, ...presets].some(
      (row) => row.heroId === value.heroId && row.vesselId === value.vesselId,
    ),
    'reference',
    '此角色和容器组合未经当前配装区确认。',
  )
  const handles = value.orderedSlotAssignments.map((id, i) => {
    if (id === null) return 0
    const relic = owned.get(id)
    check(
      relic &&
        relic.kind === (i < 3 ? 'normal' : 'deep') &&
        id === instanceKey(slotId, relic.rawReference.handle),
      'reference',
      '实例无法关联到目标明文的持有表。',
    )
    return relic.rawReference.handle
  })

  const fields: FieldRange[] = []
  for (let i = 0; i < occupied; i++) {
    const rank = base + i * recordBytes + 3
    copy[rank]++
    fields.push({ start: rank, end: rank + 1 })
  }
  const p = base + occupied * recordBytes
  // The verified empty template already supplies zero rank, padding and vacant references.
  copy[p] = 1
  copy[p + 1] = value.heroId
  copy.set(encodeName(value.name), p + 4)
  view.setUint32(p + 44, value.vesselId, true)
  fields.push(
    { start: p, end: p + 1 },
    { start: p + 1, end: p + 2 },
    { start: p + 4, end: p + 4 + nameBytes },
    { start: p + 44, end: p + 48 },
  )
  for (const [i, handle] of handles.entries()) {
    if (handle === 0) continue
    const start = p + 48 + i * 4
    view.setUint32(start, handle, true)
    fields.push({ start, end: start + 4 })
  }
  view.setBigUint64(p + 72, filetime, true)
  fields.push({ start: p + 72, end: p + 80 })
  return { content: copy, fields }
}
