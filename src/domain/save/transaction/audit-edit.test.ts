import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { useComparatorModule } from '../../integrity/first-difference'
import { parseSave, type SaveDocument } from '..'
import { HANDLE, makeSyntheticContainer, PRESET_MARKER } from '../format.fixture'
import { makePresetAddSlot } from '../preset-add.fixture'
import { exportPresetTransaction, presetExportError } from '.'
import { auditNativeEdit } from './audit-edit'
import type { TransactionPatch } from './plan'

const hero = PRESET_MARKER + 0x21a + 20
const row = (i: number) => hero + 1200 + 70 * 28 + 4 + i * 80
const time = 133_987_654_321_450_000n
const indices = [0, 1, 4, 6, 98]

beforeAll(async () => {
  useComparatorModule(
    await WebAssembly.compile(new Uint8Array(readFileSync('src/domain/integrity/compare.wasm'))),
  )
})

function sparseSlot() {
  const data = makePresetAddSlot(0)
  const occupied = makePresetAddSlot(5)
  for (const [i, physical] of indices.entries()) {
    occupied.copy(data, row(physical), row(i), row(i + 1))
    data[row(physical) + 3] = [0, 4, 2, 1, 3][i]
  }
  data[hero + 1] = 98
  data[hero + 121] = 1
  data.write('消去済', row(3) + 4, 'utf16le')
  data[row(3) + 3] = 85 // A tombstone's historical rank is independent of today's live ranks.
  return data
}

async function open(data: Buffer<ArrayBuffer>) {
  const raw = new Uint8Array(makeSyntheticContainer(data))
  const doc = await parseSave(raw)
  const verify = (candidate: Buffer<ArrayBuffer>, patch: TransactionPatch) =>
    auditNativeEdit(
      raw,
      new Uint8Array(makeSyntheticContainer(candidate)),
      2,
      doc.slots[0],
      patch,
      time,
    )
  return { raw, doc, verify }
}

function target(doc: SaveDocument, index: number) {
  const slot = doc.slots[0]
  return {
    sourceSaveFingerprint: doc.sourceHash,
    slotId: slot.slotId,
    recordIndex: index,
    expected: slot.presets!.find((p) => p.recordIndex === index)!,
  }
}

function addition(doc: SaveDocument): Extract<TransactionPatch, { action: 'add' }> {
  const slot = doc.slots[0]
  return {
    action: 'add',
    name: 'N',
    sourceSaveFingerprint: doc.sourceHash,
    build: {
      sourceSaveFingerprint: doc.sourceHash,
      slotId: slot.slotId,
      mode: 'deep',
      heroId: 1,
      vesselId: 1002,
      orderedSlotAssignments: [
        slot.slotId + '/c0800012',
        null,
        null,
        slot.slotId + '/c0800013',
        null,
        null,
      ],
    },
  }
}

// Hand-built final bytes use only Node buffers and the synthetic fixture's offsets.
function addAt(data: Buffer, physical: number, occupied: number[]) {
  const out = Buffer.from(data)
  for (const i of occupied) out[row(i) + 3]++
  const p = row(physical)
  out.fill(0, p, p + 80)
  out[p] = out[p + 1] = 1
  out.write('N', p + 4, 'utf16le')
  out.writeUInt32LE(1002, p + 44)
  out.writeUInt32LE(HANDLE + 1, p + 48)
  out.writeUInt32LE(HANDLE + 2, p + 60)
  out.writeBigUInt64LE(time, p + 72)
  return out
}

function removeAt(data: Buffer, physical: number, decremented: number[]) {
  const out = Buffer.from(data)
  const p = row(physical)
  out.fill(0, p, p + 3)
  out.fill(0, p + 40, p + 80)
  out.writeUInt32LE(0xffffffff, p + 44)
  for (const i of decremented) out[row(i) + 3]--
  return out
}

async function rejectFlips(
  verify: (candidate: Buffer<ArrayBuffer>, patch: TransactionPatch) => Promise<void>,
  out: Buffer,
  patch: TransactionPatch,
  offsets: number[],
) {
  for (const at of offsets) {
    const forged = Buffer.from(out)
    forged[at] ^= 1
    await expect(verify(forged, patch), 'byte ' + at).rejects.toMatchObject({
      code: 'verification',
    })
  }
}

