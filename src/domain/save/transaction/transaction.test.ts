import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { makeSyntheticContainer } from '../format.fixture'
import { parseSave, type SaveDocument, type NativePreset } from '..'
import type { Build } from '../../build/types'
import { exportPresetTransaction, type TransactionPatch } from './index'
import { planPatches } from './plan'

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
    expect(Buffer.from(output.bytes).equals(bytes)).toBe(true)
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
