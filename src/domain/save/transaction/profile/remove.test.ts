import { createDecipheriv, createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { PresetPatch } from '../../../build/types'
import { parseSave, type SaveDocument } from '../..'
import { encodeContainerEntry } from '../../container'
import {
  HANDLE,
  makeSyntheticContainer,
  makeSyntheticSlot,
  PRESET,
  PRESET_MARKER,
} from '../../format.fixture'
import { exportPresetTransaction } from '..'
import { auditReread } from '../audit'
import { requirePresetExport } from '../add-eligibility'
import { planAddFields } from './add'
import { planRemoveFields } from './remove'

// All offsets and expected bytes here come from the test fixture, independently
// of the writer's record locator and empty template.
const anchor = PRESET_MARKER + 0x21a
const heroes = anchor + 20
const vessels = heroes + 1200
const rows = vessels + 1960 + 4
const time = 133_987_654_321_230_000n
function sample(count = 3) {
  const basic = makeSyntheticSlot()
  const data = Buffer.alloc(anchor + 8 + 0x2c00 + 32)
  basic.copy(data, 0, 0, PRESET_MARKER)
  data.fill(0x61, PRESET_MARKER, anchor)
  basic.copy(data, anchor, PRESET_MARKER, PRESET - 4)
  for (let i = 0; i < 10; i++) data[heroes + 120 * i + 1] = 0xff
  for (let i = 0; i < 70; i++) data.writeUInt32LE(100 + i, vessels + i * 28)
  for (let i = 0; i < 100; i++) {
    const p = rows + 80 * i
    if (i >= count) {
      data.writeUInt32LE(0xffffffff, p + 44)
      continue
    }
    data[p] = 1
    data[p + 1] = (i % 2) + 1
    data[p + 3] = count - 1 - i
    data.write('R' + i, p + 4, 'utf16le')
    data.writeUInt32LE(11 + (i % 2), p + 44)
    data.writeUInt32LE(HANDLE + 1, p + 48)
    data.writeUInt32LE(HANDLE + 2, p + 60)
    data.writeBigUInt64LE(time + BigInt(i) * 10_000n, p + 72)
  }
  data.fill(0x93, rows + 8000)
  return data
}

function deletion(doc: SaveDocument, index = doc.slots[0].presets!.at(-1)!.recordIndex) {
  const slot = doc.slots[0]
  return {
    action: 'delete',
    confirmed: true,
    sourceSaveFingerprint: doc.sourceHash,
    slotId: slot.slotId,
    recordIndex: index,
    expected: slot.presets!.find((row) => row.recordIndex === index)!,
  } as const
}

// Read the synthetic character entry with Node/OpenSSL, including its MD5.
function entry(raw: Buffer) {
  const descriptor = 64 + 2 * 32
  const start = raw.readUInt32LE(descriptor + 16)
  const end = start + raw.readUInt32LE(descriptor + 8)
  const iv = raw.subarray(start, start + 16)
  const cipher = createDecipheriv(
    'aes-128-cbc',
    Buffer.from('18f6326605bd178a5524523ac0a0c609', 'hex'),
    iv,
  )
  const plain = Buffer.concat([cipher.update(raw.subarray(start + 16, end)), cipher.final()])
  const content = plain.subarray(0, -16)
  expect(plain.subarray(-16).equals(createHash('md5').update(content.subarray(4)).digest())).toBe(
    true,
  )
  return { start, end, content }
}

async function rewrap(raw: Buffer, content: Uint8Array) {
  const { start, end } = entry(raw)
  const next = Buffer.from(raw)
  const encrypted = await encodeContainerEntry(content)
  expect(encrypted.length).toBe(end - start)
  next.set(encrypted, start)
  return next
}

function expectedDeletion(before: Buffer, index: number) {
  const expected = Buffer.from(before)
  const p = rows + 80 * index
  const oldRank = before[p + 3]
  expected.fill(0, p, p + 80)
  expected.writeUInt32LE(0xffffffff, p + 44)
  before.copy(expected, p + 3, p + 3, p + 40)
  for (let i = 0; i < 100; i++) {
    const offset = rows + 80 * i
    if (expected[offset] === 1 && expected[offset + 3] > oldRank) expected[offset + 3]--
  }
  return expected
}

describe('deletion at a stable physical row', () => {
  it('reimports two deletions, preserving selectors, tombstones and surviving physical rows', async () => {
    const data = sample(3)
    data[rows + 3] = 1
    data[rows + 83] = 2 // Dense ranks need not follow physical order.
    data[heroes + 1] = 0
    data[heroes + 121] = 1
    const original = makeSyntheticContainer(data)
    const originalSnapshot = Buffer.from(original)
    let raw = original
    const history = []
    for (const vacant of [false, true]) {
      const doc = await parseSave(raw)
      const slot = doc.slots[0]
      const patch: Extract<PresetPatch, { action: 'add' }> = {
        action: 'add',
        sourceSaveFingerprint: doc.sourceHash,
        name: 'A1234567890123456Z',
        build: {
          slotId: slot.slotId,
          sourceSaveFingerprint: doc.sourceHash,
          heroId: 1,
          vesselId: 11,
          mode: 'deep',
          orderedSlotAssignments: vacant
            ? Array(6).fill(null)
            : slot.presets![0].orderedSlotAssignments,
        },
      }
      const { content } = entry(raw)
      history.push(slot)
      raw = await rewrap(raw, planAddFields(content, doc, patch, time).content)
    }
    for (const prior of history.reverse()) {
      const doc = await parseSave(raw)
      const patch = deletion(doc)
      const request = { sourceHash: doc.sourceHash, patches: [patch] }
      const before = entry(raw)
      const snapshot = Buffer.from(before.content)
      const removed = planRemoveFields(before.content, doc, patch)
      expect(before.content.equals(snapshot)).toBe(true)
      const expected = expectedDeletion(snapshot, patch.recordIndex)
      const next = await rewrap(raw, removed.content)
      const reread = await parseSave(next)
      auditReread(doc, reread, requirePresetExport(doc, request))
      expect(entry(next).content.equals(expected)).toBe(true)
      expect(reread.slots[0].presets).toEqual(prior.presets)
      expect(reread.slots[0].nativePresetLayout?.rows[patch.recordIndex]).toBe('tombstone')
      expect(next.subarray(0, before.start).equals(raw.subarray(0, before.start))).toBe(true)
      expect(next.subarray(before.end).equals(raw.subarray(before.end))).toBe(true)
      raw = next
    }
    expect(original.equals(originalSnapshot)).toBe(true)
  })

  it.each([1, 100])('preserves the deleted name and rank at occupancy %i', async (count) => {
    const data = sample(count)
    const doc = await parseSave(makeSyntheticContainer(data))
    const result = planRemoveFields(data, doc, deletion(doc))
    expect(Buffer.from(result.content).equals(expectedDeletion(data, count - 1))).toBe(true)
  })

  it('rejects a damaged entry before considering a confirmed deletion', async () => {
    const raw = makeSyntheticContainer(sample())
    const doc = await parseSave(raw)
    raw[entry(raw).start + 4] ^= 1
    const snapshot = Buffer.from(raw)
    await expect(
      exportPresetTransaction(raw, { sourceHash: doc.sourceHash, patches: [deletion(doc)] }),
    ).rejects.toMatchObject({ code: 'integrity' })
    expect(raw.equals(snapshot)).toBe(true)
  })

  it('rejects a selected row and accepts independent middle and tail rows regardless of rank', async () => {
    const data = sample()
    const doc = await parseSave(makeSyntheticContainer(data))
    const run = (index: number) => planRemoveFields(data, doc, deletion(doc, index))
    data[heroes + 1] = 2
    expect(() => run(2)).toThrow('选中')
    data[heroes + 1] = 0xff
    data[rows + 83] = 0
    data[rows + 163] = 1
    for (const i of [1, 2]) expect(Buffer.from(run(i).content)).toEqual(expectedDeletion(data, i))
  })

  const tail = rows + 160
  it.each([
    ['foreign selector', heroes + 120 * 9 + 1, 0, '索引'],
    ['selector of an empty row', heroes + 1, 3, '索引'],
    ['unknown selector padding', heroes + 120 * 9 + 3, 1, '选择器'],
    ['colliding ranks', rows + 3, 1, '稠密'],
    ['rank out of range', rows + 83, 3, '稠密'],
    ['unknown occupied header', rows, 0, '行头'],
    ['unknown target byte 2', tail + 2, 1, '行头'],
    ['unknown target padding', tail + 42, 0x88, '保留字节'],
    ['unrecognized timestamp', tail + 72, 1, '时间字段'],
    ['unexpected empty sentinel', rows + 99 * 80 + 46, 0, '模板'],
    ['unknown empty row byte', rows + 3 * 80 + 40, 3, '模板'],
    ['early vessel terminator', vessels, 0, '定长布局'],
  ] as const)('rejects %s and preserves the input', async (_, at, value, message) => {
    const data = sample()
    const doc = await parseSave(makeSyntheticContainer(data))
    data[at] = value
    const snapshot = Buffer.from(data)
    expect(() => planRemoveFields(data, doc, deletion(doc))).toThrow(message)
    expect(data.equals(snapshot)).toBe(true)
  })

  it('recognizes a canonical hole but rejects an ambiguous or shifted marker and a truncated fixed block', async () => {
    const data = sample()
    const doc = await parseSave(makeSyntheticContainer(data))
    const run = (bytes: Uint8Array) => planRemoveFields(bytes, doc, deletion(doc))
    expect(() => run(Buffer.concat([data, data.subarray(anchor, heroes)]))).toThrow('不唯一')
    expect(() =>
      run(Buffer.concat([data.subarray(0, anchor), Buffer.alloc(4), data.subarray(anchor)])),
    ).toThrow('定长布局')
    expect(() => run(data.subarray(0, anchor + 8 + 0x2c00 - 1))).toThrow('定长布局')
    data.copy(data, rows, rows + 240, rows + 320)
    const withHole = await parseSave(makeSyntheticContainer(data))
    expect(withHole.slots[0].presets?.map((row) => row.recordIndex)).toEqual([1, 2])
    expect(Buffer.from(planRemoveFields(data, withHole, deletion(withHole)).content)).toEqual(
      expectedDeletion(data, 2),
    )
  })

  it('checks confirmation, imported identity, the target expectation, equipment and held instances', async () => {
    const data = sample()
    const doc = await parseSave(makeSyntheticContainer(data))
    const patch = deletion(doc)
    const run = (patchOverride: Extract<PresetPatch, { action: 'delete' }>) =>
      planRemoveFields(data, doc, patchOverride)
    expect(() => run({ ...patch, confirmed: false } as unknown as typeof patch)).toThrow('明确确认')
    expect(() => run({ ...patch, sourceSaveFingerprint: 'stale' })).toThrow('其他版本')
    expect(() => run({ ...patch, expected: { ...patch.expected, name: 'old' } })).toThrow('已改变')
    data.writeUInt32LE(HANDLE + 1, heroes + 12)
    expect(() => run(patch)).toThrow('与导入时')
    data.writeUInt32LE(HANDLE, heroes + 12)
    data.writeUInt32LE(HANDLE + 3, tail + 48)
    expect(() => run(patch)).toThrow('未持有')
  })

  it('preserves legacy name bytes and only clears the selected target vessel and references', async () => {
    const data = sample()
    data.write('原', tail + 4, 'utf16le')
    data[tail + 38] = 0x55 // Opaque suffix after the UTF-16 terminator.
    data[rows + 42] = 0x87 // Opaque padding in a survivor.
    data.writeUInt32LE(100, tail + 44)
    const doc = await parseSave(makeSyntheticContainer(data))
    const next = planRemoveFields(data, doc, deletion(doc))
    expect(Buffer.from(next.content)).toEqual(expectedDeletion(data, 2))
  })
})
