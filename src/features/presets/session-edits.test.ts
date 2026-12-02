import { beforeAll, describe, expect, it } from 'vitest'
import { makeSyntheticContainer } from '@/domain/save/format.fixture'
import { parseSave, type NativePreset, type SaveDocument } from '@/domain/save'
import type { Build } from '@/domain/build/types'
import {
  editPresetList,
  stagePresetEdit,
  undoPendingEdit,
  type EditorPatch,
  type PendingEdit,
} from './session-edits'

let doc: SaveDocument
let slotId: string
let original: NativePreset
let build: Build

beforeAll(async () => {
  doc = await parseSave(makeSyntheticContainer())
  const slot = doc.slots[0]
  slotId = slot.slotId
  original = slot.presets![0]
  build = {
    ...original,
    sourceSaveFingerprint: doc.sourceHash,
    slotId,
    mode: 'deep',
  }
})

function applyPatches(patches: readonly EditorPatch[]) {
  let pending: PendingEdit[] = []
  let rows = doc.slots[0].presets!
  for (const patch of patches) {
    const targetPatch =
      patch.action === 'rename' || patch.action === 'delete'
        ? {
            ...patch,
            expected: rows.find((row) => row.recordIndex === patch.recordIndex) ?? patch.expected,
          }
        : patch
    rows = editPresetList(doc, { ...doc.slots[0], presets: rows }, targetPatch)
    pending = stagePresetEdit(pending, targetPatch, rows)
  }
  return { pending, rows }
}

describe('undoPendingEdit', () => {
  it('restores a deleted preset while keeping an earlier rename', () => {
    const { pending } = applyPatches([
      {
        action: 'rename',
        sourceSaveFingerprint: doc.sourceHash,
        slotId,
        recordIndex: original.recordIndex,
        expected: original,
        name: 'Renamed',
      },
      {
        action: 'delete',
        sourceSaveFingerprint: doc.sourceHash,
        slotId,
        recordIndex: original.recordIndex,
        expected: original,
        confirmed: true,
      },
    ])
    expect(pending).toHaveLength(2)

    const undone = undoPendingEdit(doc, pending, 1)
    expect(undone.pending).toHaveLength(1)
    expect(undone.presetEdits.get(slotId)?.map((row) => row.name)).toEqual(['Renamed'])
  })

  it('refreshes expected state when undoing a rename before a delete', () => {
    const { pending } = applyPatches([
      {
        action: 'rename',
        sourceSaveFingerprint: doc.sourceHash,
        slotId,
        recordIndex: original.recordIndex,
        expected: original,
        name: 'Renamed',
      },
      {
        action: 'delete',
        sourceSaveFingerprint: doc.sourceHash,
        slotId,
        recordIndex: original.recordIndex,
        expected: original,
        confirmed: true,
      },
    ])

    const undone = undoPendingEdit(doc, pending, 0)
    expect(undone.pending).toHaveLength(1)
    expect(undone.pending[0].patch.action).toBe('delete')
    if (undone.pending[0].patch.action === 'delete') {
      expect(undone.pending[0].patch.expected.name).toBe(original.name)
    }
    expect(undone.presetEdits.get(slotId)).toEqual([])
  })

  it('clears slot edits map entry when undoing the last pending edit', () => {
    const { pending } = applyPatches([
      {
        action: 'add',
        sourceSaveFingerprint: doc.sourceHash,
        build,
        name: 'Added',
      },
    ])

    const undone = undoPendingEdit(doc, pending, 0)
    expect(undone.pending).toEqual([])
    expect(undone.presetEdits.size).toBe(0)
  })
})
