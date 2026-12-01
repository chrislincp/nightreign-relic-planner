import { createDecipheriv, createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { PresetPatch } from '../../../build/types'
import { parseSave, type SaveDocument } from '../..'
import { encodeContainerEntry, openContainer } from '../../container'
import {
  HANDLE,
  makeSyntheticContainer,
  makeSyntheticSlot,
  PRESET,
  PRESET_MARKER,
} from '../../format.fixture'
import { exportPresetTransaction } from '..'
import { planPatches } from '../plan'
import { auditReread } from '../audit'
import { planAddFields } from './add'

// Fixture offsets and expected byte image are independent of the writer.
const chunk = PRESET_MARKER + 0x21a
const heroes = chunk + 20
const extras = heroes + 1200
const rows = extras + 1960 + 4
const time = 133_987_654_321_230_000n
function sample(occupied = 2) {
  const basic = makeSyntheticSlot()
  const data = Buffer.alloc(chunk + 8 + 0x2c00 + 32)
  basic.copy(data, 0, 0, PRESET_MARKER)
  basic.copy(data, chunk, PRESET_MARKER, PRESET - 4)
  for (let h = 0; h < 10; h++) data[heroes + h * 120 + 1] = h < occupied && h < 2 ? h : 0xff
  for (let i = 0; i < 70; i++) data.writeUInt32LE(100 + i, extras + i * 28)
  for (let i = 0; i < 100; i++) {
    const p = rows + 80 * i
    if (i >= occupied) {
      data.writeUInt32LE(0xffffffff, p + 44)
      continue
    }
    basic.copy(data, p, PRESET, PRESET + 80)
    data[p] = 1
    data[p + 1] = (i % 2) + 1
    data[p + 3] = i
    data[p + 40] = 0x73 // Opaque bytes in occupied records must survive.
    data.writeUInt32LE(11 + (i % 2), p + 44)
    data.writeBigUInt64LE(time - BigInt(i + 1) * 10_000n, p + 72)
  }
  data.fill(0xb3, rows + 8000)
  return data
}
function add(doc: SaveDocument): Extract<PresetPatch, { action: 'add' }> {
  const slot = doc.slots[0]
  return {
    action: 'add',
    sourceSaveFingerprint: doc.sourceHash,
    name: 'A1234567890123456Z',
    build: {
      sourceSaveFingerprint: doc.sourceHash,
      slotId: slot.slotId,
      heroId: 1,
      vesselId: 11,
      mode: 'deep',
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

describe('field-limited native append candidate', () => {
  it('independently reopens the container and checks the complete expected plaintext and exact field list', async () => {
    const raw = makeSyntheticContainer(sample())
    const snapshot = Buffer.from(raw)
    const doc = await parseSave(raw)
    const patch = add(doc)
    const content = await (await openContainer(raw))(2)
    const inputSnapshot = Buffer.from(content)
    const expected = Buffer.from(content)
    const p = rows + 160
    expected[rows + 3] = 1
    expected[rows + 83] = 2
    expected[p] = 1
    expected[p + 1] = 1
    expected.write(patch.name, p + 4, 'utf16le')
    expected.writeUInt32LE(11, p + 44)
    expected.writeUInt32LE(HANDLE + 1, p + 48)
    expected.writeUInt32LE(HANDLE + 2, p + 60)
    expected.writeBigUInt64LE(time, p + 72)
    const candidate = planAddFields(content, doc, patch, time)
    expect(candidate.fields.map((r) => [r.start, r.end])).toEqual([
      [rows + 3, rows + 4],
      [rows + 83, rows + 84],
      [p, p + 1],
      [p + 1, p + 2],
      [p + 4, p + 40],
      [p + 44, p + 48],
      [p + 48, p + 52],
      [p + 60, p + 64],
      [p + 72, p + 80],
    ])
    const size = raw.readUInt32LE(64 + 2 * 32 + 8)
    const offset = raw.readUInt32LE(64 + 2 * 32 + 16)
    const output = Buffer.from(raw)
    const entry = await encodeContainerEntry(candidate.content)
    expect(entry.length).toBe(size)
    output.set(entry, offset)
    const decipher = createDecipheriv(
      'aes-128-cbc',
      Buffer.from('18f6326605bd178a5524523ac0a0c609', 'hex'),
      output.subarray(offset, offset + 16),
    )
    const payload = Buffer.concat([
      decipher.update(output.subarray(offset + 16, offset + size)),
      decipher.final(),
    ])
    expect(payload.subarray(0, -16).equals(expected)).toBe(true)
    expect(
      payload.subarray(-16).equals(createHash('md5').update(expected.subarray(4)).digest()),
    ).toBe(true)
    expect(raw.subarray(0, offset).equals(output.subarray(0, offset))).toBe(true)
    expect(raw.subarray(offset + size).equals(output.subarray(offset + size))).toBe(true)
    const after = await parseSave(output)
    const request = { sourceHash: doc.sourceHash, patches: [patch] }
    const plan = planPatches(doc, request)
    plan.get(patch.build.slotId)!.nativeRows = [1, 2, 0, ...Array(97).fill('empty')]
    auditReread(doc, after, plan)
    expect(after.slots[0].presets?.[2]).toMatchObject({
      recordIndex: 2,
      name: patch.name,
      orderedSlotAssignments: patch.build.orderedSlotAssignments,
    })
    expect(after.slots[0].activeLoadouts).toEqual(doc.slots[0].activeLoadouts)
    expect(raw.equals(snapshot)).toBe(true)
    expect(inputSnapshot.equals(content)).toBe(true)
    await expect(exportPresetTransaction(raw, request)).rejects.toMatchObject({ code: 'profile' })
  })

  it('appends empty six-slot records after reimport without selecting them or authorizing handle bytes', async () => {
    let data = sample(0)
    for (let count = 0; count < 2; count++) {
      const doc = await parseSave(makeSyntheticContainer(data))
      const patch = add(doc)
      patch.name = 'Empty'
      patch.build.orderedSlotAssignments = Array(6).fill(null)
      const candidate = planAddFields(data, doc, patch, time + BigInt(count) * 10_000n)
      const p = rows + count * 80
      expect(candidate.fields.every(({ start, end }) => end <= p + 48 || start >= p + 72)).toBe(
        true,
      )
      data = Buffer.from(candidate.content)
      expect(data[heroes + 1]).toBe(0xff)
      expect(data[rows + 3]).toBe(count)
      expect(data[p + 3]).toBe(0)
      expect(data.subarray(p + 48, p + 72).equals(Buffer.alloc(24))).toBe(true)
      expect(data.subarray(p + 14, p + 40).equals(Buffer.alloc(26))).toBe(true)
      const after = await parseSave(makeSyntheticContainer(data))
      expect(after.slots[0].presets?.map((row) => row.name)).toEqual(Array(count + 1).fill('Empty'))
    }
  })

  it('accepts 99 occupied rows and refuses a full table', async () => {
    for (const count of [99, 100]) {
      const data = sample(count)
      const doc = await parseSave(makeSyntheticContainer(data))
      const run = () => planAddFields(data, doc, add(doc), time)
      if (count === 99) expect(run().content[rows + 99 * 80]).toBe(1)
      else expect(run).toThrow('100')
    }
  })

  it.each([
    ['empty sentinel', rows + 99 * 80 + 44, 0],
    ['unclassified empty tail', rows + 99 * 80 + 79, 1],
    ['gap', rows + 1, 0],
    ['unknown occupied header', rows, 2],
    ['unknown byte 2', rows + 2, 1],
    ['rank collision', rows + 83, 0],
    ['rank gap', rows + 83, 2],
    ['unaligned timestamp', rows + 72, 1],
    ['foreign selection', heroes + 1, 1],
    ['selection outside occupied rows', heroes + 1, 2],
    ['early end of vessel table', extras, 0],
  ] as const)('rejects %s without modifying input', async (_, at, value) => {
    const data = sample()
    data[at] = value
    const snapshot = Buffer.from(data)
    const doc = await parseSave(makeSyntheticContainer(data))
    expect(() => planAddFields(data, doc, add(doc), time)).toThrow()
    expect(data.equals(snapshot)).toBe(true)
  })

  it('rejects ambiguous blocks, stale and foreign references, a new unknown vessel and invalid timestamps', async () => {
    const data = sample()
    const doc = await parseSave(makeSyntheticContainer(data))
    const patch = add(doc)
    expect(() => planAddFields(Buffer.concat([data, data]), doc, patch, time)).toThrow('不唯一')
    const shifted = Buffer.concat([data.subarray(0, chunk), Buffer.alloc(8), data.subarray(chunk)])
    expect(() => planAddFields(shifted, doc, patch, time)).toThrow('定长布局')
    expect(() =>
      planAddFields(data, doc, { ...patch, sourceSaveFingerprint: 'old' }, time),
    ).toThrow('其他版本')
    expect(() =>
      planAddFields(data, doc, { ...patch, build: { ...patch.build, vesselId: 9999 } }, time),
    ).toThrow('容器')
    expect(() =>
      planAddFields(
        data,
        doc,
        {
          ...patch,
          build: {
            ...patch.build,
            orderedSlotAssignments: ['other', null, null, null, null, null],
          },
        },
        time,
      ),
    ).toThrow('仓库')
    for (const t of [0n, time + 1n, 1n << 64n])
      expect(() => planAddFields(data, doc, patch, t)).toThrow('FILETIME')
  })
})