describe('independent native edit audit of packed synthetic files', () => {
  it('requires the first free physical row, every field, and all live rank increments', async () => {
    const data = makePresetAddSlot(2)
    const { doc, verify } = await open(data)
    const patch = addition(doc)
    const out = addAt(data, 2, [0, 1])
    await expect(verify(out, patch)).resolves.toBeUndefined()
    await expect(verify(addAt(data, 5, [0, 1]), patch)).rejects.toMatchObject({
      code: 'verification',
    })
    await expect(verify(data, patch)).rejects.toMatchObject({ code: 'verification' })
    const p = row(2)
    await rejectFlips(verify, out, patch, [
      hero + 1,
      hero + 1200 + 4,
      row(0) + 3,
      row(98) + 3,
      row(3) + 3,
      row(3) + 4,
      p,
      p + 1,
      p + 2,
      p + 3,
      p + 4,
      p + 39,
      p + 40,
      p + 44,
      p + 48,
      p + 55,
      p + 60,
      p + 71,
      p + 79,
      row(99) + 79,
      row(100),
    ])
  })

  it('requires the exact UTF-16LE name and zero tail in the requested row beyond the holes', async () => {
    const data = sparseSlot()
    const { doc, verify } = await open(data)
    const patch = { action: 'rename' as const, ...target(doc, 98), name: 'R' }
    const p = row(98)
    const out = Buffer.from(data)
    out.fill(0, p + 4, p + 40)
    out.write('R', p + 4, 'utf16le')
    await expect(verify(out, patch)).resolves.toBeUndefined()
    await expect(verify(data, patch)).rejects.toMatchObject({ code: 'verification' })
    await expect(
      verify(out, { ...patch, expected: target(doc, 0).expected }),
    ).rejects.toMatchObject({
      code: 'verification',
    })
    await rejectFlips(verify, out, patch, [
      p + 3,
      p + 4,
      p + 6,
      p + 39,
      p + 40,
      p + 44,
      p + 48,
      p + 72,
      row(1) + 3,
      row(4) + 72,
      row(3) + 39,
      hero + 1,
    ])
  })

  it('checks a middle deletion, then reimports and deletes a different unselected row', async () => {
    const data = sparseSlot()
    const p = row(4)
    data[p + 39] = 0xa5 // Opaque bytes after the original UTF-16 terminator must survive deletion.
    const { doc, raw, verify } = await open(data)
    const originalCopy = raw.slice()
    const patch = { action: 'delete' as const, ...target(doc, 4), confirmed: true as const }
    const out = removeAt(data, 4, [1, 98])
    await expect(verify(out, patch)).resolves.toBeUndefined()
    expect(raw).toEqual(originalCopy)
    await expect(verify(data, patch)).rejects.toMatchObject({ code: 'verification' })
    await rejectFlips(verify, out, patch, [
      p,
      p + 1,
      p + 2,
      p + 3,
      p + 4,
      p + 39,
      p + 40,
      p + 44,
      p + 48,
      p + 79,
      row(0) + 3,
      row(1) + 3,
      row(6) + 3,
      row(98) + 3,
      row(3) + 3,
      hero + 121,
    ])
    const shifted = Buffer.from(out)
    out.copy(shifted, row(4), row(6), row(7))
    out.copy(shifted, row(6), row(4), row(5))
    await expect(verify(shifted, patch)).rejects.toMatchObject({ code: 'verification' })
    const again = await open(out)
    expect(again.doc.slots[0].presets!.map((p) => p.recordIndex)).toEqual([0, 1, 6, 98])
    const second = { ...patch, ...target(again.doc, 6) }
    await expect(again.verify(removeAt(out, 6, [1, 98]), second)).resolves.toBeUndefined()
    await expect(again.verify(out, second)).rejects.toMatchObject({ code: 'verification' })
  })

  it('rejects deletion of a selected physical row even with correct tombstone and ranks', async () => {
    const data = sparseSlot()
    const { doc, verify } = await open(data)
    const patch = { action: 'delete' as const, ...target(doc, 98), confirmed: true as const }
    await expect(verify(removeAt(data, 98, [1]), patch)).rejects.toMatchObject({
      code: 'verification',
    })
  })

  it('fills a sole interior tombstone to capacity and rejects residual or overwritten bytes', async () => {
    const all = Array.from({ length: 100 }, (_, i) => i)
    const data = removeAt(makePresetAddSlot(100), 50, all.slice(0, 50))
    const occupied = all.filter((i) => i !== 50)
    const { doc, verify } = await open(data)
    const patch = addition(doc)
    const out = addAt(data, 50, occupied)
    await expect(verify(out, patch)).resolves.toBeUndefined()
    const full = await open(out)
    expect(full.doc.slots[0].presets).toHaveLength(100)
    await expect(full.verify(out, addition(full.doc))).rejects.toThrow('容量已满')
    for (const offset of [3, 6]) {
      const residual = Buffer.from(out)
      residual[row(50) + offset] = data[row(50) + offset]
      await expect(verify(residual, patch)).rejects.toThrow('新增行字段')
    }
    await expect(verify(addAt(data, 99, occupied), patch)).rejects.toThrow('新增行字段')
    await rejectFlips(verify, out, patch, [row(0) + 3, row(99) + 3, row(99) + 72])
  })

  it('reuses the first trailing tombstone after deletion of the last physical row', async () => {
    const data = removeAt(makePresetAddSlot(5), 4, [0, 1, 2, 3])
    const { doc, verify } = await open(data)
    const patch = addition(doc)
    const occupied = [0, 1, 2, 3]
    await expect(verify(addAt(data, 4, occupied), patch)).resolves.toBeUndefined()
    await expect(verify(addAt(data, 5, occupied), patch)).rejects.toThrow('新增行字段')
  })

  it('agrees with batch preflight and export as edits change capacity and interior hole count', async () => {
    const { doc, raw } = await open(makePresetAddSlot(100))
    const original = raw.slice()
    const remove = (index: number): TransactionPatch => ({
      action: 'delete',
      confirmed: true,
      ...target(doc, index),
    })
    const add = addition(doc)
    const rename: TransactionPatch = { action: 'rename', ...target(doc, 99), name: 'Last' }
    const sourceHash = doc.sourceHash
    for (const patches of [
      [add, remove(50)],
      [rename, remove(50), remove(75), add],
    ]) {
      const reason = presetExportError(doc, { sourceHash, patches })
      expect(reason).toBeTruthy()
      await expect(exportPresetTransaction(raw, { sourceHash, patches })).rejects.toThrow(reason!)
    }
    const valid = { sourceHash, patches: [remove(50), add, rename] }
    expect(presetExportError(doc, valid)).toBeNull()
    const result = await exportPresetTransaction(raw, valid)
    expect(result.changes).toBe(3)
    const imported = await parseSave(result.bytes)
    expect(imported.slots[0].presets).toHaveLength(100)
    expect(imported.slots[0].presets![50]).toMatchObject({ recordIndex: 50, name: add.name })
    expect(imported.slots[0].presets![99]).toMatchObject({ recordIndex: 99, name: rename.name })
    expect(raw).toEqual(original)
  })

  it('refuses two interior tombstones and an indistinguishable canonical interior gap', async () => {
    const one = removeAt(makePresetAddSlot(5), 2, [0, 1])
    const two = removeAt(one, 3, [0, 1])
    const ambiguous = Buffer.from(one)
    ambiguous.fill(0, row(2) + 3, row(2) + 40)
    for (const [data, occupied] of [
      [two, [0, 1, 4]],
      [ambiguous, [0, 1, 3, 4]],
    ] as const) {
      const { doc, verify } = await open(data)
      await expect(verify(addAt(data, 2, [...occupied]), addition(doc))).rejects.toThrow(
        '唯一且可辨认',
      )
    }
  })

  it('rejects unrecognized original structure even when the candidate preserves it', async () => {
    const clean = await open(sparseSlot())
    const rename = { action: 'rename' as const, ...target(clean.doc, 6), name: 'R' }
    for (const [at, value] of [
      [hero - 16, 1],
      [hero + 1, 3],
      [hero + 2, 1],
      [row(3) + 48, 1],
      [row(3) + 3, 100],
      [row(3) + 5, 0xdc],
      [row(4) + 5, 0xdc],
      [row(98) + 3, 4],
      [row(98) + 3, 5],
      [row(99), 2],
    ]) {
      const data = sparseSlot()
      data[at] = value
      const { doc, verify } = await open(data)
      const out = Buffer.from(data)
      out.fill(0, row(6) + 4, row(6) + 40)
      out.write('R', row(6) + 4, 'utf16le')
      await expect(
        verify(out, { ...rename, sourceSaveFingerprint: doc.sourceHash }),
      ).rejects.toMatchObject({
        code: 'verification',
      })
    }
  })
})
