import type { NativePreset, SaveDocument, SaveSlot } from '@/domain/save'
import type { PresetPatch } from '@/domain/build/types'
import { planPatches, samePreset } from '@/domain/save/transaction/plan'

export type EditorPatch = Exclude<PresetPatch, { action: 'overwrite' }>

// Negative keys identify additions in the editor without claiming a physical save record.
export function editPresetList(
  document: SaveDocument,
  slot: SaveSlot,
  patch: EditorPatch,
): NativePreset[] {
  if (!['add', 'rename', 'delete'].includes(patch.action)) throw new Error('此编辑器不支持该操作。')
  const request = { sourceHash: document.sourceHash, patches: [patch] }
  const plan = planPatches({ ...document, slots: [slot] }, request).get(slot.slotId)
  if (!plan || !slot.presets) throw new Error('当前存档槽的预设不可编辑。')
  const next = slot.presets.flatMap((row) => {
    const value = plan.existing.get(row.recordIndex)
    if (!value) return []
    return value === row
      ? [row]
      : [
          {
            ...value,
            recordIndex: row.recordIndex,
            orderedSlotAssignments: [...value.orderedSlotAssignments],
          },
        ]
  })
  let nextKey = Math.min(0, ...slot.presets.map((row) => row.recordIndex)) - 1
  for (const value of plan.additions) {
    next.push({
      ...value,
      recordIndex: nextKey--,
      orderedSlotAssignments: [...value.orderedSlotAssignments],
    })
  }
  return next
}

export function presetChanges(document: SaveDocument, edits: ReadonlyMap<string, NativePreset[]>) {
  const patches: EditorPatch[] = []
  const sourceSaveFingerprint = document.sourceHash
  for (const { slotId, presets } of document.slots) {
    const edited = edits.get(slotId)
    if (!edited || !presets) continue
    const current = new Map(edited.map((row) => [row.recordIndex, row]))
    for (const row of presets) {
      const next = current.get(row.recordIndex)
      const target = { sourceSaveFingerprint, slotId, recordIndex: row.recordIndex, expected: row }
      if (!next) patches.push({ ...target, action: 'delete', confirmed: true })
      else if (!samePreset(row, next))
        patches.push({ ...target, action: 'rename', name: next.name })
      current.delete(row.recordIndex)
    }
    for (const row of current.values()) {
      patches.push({
        sourceSaveFingerprint,
        action: 'add',
        name: row.name,
        build: {
          sourceSaveFingerprint,
          slotId,
          heroId: row.heroId,
          vesselId: row.vesselId,
          mode: row.orderedSlotAssignments.slice(3).some(Boolean) ? 'deep' : 'normal',
          orderedSlotAssignments: row.orderedSlotAssignments,
        },
      })
    }
  }
  return patches
}
