import { createDecipheriv, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { PresetPatch } from '../../build/types'
import { useComparatorModule } from '../../integrity/first-difference'
import { parseSave, type SaveDocument } from '..'
import { encodeContainerEntry } from '../container'
import { HANDLE, makeSyntheticContainer, PRESET_MARKER } from '../format.fixture'
import { makePresetAddContainer, makePresetAddSlot } from '../preset-add.fixture'
import { exportPresetTransaction, presetAddError } from '.'
import { auditAddedRecord } from './audit-add'
import type { TransactionPatch } from './plan'

type Add = Extract<PresetPatch, { action: 'add' }>
const heroes = PRESET_MARKER + 0x21a + 20
const rows = heroes + 1200 + 1960 + 4
const now = 1_795_867_123_456
const expectedTime = BigInt(now) * 10000n + 116444736000000000n
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

beforeAll(async () => {
  useComparatorModule(
    await WebAssembly.compile(new Uint8Array(readFileSync('src/domain/integrity/compare.wasm'))),
  )
})

function add(doc: SaveDocument): Add {
  const slot = doc.slots[0]
  return {
    action: 'add',
    name: 'Build 2',
    sourceSaveFingerprint: doc.sourceHash,
    build: {
      sourceSaveFingerprint: doc.sourceHash,
      slotId: slot.slotId,
      heroId: 1,
      vesselId: 1002,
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
const request = (doc: SaveDocument, ...patches: TransactionPatch[]) => ({
  sourceHash: doc.sourceHash,
  patches,
})

function unpack(raw: Uint8Array) {
  const file = Buffer.from(raw)
  const index = 64 + 2 * 32
  const offset = file.readUInt32LE(index + 16)
  const end = offset + file.readUInt32LE(index + 8)
  const aes = createDecipheriv(
    'aes-128-cbc',
    Buffer.from('18f6326605bd178a5524523ac0a0c609', 'hex'),
    file.subarray(offset, offset + 16),
  )
  const decoded = Buffer.concat([aes.update(file.subarray(offset + 16, end)), aes.final()])
  const data = decoded.subarray(0, -16)
  expect(decoded.subarray(-16).equals(createHash('md5').update(data.subarray(4)).digest())).toBe(
    true,
  )
  return { data, offset, end }
}

describe('native single-add export', () => {
  it('exports an edited build to a physically present goods-proven vessel and reimports the exact bytes', async () => {
    const input = makePresetAddContainer()
    const doc = await parseSave(input)
    expect(doc).toMatchObject({
      writeCapability: 'preset-add',
      supportedVersion: null,
      slots: [{ nativePresetExport: 'add' }],
    })
    const patch = add(doc)
    expect(doc.slots[0].presets?.some((p) => p.vesselId === patch.build.vesselId)).toBe(false)
    expect(presetAddError(doc, request(doc, patch))).toBeNull()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    const output = await exportPresetTransaction(input, request(doc, patch)).finally(() =>
      clock.mockRestore(),
    )
    expect(output).toMatchObject({
      kind: 'modified',
      changes: 1,
      sourceHash: hash(input),
      verifiedHash: hash(output.bytes),
    })
    expect(hash(input)).toBe(doc.sourceHash)
    expect(output.verifiedHash).not.toBe(output.sourceHash)
    const before = unpack(input)
    const after = unpack(output.bytes)
    const expected = Buffer.from(before.data)
    expected[rows + 3]++
    expected[rows + 83]++
    const p = rows + 160
    expected[p] = 1
    expected[p + 1] = 1
    expected.write(patch.name, p + 4, 'utf16le')
    expected.writeUInt32LE(1002, p + 44)
    expected.writeUInt32LE(HANDLE + 1, p + 48)
    expected.writeUInt32LE(HANDLE + 2, p + 60)
    expected.writeBigUInt64LE(expectedTime, p + 72)
    expect(after.data.equals(expected)).toBe(true)
    expect(input.subarray(0, before.offset).equals(output.bytes.subarray(0, before.offset))).toBe(
      true,
    )
    expect(input.subarray(before.end).equals(output.bytes.subarray(before.end))).toBe(true)
    const imported = await parseSave(output.bytes)
    expect(imported.slots[0].presets?.[2]).toMatchObject({
      name: patch.name,
      recordIndex: 2,
      vesselId: 1002,
      orderedSlotAssignments: patch.build.orderedSlotAssignments,
    })
    expect(imported.slots[0].activeLoadouts).toEqual(doc.slots[0].activeLoadouts)
    await expect(exportPresetTransaction(output.bytes, request(doc, patch))).rejects.toMatchObject({
      code: 'stale',
    })
  })

  it('fills the last empty row and removes add capability on reimport', async () => {
    const input = makePresetAddContainer(99)
    const doc = await parseSave(input)
    const output = await exportPresetTransaction(input, request(doc, add(doc)))
    const full = await parseSave(output.bytes)
    expect(full.slots[0].presets).toHaveLength(100)
    expect(full.slots[0].nativePresetLayout?.id).toBe(doc.slots[0].nativePresetLayout?.id)
    expect(full.slots[0].nativePresetExport).toBeUndefined()
    expect(full.writeCapability).toBe('read-only')
    await expect(exportPresetTransaction(output.bytes, request(full, add(full)))).rejects.toThrow(
      '100',
    )
  })

  it('rejects unknown layouts at the actual export boundary', async () => {
    const sample = makePresetAddSlot()
    const noncanonical = Buffer.from(sample)
    noncanonical[rows + 80 * 99 + 79] = 1
    const badSelector = Buffer.from(sample)
    badSelector[heroes + 1] = 1
    for (const data of [
      noncanonical,
      badSelector,
      Buffer.concat([sample, sample.subarray(heroes - 20)]),
    ]) {
      const raw = makeSyntheticContainer(data)
      const doc = await parseSave(raw)
      expect(doc.writeCapability).toBe('read-only')
      await expect(exportPresetTransaction(raw, request(doc, add(doc)))).rejects.toThrow()
      expect(hash(raw)).toBe(doc.sourceHash)
    }
  })

  it('rejects corruption in a non-target entry before applying an add', async () => {
    const input = makePresetAddContainer()
    const doc = await parseSave(input)
    const damaged = Buffer.from(input)
    const lastEntry = damaged.readUInt32LE(64 + 13 * 32 + 16)
    damaged[lastEntry + 7] ^= 1
    await expect(exportPresetTransaction(damaged, request(doc, add(doc)))).rejects.toMatchObject({
      code: 'integrity',
    })
    expect(hash(input)).toBe(doc.sourceHash)
  })

  it('checks the same name, slot, colors, vessel evidence and request scope for preview and actual export', async () => {
    const raw = makePresetAddContainer()
    const doc = await parseSave(raw)
    const patch = add(doc)
    const build = patch.build
    const [normal, , , deep] = build.orderedSlotAssignments
    const rejected: TransactionPatch[][] = [
      [patch, patch],
      [{ ...patch, name: ' Bad' }],
      [{ ...patch, sourceSaveFingerprint: 'stale' }],
      [{ ...patch, build: { ...build, slotId: 'USERDATA_00' } }],
      [{ ...patch, build: { ...build, heroId: 2 } }],
      [{ ...patch, build: { ...build, vesselId: 1001 } }],
      [
        {
          ...patch,
          build: {
            ...build,
            vesselId: 1000,
            orderedSlotAssignments: [null, null, normal, null, null, null],
          },
        },
      ],
      [
        {
          ...patch,
          build: { ...build, orderedSlotAssignments: [deep, null, null, normal, null, null] },
        },
      ],
      [
        {
          ...patch,
          build: { ...build, orderedSlotAssignments: [normal, normal, null, null, null, null] },
        },
      ],
      [
        {
          ...patch,
          build: { ...build, orderedSlotAssignments: ['unowned', null, null, null, null, null] },
        },
      ],
      [
        {
          action: 'rename',
          sourceSaveFingerprint: doc.sourceHash,
          slotId: build.slotId,
          expected: doc.slots[0].presets![0],
          recordIndex: 0,
          name: 'Next',
        },
      ],
    ]
    for (const patches of rejected) {
      const req = request(doc, ...patches)
      const reason = presetAddError(doc, req)
      expect(reason).toBeTruthy()
      await expect(exportPresetTransaction(raw, req)).rejects.toThrow(reason!)
    }
  })

  it('allows an exact equipped copy for unknown unlock evidence but rejects edits and explicit locks', async () => {
    const data = makePresetAddSlot()
    data.writeUInt32LE(2001, heroes + 120 + 4)
    const raw = makeSyntheticContainer(data)
    const doc = await parseSave(raw)
    const patch = add(doc)
    patch.build = {
      ...patch.build,
      heroId: 2,
      vesselId: 2001,
      orderedSlotAssignments: Array(6).fill(null),
    }
    expect(presetAddError(doc, request(doc, patch))).toBeNull()
    await expect(exportPresetTransaction(raw, request(doc, patch))).resolves.toMatchObject({
      kind: 'modified',
    })
    const edited = {
      ...patch,
      build: {
        ...patch.build,
        orderedSlotAssignments: [
          doc.slots[0].relics[0].stableInstanceId,
          null,
          null,
          null,
          null,
          null,
        ],
      },
    }
    expect(presetAddError(doc, request(doc, edited))).toContain('原样复制')
    const locked = { ...doc, slots: [{ ...doc.slots[0], unlockedHeroes: [1] }] }
    expect(presetAddError(locked, request(locked, patch))).toContain('资格')
    const unknownHero = { ...patch, build: { ...patch.build, heroId: 4, vesselId: 4000 } }
    expect(presetAddError(doc, request(doc, unknownHero))).toContain('资格')
  })

  it('requires depth evidence when an edited build uses a deep slot', async () => {
    const data = makePresetAddSlot()
    data.writeUInt32LE(0, heroes + 1200 + 16)
    const input = makeSyntheticContainer(data)
    const doc = await parseSave(input)
    const patch = add(doc)
    const req = request(doc, patch)
    expect(presetAddError(doc, req)).toContain('解锁状态')
    await expect(exportPresetTransaction(input, req)).rejects.toThrow('解锁状态')
    const normalOnly = {
      ...patch,
      build: {
        ...patch.build,
        orderedSlotAssignments: [
          patch.build.orderedSlotAssignments[0],
          null,
          null,
          null,
          null,
          null,
        ],
      },
    }
    await expect(exportPresetTransaction(input, request(doc, normalOnly))).resolves.toMatchObject({
      kind: 'modified',
    })
  })

  it('rejects the whole slot when a different hero has two sources for their current vessel', async () => {
    const data = makePresetAddSlot()
    const extras = heroes + 1200
    const guardianLocal = heroes + 120 + 8
    const guardianExtra = extras + 7 * 28
    // The Guardian's local cup is the sole evidence for Wylder's deep slot.
    data.writeUInt32LE(0, extras + 16)
    data.writeUInt32LE(2000, guardianLocal)
    data.writeUInt32LE(HANDLE + 2, guardianLocal + 16)
    data.writeUInt32LE(26000, guardianExtra)
    const control = makeSyntheticContainer(data)
    const before = await parseSave(control)
    const positive = request(before, add(before))
    expect(presetAddError(before, positive)).toBeNull()
    await expect(exportPresetTransaction(control, positive)).resolves.toMatchObject({
      kind: 'modified',
    })

    data.writeUInt32LE(2000, guardianExtra)
    for (const extraDeep of [0, HANDLE + 2]) {
      data.writeUInt32LE(extraDeep, guardianExtra + 16)
      const raw = makeSyntheticContainer(data)
      const doc = await parseSave(raw)
      const slot = doc.slots[0]
      expect(doc.writeCapability).toBe('read-only')
      expect(slot.nativePresetExport).toBeUndefined()
      expect(slot.nativePresetLayout).toBeUndefined()
      expect(slot.activeLoadouts).toBeNull()
      expect(slot.presets).toEqual(before.slots[0].presets)
      expect(doc.parseDiagnostics.join('')).toContain('角色表与附加表')
      const patch = add(doc)
      const empty = {
        ...patch,
        build: { ...patch.build, orderedSlotAssignments: Array(6).fill(null) },
      }
      for (const candidate of [patch, empty]) {
        const req = request(doc, candidate)
        const reason = presetAddError(doc, req)
        expect(reason).toBeTruthy()
        await expect(exportPresetTransaction(raw, req)).rejects.toThrow(reason!)
      }
      expect(hash(raw)).toBe(doc.sourceHash)
    }
  })

  it.each([
    [0, 2],
    [9, 3],
  ])('rejects nonzero hero header padding at hero %i byte %i', async (hero, byte) => {
    const data = makePresetAddSlot()
    data[heroes + hero * 120 + byte] = 1
    const raw = makeSyntheticContainer(data)
    const doc = await parseSave(raw)
    expect(doc.writeCapability).toBe('read-only')
    expect(doc.slots[0].nativePresetExport).toBeUndefined()
    expect(doc.slots[0].presets).toHaveLength(2)
    expect(doc.parseDiagnostics.join('')).toContain('选择器的保留字节')
    const req = request(doc, add(doc))
    const reason = presetAddError(doc, req)
    expect(reason).toBeTruthy()
    await expect(exportPresetTransaction(raw, req)).rejects.toThrow(reason!)
    expect(hash(raw)).toBe(doc.sourceHash)
  })

  it('independently rejects re-encrypted candidates with valid digests and incorrect field values', async () => {
    const input = makePresetAddContainer()
    const doc = await parseSave(input)
    const patch = add(doc)
    const output = await exportPresetTransaction(input, request(doc, patch))
    const { data, offset } = unpack(output.bytes)
    const p = rows + 160
    const time = data.readBigUInt64LE(p + 72)
    for (const position of [
      heroes + 1,
      rows + 3,
      rows + 12,
      p,
      p + 1,
      p + 2,
      p + 3,
      p + 4,
      p + 38,
      p + 40,
      p + 44,
      p + 48,
      p + 52,
      p + 72,
      p + 80,
    ]) {
      const corrupt = Buffer.from(data)
      corrupt[position] ^= 1
      const file = new Uint8Array(output.bytes)
      file.set(await encodeContainerEntry(corrupt), offset)
      await expect(
        auditAddedRecord(new Uint8Array(input), file, 2, doc.slots[0], patch, time),
      ).rejects.toMatchObject({ code: 'verification' })
    }
  })
})
