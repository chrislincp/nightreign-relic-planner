import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { makeSyntheticContainer } from '../format.fixture'
import { parseSave, type SaveDocument, type NativePreset } from '..'
import type { Build } from '../../build/types'
import { exportPresetTransaction, type TransactionPatch } from './index'
import { planPatches } from './plan'
import { PRESET_NAME_HINT } from '../preset-limits'

const bytes = makeSyntheticContainer()
let doc: SaveDocument
let original: NativePreset
let target: {
  sourceSaveFingerprint: string
  slotId: string
  recordIndex: number
  expected: NativePreset
}
let build: Build

beforeAll(async () => {
  const wasm = readFileSync('src/domain/integrity/compare.wasm')
  // Vitest's Node fetch has no page origin. Serve only the real built module.
  vi.stubGlobal('fetch', async (url: string) => {
    if (!String(url).includes('compare.wasm')) throw new Error('Unexpected asset request')
    return new Response(new Uint8Array(wasm), { headers: { 'Content-Type': 'application/wasm' } })
  })

  doc = await parseSave(bytes)
  const slot = doc.slots[0]
  original = slot.presets![0]
  target = {
    sourceSaveFingerprint: doc.sourceHash,
    slotId: slot.slotId,
    recordIndex: original.recordIndex,
    expected: original,
  }
  build = { ...original, sourceSaveFingerprint: doc.sourceHash, slotId: slot.slotId, mode: 'deep' }
})

afterAll(() => vi.unstubAllGlobals())

const plan = (...patches: TransactionPatch[]) =>
  planPatches(doc, { sourceHash: doc.sourceHash, patches })

