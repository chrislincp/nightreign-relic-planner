import type { PresetPatch } from '../../../build/types'
import type { SaveDocument } from '../..'
import { instanceKey, readInventory } from '../../inventory'
import { readLoadouts } from '../../loadouts'
import type { FieldRange } from '../audit'
import { check, planPatches, samePreset } from '../plan'
import { encodeName, nameBytes, recordBytes, recordCount } from './record-layout'

import { firstAddRow, inspectAddLayout } from './add-layout'

type Add = Extract<PresetPatch, { action: 'add' }>
/** Encode one append in normalized plaintext. The transaction checks eligibility
 * against the imported document and supplies the millisecond-resolution FILETIME. */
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

  const { tableEnd, relics } = readInventory(copy, slotId)
  const { base, rows } = inspectAddLayout(copy, tableEnd, slot.presets!.length)
  const owned = new Map(relics.map((r) => [r.stableInstanceId, r]))
  const { presets, activeLoadouts, vesselTable } = readLoadouts(
    copy,
    slotId,
    tableEnd,
    new Set(owned.keys()),
  )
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
  const firstEmpty = firstAddRow(rows)
  const inHero = vesselTable.byHero[value.heroId]?.includes(value.vesselId) ?? false
  check(
    inHero !== vesselTable.extra.includes(value.vesselId),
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
  for (const row of presets) {
    const rank = base + row.recordIndex * recordBytes + 3
    copy[rank]++
    fields.push({ start: rank, end: rank + 1 })
  }
  const p = base + firstEmpty * recordBytes
  // Construct the entire new row, including vacant references, zero name tail
  // and rank zero, regardless of the exact name/rank retained on deletion.
  copy.fill(0, p, p + recordBytes)
  copy[p] = 1
  copy[p + 1] = value.heroId
  if (content[p + 3] !== 0) {
    fields.push({ start: p + 3, end: p + 4 })
  }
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
  fields.sort((a, b) => a.start - b.start)
  return { content: copy, fields }
}
