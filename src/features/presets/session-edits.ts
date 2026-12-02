import type { NativePreset, SaveDocument, SaveSlot } from '@/domain/save'
import type { PresetPatch } from '@/domain/build/types'
import { planPatches } from '@/domain/save/transaction/plan'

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

export interface PendingEdit {
  patch: EditorPatch
  draftKey?: number
}

// Edits to a pending addition update its draft. Edits to rows already in the
// source retain their chronology, including a rename followed by deletion.
export function stagePresetEdit(
  pending: PendingEdit[],
  patch: EditorPatch,
  rows: NativePreset[],
): PendingEdit[] {
  if (patch.action === 'add') return [...pending, { patch, draftKey: rows.at(-1)!.recordIndex }]
  if (patch.action === 'rename' && patch.name === patch.expected.name) return pending
  if (patch.recordIndex >= 0) return [...pending, { patch }]
  const index = pending.findIndex(
    (entry) =>
      entry.draftKey === patch.recordIndex &&
      entry.patch.action === 'add' &&
      entry.patch.build.slotId === patch.slotId,
  )
  const addition = pending[index]?.patch
  if (addition?.action !== 'add') throw new Error('找不到本次会话中的新增预设。')
  if (patch.action === 'delete') return pending.filter((_, i) => i !== index)
  return pending.map((entry, i) =>
    i === index ? { ...entry, patch: { ...addition, name: patch.name } } : entry,
  )
}

function patchSlotId(patch: EditorPatch) {
  return patch.action === 'add' ? patch.build.slotId : patch.slotId
}

export function replayPresetEdits(
  document: SaveDocument,
  pending: readonly PendingEdit[],
): { pending: PendingEdit[]; presetEdits: Map<string, NativePreset[]> } {
  const presetEdits = new Map<string, NativePreset[]>()
  let nextPending: PendingEdit[] = []

  for (const entry of pending) {
    const slotId = patchSlotId(entry.patch)
    const baseSlot = document.slots.find((slot) => slot.slotId === slotId)
    if (!baseSlot || !baseSlot.presets) continue
    const currentRows = presetEdits.get(slotId) ?? baseSlot.presets
    let patch = entry.patch
    if (patch.action === 'rename' || patch.action === 'delete') {
      const targetIndex = patch.recordIndex
      const currentRow = currentRows.find((row) => row.recordIndex === targetIndex)
      if (!currentRow) continue
      if (patch.action === 'rename' && patch.name === currentRow.name) continue
      patch = { ...patch, expected: currentRow }
    }
    const nextRows = editPresetList(document, { ...baseSlot, presets: currentRows }, patch)
    nextPending = stagePresetEdit(nextPending, patch, nextRows)
    presetEdits.set(slotId, nextRows)
  }

  for (const slotId of [...presetEdits.keys()]) {
    if (!nextPending.some((entry) => patchSlotId(entry.patch) === slotId)) {
      presetEdits.delete(slotId)
    }
  }

  return { pending: nextPending, presetEdits }
}

export function undoPendingEdit(
  document: SaveDocument,
  pending: readonly PendingEdit[],
  index: number,
): { pending: PendingEdit[]; presetEdits: Map<string, NativePreset[]> } {
  return replayPresetEdits(
    document,
    pending.filter((_, currentIndex) => currentIndex !== index),
  )
}