describe('preset transaction', () => {
  it('returns an independent byte-identical no-op copy only for the current source hash', async () => {
    const output = await exportPresetTransaction(bytes, { sourceHash: doc.sourceHash, patches: [] })
    expect(output.kind).toBe('unchanged')
    expect(output.changes).toBe(0)
    expect(output.verifiedHash).toBe(doc.sourceHash)
    expect(output.verifiedHash).toBe(createHash('sha256').update(output.bytes).digest('hex'))
    expect(Buffer.from(output.bytes).equals(bytes)).toBe(true)
    expect(await parseSave(output.bytes)).toEqual(doc)
    output.bytes.fill(0)
    expect(bytes.subarray(0, 4).toString()).toBe('BND4')
    await expect(
      exportPresetTransaction(bytes, { sourceHash: 'old', patches: [] }),
    ).rejects.toMatchObject({ code: 'stale' })
  })

  it('plans an ordered batch and retains the original parsed document', () => {
    const renamed = { ...original, name: 'Next' }
    const projected = plan(
      { ...target, action: 'rename', name: 'Next' },
      { ...target, expected: renamed, action: 'duplicate', name: 'Other' },
      { action: 'add', sourceSaveFingerprint: doc.sourceHash, build, name: 'New' },
      {
        ...target,
        expected: renamed,
        action: 'overwrite',
        confirmed: true,
        build: { ...build, name: 'Changed' },
      },
      { ...target, expected: { ...original, name: 'Changed' }, action: 'delete', confirmed: true },
    ).get(target.slotId)!
    expect(projected.existing.size).toBe(0)
    expect(projected.additions.map((p) => p.name)).toEqual(['Other', 'New'])
    expect(original.name).toBe('Test')
  })

  it('applies the same name rule to additions, copies, renames and overwrites that rename', () => {
    const name = 'Bad '
    const patches: TransactionPatch[] = [
      { action: 'add', sourceSaveFingerprint: doc.sourceHash, build, name },
      { ...target, action: 'duplicate', name },
      { ...target, action: 'rename', name },
      { ...target, action: 'overwrite', confirmed: true, build: { ...build, name } },
    ]
    for (const patch of patches) expect(() => plan(patch)).toThrow(PRESET_NAME_HINT)
    const sameName = plan(
      { ...target, action: 'duplicate', name: original.name },
      { action: 'add', sourceSaveFingerprint: doc.sourceHash, build, name: original.name },
    ).get(target.slotId)!
    expect(sameName.additions.map((row) => row.name)).toEqual([original.name, original.name])
  })

  it('preserves a legacy name verbatim when overwriting the build and checks the current batch name', () => {
    const legacy = { ...original, name: ' 旧名 ' }
    const imported = { ...doc, slots: [{ ...doc.slots[0], presets: [legacy] }] }
    const change: TransactionPatch = {
      ...target,
      action: 'overwrite',
      confirmed: true,
      expected: legacy,
      build: { ...build, orderedSlotAssignments: Array(6).fill(null) },
    }
    const preview = (...patches: TransactionPatch[]) =>
      planPatches(imported, { sourceHash: doc.sourceHash, patches }).get(target.slotId)!
    for (const name of [undefined, legacy.name]) {
      expect(
        preview({ ...change, build: { ...change.build, name } }).existing.get(target.recordIndex),
      ).toMatchObject({ name: legacy.name, orderedSlotAssignments: Array(6).fill(null) })
    }
    expect(() =>
      preview({ ...target, expected: legacy, action: 'duplicate', name: legacy.name }),
    ).toThrow(PRESET_NAME_HINT)
    expect(() =>
      preview(
        { ...target, expected: legacy, action: 'rename', name: 'Next' },
        {
          ...change,
          expected: { ...legacy, name: 'Next' },
          build: { ...build, name: legacy.name },
        },
      ),
    ).toThrow(PRESET_NAME_HINT)
    expect(imported.slots[0].presets).toEqual([legacy])
  })

  it('checks the slot-wide capacity at each append, including pending additions across heroes', () => {
    const presets = Array.from({ length: 99 }, (_, recordIndex) => ({
      ...original,
      recordIndex,
      heroId: (recordIndex % 2) + 1,
      vesselId: 11 + (recordIndex % 2),
    }))
    const slot = { ...doc.slots[0], presets }
    const other = { ...slot, slotId: 'USERDATA_05', presets: [], relics: [], activeLoadouts: [] }
    const preview = (...patches: TransactionPatch[]) =>
      planPatches({ ...doc, slots: [slot, other] }, { sourceHash: doc.sourceHash, patches })
    const add: TransactionPatch = {
      action: 'add',
      sourceSaveFingerprint: doc.sourceHash,
      name: 'Same',
      build: { ...build, heroId: 2, vesselId: 12 },
    }
    const duplicate: TransactionPatch = { ...target, action: 'duplicate', name: 'Same' }
    const remove: TransactionPatch = { ...target, action: 'delete', confirmed: true }
    for (const [first, next] of [
      [add, duplicate],
      [duplicate, add],
    ]) {
      expect(() => preview(first, next, remove)).toThrow('100')
    }
    const result = preview(duplicate, remove, add, {
      ...add,
      build: { ...build, slotId: other.slotId, orderedSlotAssignments: Array(6).fill(null) },
    })
    expect(result.get(slot.slotId)?.existing.size).toBe(98)
    expect(result.get(slot.slotId)?.additions.map((row) => row.heroId)).toEqual([1, 2])
    expect(result.get(other.slotId)?.additions).toHaveLength(1)
    expect(slot.presets).toHaveLength(99)
  })

  it('rejects a stale target, unconfirmed destructive action and duplicate or foreign relic reference', () => {
    expect(() =>
      plan(
        { ...target, action: 'rename', name: 'Next' },
        { ...target, action: 'delete', confirmed: true },
      ),
    ).toThrow('变更顺序')
    expect(() =>
      plan({ ...target, action: 'delete', confirmed: false } as unknown as TransactionPatch),
    ).toThrow('明确确认')
    for (const assignments of [
      [build.orderedSlotAssignments[0], build.orderedSlotAssignments[0], null, null, null, null],
      ['USERDATA_09/c0800012', null, null, null, null, null],
      [null, null, null, build.orderedSlotAssignments[0], null, null],
    ]) {
      expect(() =>
        plan({
          action: 'add',
          sourceSaveFingerprint: doc.sourceHash,
          name: 'New',
          build: { ...build, orderedSlotAssignments: assignments },
        }),
      ).toThrow()
    }
  })

  it('never returns a changed candidate for an unverified profile', async () => {
    await expect(
      exportPresetTransaction(bytes, {
        sourceHash: doc.sourceHash,
        patches: [{ ...target, action: 'rename', name: 'Next' }],
      }),
    ).rejects.toMatchObject({ code: 'profile' })
    expect((await parseSave(bytes)).slots[0].presets?.[0].name).toBe('Test')
  })
})
