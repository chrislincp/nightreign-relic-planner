import { createDecipheriv, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { PresetPatch } from '../../build/types'
import { useComparatorModule } from '../../integrity/first-difference'
import { parseSave, type SaveDocument } from '..'
import { encodeContainerEntry } from '../container'
import { HANDLE, makeSyntheticContainer, PRESET_MARKER, TABLE_COUNT } from '../format.fixture'
import { makePresetAddContainer, makePresetAddSlot } from '../preset-add.fixture'
import { exportPresetTransaction, MAX_NATIVE_EDITS, presetAddError, presetExportError } from '.'
import { auditAddedRecord } from './audit-add'
import * as editAudit from './audit-edit'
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

function target(doc: SaveDocument, recordIndex: number) {
  const slot = doc.slots[0]
  return {
    sourceSaveFingerprint: doc.sourceHash,
    slotId: slot.slotId,
    recordIndex,
    expected: slot.presets!.find((r) => r.recordIndex === recordIndex)!,
  }
}

const remove = (doc: SaveDocument, i: number) =>
  ({ action: 'delete', ...target(doc, i), confirmed: true }) as const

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
      writeCapability: 'preset-edit',
      supportedVersion: null,
      slots: [{ nativePresetExport: 'edit' }],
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

  it('fills the last empty row and preserves edit capability on reimport', async () => {
    const input = makePresetAddContainer(99)
    const doc = await parseSave(input)
    const output = await exportPresetTransaction(input, request(doc, add(doc)))
    const full = await parseSave(output.bytes)
    expect(full.slots[0].presets).toHaveLength(100)
    expect(full.slots[0].nativePresetLayout?.id).toBe(doc.slots[0].nativePresetLayout?.id)
    expect(full.slots[0].nativePresetExport).toBe('edit')
    expect(full.writeCapability).toBe('preset-edit')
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
      Array(MAX_NATIVE_EDITS + 1).fill(patch),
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
          name: 'invalid ',
        },
      ],
    ]
    for (const patches of rejected) {
      const req = request(doc, ...patches)
      const reason = presetExportError(doc, req)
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
      expect(slot.presets).toEqual(
        before.slots[0].presets?.map((row) => {
          const readable = { ...row }
          delete readable.selected
          return readable
        }),
      )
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

describe('native additions with an empty selected Scholar loadout', () => {
  function scholarSlot(selected: boolean) {
    const data = makePresetAddSlot(2)
    data[heroes + 120 + 1] = 0xff // Reassign Guardian's physical row 1 to Scholar.
    data[heroes + 8 * 120 + 1] = selected ? 1 : 0xff
    data[rows + 80 + 1] = 9
    data.writeUInt32LE(9000, rows + 80 + 44)
    data.writeUInt32LE(HANDLE + 2, rows + 80 + 60) // Saved depth gear only.
    data.fill(0, heroes + 1200 + 4, heroes + 1200 + 28)
    // The fixture already has three relics and a Wylder vessel in inventory rows 50–53.
    data.writeUInt32LE(10, TABLE_COUNT)
    for (let i = 0; i < 6; i++) {
      const goods = TABLE_COUNT + 4 + (54 + i) * 14
      data.writeUInt32LE(0xb0000000 + 9901 + i, goods)
      data.writeUInt32LE(1, goods + 4)
    }
    return makeSyntheticContainer(data)
  }

  function scholarAdd(doc: SaveDocument): Add {
    const patch = add(doc)
    return {
      ...patch,
      build: {
        ...patch.build,
        heroId: 9,
        vesselId: 9000,
        mode: 'normal',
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
  }

  it('preflights two additions and rereads the same selected physical row as ranks change', async () => {
    const input = scholarSlot(true)
    const doc = await parseSave(input)
    const slot = doc.slots[0]
    expect(slot.activeLoadouts?.find((row) => row.heroId === 9)?.orderedSlotAssignments).toEqual(
      Array(6).fill(null),
    )
    expect(slot.nativePresetLayout?.rows[1]).toBe(0)
    const first = scholarAdd(doc)
    const second = { ...first, name: 'Second' }
    const batch = request(doc, first, second)
    expect(presetExportError(doc, batch)).toBeNull()
    const output = await exportPresetTransaction(input, batch)
    expect(output.changes).toBe(2)
    expect(hash(input)).toBe(doc.sourceHash)
    const reimport = await parseSave(output.bytes)
    expect(reimport.sourceHash).toBe(output.verifiedHash)
    const after = reimport.slots[0]
    expect(after.nativePresetLayout?.rows[1]).toBe(2)
    expect(after.presets?.[1]).toMatchObject({ recordIndex: 1, heroId: 9, selected: true })
    expect(after.presets?.slice(2)).toEqual(
      [first, second].map((patch, i) => ({
        recordIndex: 2 + i,
        heroId: 9,
        vesselId: 9000,
        name: patch.name,
        orderedSlotAssignments: patch.build.orderedSlotAssignments,
      })),
    )
    expect(after.activeLoadouts).toEqual(slot.activeLoadouts)
    const expected = Buffer.from(unpack(input).data)
    expected[rows + 3] += 2
    expected[rows + 80 + 3] += 2
    const actual = unpack(output.bytes).data
    const firstNew = rows + 2 * 80
    const endNew = rows + 4 * 80
    expect(actual.subarray(0, firstNew).equals(expected.subarray(0, firstNew))).toBe(true)
    expect(actual.subarray(endNew).equals(expected.subarray(endNew))).toBe(true)
  })

  it('rejects a later addition based only on held Scholar goods or saved depth gear', async () => {
    const input = scholarSlot(true)
    const doc = await parseSave(input)
    const starter = scholarAdd(doc)
    const cups = [9001, 9002, 9003, 9004, 9005, 9006]
    expect(doc.slots[0].ownedVesselIds).toEqual([1002, ...cups])
    const unproven = cups.map((vesselId) => ({
      build: { ...starter.build, vesselId, orderedSlotAssignments: Array(6).fill(null) },
      code: 'profile',
    }))
    const depth = {
      ...starter.build,
      mode: 'deep' as const,
      orderedSlotAssignments: [...starter.build.orderedSlotAssignments],
    }
    depth.orderedSlotAssignments[3] = doc.slots[0].relics[2].stableInstanceId
    for (const { build, code } of [...unproven, { build: depth, code: 'reference' }]) {
      const batch = request(doc, starter, { ...starter, name: 'Second', build })
      const reason = presetExportError(doc, batch)
      expect(reason).toBeTruthy()
      await expect(exportPresetTransaction(input, batch)).rejects.toMatchObject({
        code,
        message: reason,
      })
    }
    expect(hash(input)).toBe(doc.sourceHash)
  })

  it('rechecks the source selector even if the preview document marks the row selected', async () => {
    const input = scholarSlot(false)
    const doc = await parseSave(input)
    const patch = scholarAdd(doc)
    const batch = request(doc, patch, { ...patch, name: 'Second' })
    const reason = presetExportError(doc, batch)
    expect(reason).toBeTruthy()
    doc.slots[0].presets![1].selected = true
    expect(presetExportError(doc, batch)).toBeNull()
    await expect(exportPresetTransaction(input, batch)).rejects.toThrow(reason!)
    expect(hash(input)).toBe(doc.sourceHash)
  })
})

describe('REV-HERO native equipment evidence', () => {
  const extra = heroes + 1200
  const revenantCup = extra + (5 * 7 + 5) * 28 // Inactive 6005, also held as goods 9945.
  const heldCup = TABLE_COUNT + 4 + 54 * 14

  function revenantSlot() {
    const data = makePresetAddSlot(0)
    data.fill(0, extra + 4, extra + 28) // All current loadouts are empty.
    data.writeUInt32LE(HANDLE, revenantCup + 4)
    data.writeUInt32LE(HANDLE + 2, revenantCup + 16)
    data.writeUInt32LE(6, TABLE_COUNT)
    data.writeUInt32LE(0xb0000000 + 9945, heldCup)
    data.writeUInt32LE(1, heldCup + 4)
    data.writeUInt32LE(0xb0000000 + 9616, heldCup + 14) // Separately supported target cup 6001.
    data.writeUInt32LE(1, heldCup + 18)
    return data
  }

  function revenantAdd(doc: SaveDocument): Add {
    const patch = add(doc)
    return {
      ...patch,
      build: {
        ...patch.build,
        heroId: 6,
        vesselId: 6001,
        mode: 'normal',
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
  }

  it('exports without preset history and preserves the equipment evidence across deletion and re-addition', async () => {
    const input = makeSyntheticContainer(revenantSlot())
    const doc = await parseSave(input)
    const [slot] = doc.slots
    expect(slot.presets).toEqual([])
    expect(
      slot.activeLoadouts?.every((row) => row.orderedSlotAssignments.every((id) => id === null)),
    ).toBe(true)
    expect(slot.planningLoadouts).toEqual([
      {
        heroId: 6,
        vesselId: 6005,
        orderedSlotAssignments: [
          slot.relics[0].stableInstanceId,
          null,
          null,
          slot.relics[2].stableInstanceId,
          null,
          null,
        ],
      },
    ])
    const first = request(doc, revenantAdd(doc))
    expect(presetExportError(doc, first)).toBeNull()
    const output = await exportPresetTransaction(input, first)
    const reimport = await parseSave(output.bytes)
    const replacement = { ...revenantAdd(reimport), name: 'Replacement' }
    const second = request(reimport, remove(reimport, 0), replacement)
    expect(presetExportError(reimport, second)).toBeNull()
    const replaced = await exportPresetTransaction(output.bytes, second)
    const final = await parseSave(replaced.bytes)
    expect(final.sourceHash).toBe(replaced.verifiedHash)
    expect(final.slots[0].presets).toEqual([
      {
        recordIndex: 0,
        name: replacement.name,
        heroId: 6,
        vesselId: 6001,
        orderedSlotAssignments: replacement.build.orderedSlotAssignments,
      },
    ])
    expect(final.slots[0].activeLoadouts).toEqual(slot.activeLoadouts)
    expect(final.slots[0].planningLoadouts).toEqual(slot.planningLoadouts)
    const original = unpack(input).data
    for (const bytes of [output.bytes, replaced.bytes]) {
      const actual = unpack(bytes).data
      expect(actual.subarray(0, rows).equals(original.subarray(0, rows))).toBe(true)
      expect(actual.subarray(rows + 80).equals(original.subarray(rows + 80))).toBe(true)
    }
    expect(hash(input)).toBe(doc.sourceHash)
  })

  it('refuses a whole batch using only a tool-written historical preset and matching held goods', async () => {
    const input = makeSyntheticContainer(revenantSlot())
    const doc = await parseSave(input)
    const output = await exportPresetTransaction(input, request(doc, revenantAdd(doc)))
    // Independently model clearing the inactive equipment in the next snapshot.
    // Keep the entire exported preset, inventory and current equipment byte-for-byte.
    const { data, offset } = unpack(output.bytes)
    data.fill(0, revenantCup + 4, revenantCup + 28)
    const next = output.bytes.slice()
    next.set(await encodeContainerEntry(data), offset)
    const reread = await parseSave(next)
    const [slot] = reread.slots
    expect(slot.nativePresetExport).toBe('edit')
    expect(slot.planningLoadouts).toEqual([])
    expect(slot.ownedVesselIds).toContain(6001)
    expect(slot.presets).toEqual((await parseSave(output.bytes)).slots[0].presets)
    const rename = { ...target(reread, 0), action: 'rename', name: 'First' } as const
    expect(presetExportError(reread, request(reread, rename))).toBeNull()
    const batch = request(reread, rename, revenantAdd(reread))
    const reason = presetExportError(reread, batch)
    expect(reason).toContain('资格')
    await expect(exportPresetTransaction(next, batch)).rejects.toMatchObject({
      code: 'profile',
      message: reason,
    })
    expect(hash(next)).toBe(reread.sourceHash)
  })

  it('requires same-slot possession, unique equipment and consistent hero pointers', async () => {
    for (const [cause, offset, value] of [
      ['zero quantity', heldCup + 4, 0],
      ['duplicate location', heroes + 8, 6005],
      ['Duchess points to Revenant equipment', heroes + 3 * 120 + 4, 6005],
    ] as const) {
      const data = revenantSlot()
      data.writeUInt32LE(value, offset)
      const input = makeSyntheticContainer(data, revenantSlot())
      const doc = await parseSave(input)
      expect(doc.slots[0].nativePresetExport).toBe('edit')
      const batch = request(doc, revenantAdd(doc))
      const reason = presetExportError(doc, batch)
      expect(reason, cause).toContain('资格')
      await expect(exportPresetTransaction(input, batch)).rejects.toThrow(reason!)
      expect(hash(input)).toBe(doc.sourceHash)
    }
  })

  it('cannot use the equipment row to authorize the source cup or unlock depth for a later addition', async () => {
    const input = makeSyntheticContainer(revenantSlot())
    const doc = await parseSave(input)
    const first = revenantAdd(doc)
    for (const [reason, build] of [
      ['原样复制', { ...first.build, vesselId: 6005 }],
      [
        '解锁状态',
        {
          ...first.build,
          mode: 'deep',
          orderedSlotAssignments: [
            null,
            null,
            null,
            doc.slots[0].relics[2].stableInstanceId,
            null,
            null,
          ],
        },
      ],
    ] satisfies [string, Add['build']][]) {
      const batch = request(doc, first, { ...first, name: 'Second', build })
      expect(presetExportError(doc, batch)).toContain(reason)
      await expect(exportPresetTransaction(input, batch)).rejects.toThrow(reason)
    }
    expect(hash(input)).toBe(doc.sourceHash)
  })

  it('exports an edited 6006 only when current, uniquely located and held by a confirmed Revenant', async () => {
    const control = revenantSlot()
    const current = heroes + 5 * 120 + 4
    const inactiveEquipment = extra + (5 * 7 + 1) * 28 + 4
    const forgottenGoods = heldCup + 2 * 14
    control.fill(0, revenantCup + 4, revenantCup + 28) // Both 6005 and 6006 are empty.
    control.writeUInt32LE(HANDLE, inactiveEquipment) // Held 6001 independently confirms Revenant.
    control.writeUInt32LE(6006, current)
    control.writeUInt32LE(7, TABLE_COUNT)
    control.writeUInt32LE(0xb0000000 + 9946, forgottenGoods)
    control.writeUInt32LE(1, forgottenGoods + 4)

    function editedCup(doc: SaveDocument, vesselId = 6006) {
      const patch = revenantAdd(doc)
      patch.build.vesselId = vesselId
      patch.build.orderedSlotAssignments = [
        null,
        doc.slots[0].relics[0].stableInstanceId,
        null,
        null,
        null,
        null,
      ]
      return patch
    }
    const input = makeSyntheticContainer(control)
    const doc = await parseSave(input)
    const patch = editedCup(doc)
    const req = request(doc, patch)
    expect(presetExportError(doc, req)).toBeNull()
    const output = await exportPresetTransaction(input, req)
    const imported = await parseSave(output.bytes)
    expect(imported.sourceHash).toBe(output.verifiedHash)
    expect(imported.slots[0].presets?.[0]).toMatchObject({
      heroId: 6,
      vesselId: 6006,
      orderedSlotAssignments: patch.build.orderedSlotAssignments,
    })
    expect(
      unpack(output.bytes).data.subarray(0, rows).equals(unpack(input).data.subarray(0, rows)),
    ).toBe(true)

    const deep = editedCup(doc)
    deep.build = {
      ...deep.build,
      mode: 'deep',
      orderedSlotAssignments: [
        null,
        null,
        null,
        null,
        null,
        doc.slots[0].relics[2].stableInstanceId,
      ],
    }
    const batch = request(doc, patch, deep)
    expect(presetExportError(doc, batch)).toContain('解锁状态')
    await expect(exportPresetTransaction(input, batch)).rejects.toThrow('解锁状态')
    expect(hash(input)).toBe(doc.sourceHash)

    for (const [cause, position, value, targetCup, message] of [
      ['current 6005', current, 6005, 6006, '原样复制'],
      ['current 6005 cannot unlock itself', current, 6005, 6005, '原样复制'],
      ['current starter', current, 6000, 6006, '原样复制'],
      ['Duchess also points to 6006', heroes + 3 * 120 + 4, 6006, 6006, '原样复制'],
      ['zero amount', forgottenGoods + 4, 0, 6006, '原样复制'],
      ['unconfirmed hero', inactiveEquipment, 0, 6006, '资格'],
      ['second location under Wylder', heroes + 8, 6006, 6006, '原样复制'],
      ['red in green current slot', revenantCup + 28 + 4, HANDLE, 6006, '原样复制'],
    ] as const) {
      const data = Buffer.from(control)
      data.writeUInt32LE(value, position)
      const raw = makeSyntheticContainer(data)
      const before = await parseSave(raw)
      const edit = request(before, editedCup(before, targetCup))
      const reason = presetExportError(before, edit)
      expect(reason, cause).toContain(message)
      await expect(exportPresetTransaction(raw, edit)).rejects.toThrow(reason!)
      expect(hash(raw)).toBe(before.sourceHash)
    }
  })
})

describe('native edit batch eligibility and readback', () => {
  it('keeps a second occupied slot byte-identical and refuses a cross-slot batch', async () => {
    const input = makeSyntheticContainer(makePresetAddSlot(7), makePresetAddSlot(4))
    const doc = await parseSave(input)
    const second = doc.slots[1]
    const row = second.presets![2]
    const rename = {
      slotId: second.slotId,
      sourceSaveFingerprint: doc.sourceHash,
      action: 'rename' as const,
      recordIndex: row.recordIndex,
      expected: row,
      name: 'Second',
    }
    const mixed = request(doc, remove(doc, 3), rename)
    expect(presetExportError(doc, mixed)).toContain('一个存档槽')
    await expect(exportPresetTransaction(input, mixed)).rejects.toThrow('一个存档槽')
    const output = await exportPresetTransaction(input, request(doc, rename))
    const start = input.readUInt32LE(64 + 32 * 2 + 16)
    const end = start + input.readUInt32LE(64 + 32 * 2 + 8)
    expect(input.subarray(start, end).equals(output.bytes.subarray(start, end))).toBe(true)
    const after = await parseSave(output.bytes)
    expect(after.slots[0]).toEqual(doc.slots[0])
    expect(after.slots[1].presets![2].name).toBe(rename.name)
  })

  it('discards a partially audited batch and retries from the same original fingerprints', async () => {
    const input = makePresetAddContainer()
    const doc = await parseSave(input)
    const req = request(doc, add(doc), { ...add(doc), name: 'Next' })
    const originalAudit = editAudit.auditNativeEdit
    const audit = vi.spyOn(editAudit, 'auditNativeEdit')
    audit
      .mockImplementationOnce(originalAudit)
      .mockRejectedValueOnce(new Error('synthetic audit failure'))
    try {
      await expect(exportPresetTransaction(input, req)).rejects.toThrow('synthetic audit failure')
      expect(audit).toHaveBeenCalledTimes(2)
      const [first, second] = audit.mock.calls
      expect(second[0]).toBe(first[1])
      expect(second[4].sourceSaveFingerprint).toBe(hash(second[0]))
      expect(second[4].sourceSaveFingerprint).not.toBe(doc.sourceHash)
      expect(req.patches.every((p) => p.sourceSaveFingerprint === doc.sourceHash)).toBe(true)
      expect(hash(input)).toBe(doc.sourceHash)
    } finally {
      audit.mockRestore()
    }
    const retry = await exportPresetTransaction(input, req)
    expect(retry.changes).toBe(2)
    const rows = (await parseSave(retry.bytes)).slots[0].presets!
    expect(rows.slice(2).map((r) => r.name)).toEqual(['Build 2', 'Next'])
  })

  it('simulates a full-table delete, rename and add at the single interior tombstone', async () => {
    const data = makePresetAddSlot(100)
    data[rows + 98 * 80 + 41] = 0xa7 // Opaque bytes in a surviving row.
    const input = makeSyntheticContainer(data)
    const doc = await parseSave(input)
    const addition = { ...add(doc), name: 'N' }
    const rename = { ...target(doc, 0), action: 'rename', name: 'S' } as const
    const req = request(doc, remove(doc, 5), rename, addition)
    expect(presetExportError(doc, req)).toBeNull()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    const result = await exportPresetTransaction(input, req).finally(() => clock.mockRestore())
    expect(result.changes).toBe(3)
    expect(hash(input)).toBe(doc.sourceHash)
    const expected = Buffer.from(unpack(input).data)
    const p = rows + 5 * 80
    const oldRank = expected[p + 3]
    for (let i = 0; i < 100; i++) {
      const rank = rows + i * 80 + 3
      if (expected[rank] <= oldRank) expected[rank]++
    }
    expected.fill(0, rows + 4, rows + 40)
    expected.write('S', rows + 4, 'utf16le')
    expected.fill(0, p, p + 80)
    expected[p] = expected[p + 1] = 1
    expected.write('N', p + 4, 'utf16le')
    expected.writeUInt32LE(1002, p + 44)
    expected.writeUInt32LE(HANDLE + 1, p + 48)
    expected.writeUInt32LE(HANDLE + 2, p + 60)
    expected.writeBigUInt64LE(expectedTime, p + 72)
    expect(unpack(result.bytes).data.equals(expected)).toBe(true)
    const reloaded = await parseSave(result.bytes)
    expect(reloaded.sourceHash).toBe(result.verifiedHash)
    expect(reloaded.slots[0].presets![0]).toMatchObject({ name: 'S', selected: true })
    expect(reloaded.slots[0].presets![5]).toMatchObject({ name: 'N', recordIndex: 5 })
    expect(presetExportError(reloaded, req)).toContain('指纹')
  })

  it('rejects the entire batch when the planned deletes create two interior holes; reimports both holes for edits', async () => {
    const input = makePresetAddContainer(9)
    const doc = await parseSave(input)
    const deletes = [remove(doc, 2), remove(doc, 7)]
    const req = request(doc, ...deletes, add(doc))
    expect(presetExportError(doc, req)).toContain('唯一')
    await expect(exportPresetTransaction(input, req)).rejects.toThrow('唯一')
    expect(hash(input)).toBe(doc.sourceHash)
    const deleted = await exportPresetTransaction(input, request(doc, ...deletes))
    const reloaded = await parseSave(deleted.bytes)
    expect(reloaded.slots[0].presets?.map((r) => r.recordIndex)).toEqual([0, 1, 3, 4, 5, 6, 8])
    expect(presetExportError(reloaded, request(reloaded, add(reloaded)))).toContain('唯一')
    const next = request(
      reloaded,
      remove(reloaded, 8),
      { ...target(reloaded, 6), action: 'rename', name: 'After' },
      add(reloaded),
    )
    expect(presetExportError(reloaded, next)).toBeNull()
    const output = await exportPresetTransaction(deleted.bytes, next)
    const final = await parseSave(output.bytes)
    expect(final.slots[0].presets?.map((r) => [r.recordIndex, r.name])).toContainEqual([
      2,
      'Build 2',
    ])
    expect(final.slots[0].presets?.find((r) => r.recordIndex === 6)?.name).toBe('After')
  })

  it('declines an indistinguishable canonical interior hole; permits an exact trailing tombstone', async () => {
    const data = makePresetAddSlot(5)
    data.copy(data, rows + 2 * 80, rows + 5 * 80, rows + 6 * 80)
    data[rows + 3]--
    data[rows + 83]--
    const sparse = makeSyntheticContainer(data)
    const doc = await parseSave(sparse)
    expect(doc.writeCapability).toBe('preset-edit')
    expect(presetExportError(doc, request(doc, add(doc)))).toContain('唯一')
    await expect(exportPresetTransaction(sparse, request(doc, add(doc)))).rejects.toThrow('唯一')

    const dense = makePresetAddContainer(5)
    const original = await parseSave(dense)
    const deleted = await exportPresetTransaction(dense, request(original, remove(original, 4)))
    const tail = await parseSave(deleted.bytes)
    expect(tail.slots[0].nativePresetLayout?.rows[4]).toBe('tombstone')
    const output = await exportPresetTransaction(deleted.bytes, request(tail, add(tail)))
    expect((await parseSave(output.bytes)).slots[0].presets?.at(-1)).toMatchObject({
      recordIndex: 4,
      name: 'Build 2',
    })
  })
})
