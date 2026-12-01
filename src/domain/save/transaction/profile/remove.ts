import type { PresetPatch } from '../../../build/types'
import type { SaveDocument } from '../..'
import { readInventory } from '../../inventory'
import { readLoadouts } from '../../loadouts'
import type { FieldRange } from '../audit'
import { check, planPatches, samePreset } from '../plan'
import { inspectAddLayout } from './add-layout'
import { recordBytes } from './record-layout'

type Delete = Extract<PresetPatch, { action: 'delete' }>
/** F/G deletion preserves physical identity, including the deleted name and rank. */
export function planRemoveFields(content: Uint8Array, document: SaveDocument, patch: Delete) {
  check(patch?.action === 'delete', 'request', '此候选只支持删除单条预设。')
  planPatches(document, { sourceHash: document.sourceHash, patches: [patch] })
  const slot = document.slots.find((s) => s.slotId === patch.slotId)!
  const copy = new Uint8Array(content)
  const view = new DataView(copy.buffer)
  const { tableEnd, name, relics, ownedVesselIds } = readInventory(copy, slot.slotId)
  const { base, selectedRows } = inspectAddLayout(copy, tableEnd, slot.presets!.length)
  const { presets, activeLoadouts } = readLoadouts(
    copy,
    slot.slotId,
    tableEnd,
    new Set(relics.map((r) => r.stableInstanceId)),
  )
  check(
    activeLoadouts !== null &&
      name === slot.name &&
      JSON.stringify(relics) === JSON.stringify(slot.relics) &&
      (!slot.ownedVesselIds ||
        JSON.stringify(ownedVesselIds) === JSON.stringify(slot.ownedVesselIds)) &&
      JSON.stringify(activeLoadouts) === JSON.stringify(slot.activeLoadouts) &&
      presets.length === slot.presets!.length &&
      presets.every(
        (row, i) =>
          row.recordIndex === slot.presets![i].recordIndex && samePreset(row, slot.presets![i]),
      ),
    'stale',
    '目标明文与导入时的角色槽、持有物品或配装不符。',
  )
  check(
    !selectedRows.has(patch.recordIndex),
    'request',
    '该预设正被角色选中，删除后的选择器行为尚未核实。',
  )
  const p = base + recordBytes * patch.recordIndex
  check(view.getUint32(p + 40, true) === 0, 'profile', '目标行含未知的保留字节。')
  const deletedRank = copy[p + 3]
  const fields: FieldRange[] = []
  for (const row of presets) {
    const rank = base + recordBytes * row.recordIndex + 3
    if (copy[rank] <= deletedRank) continue
    copy[rank]--
    fields.push({ start: rank, end: rank + 1 })
  }
  copy.fill(0, p, p + 2)
  view.setUint32(p + 44, 0xffffffff, true)
  copy.fill(0, p + 48, p + 80)
  fields.push({ start: p, end: p + 2 }, { start: p + 44, end: p + 80 })
  fields.sort((a, b) => a.start - b.start)
  return { content: copy, fields }
}
