import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { parseSave } from './index'
import {
  makeSyntheticContainer,
  makeSyntheticSlot,
  HANDLE,
  PRESET,
  PRESET_MARKER,
  TABLE_COUNT,
  STATE_START,
} from './format.fixture'

describe('read-only reference layout', () => {
  it('joins owned handles in a non-contiguous slot and preserves effect positions', async () => {
    const input = makeSyntheticContainer()
    const hash = createHash('sha256').update(input).digest('hex')
    const result = await parseSave(input)
    expect(result.sourceHash).toBe(hash)
    expect(createHash('sha256').update(input).digest('hex')).toBe(hash)
    expect(result.writeCapability).toBe('read-only')
    const [slot] = result.slots
    expect(slot).toMatchObject({
      slotId: 'USERDATA_02',
      name: '测试',
      unlockedHeroes: null,
      deepUnlockState: 'unknown',
    })
    expect(slot.relics).toHaveLength(3)
    expect(slot.relics[0].effectSlots).toEqual([
      { positive: null, negative: null },
      { positive: 90123, negative: 90124 },
      { positive: null, negative: null },
    ])
    expect(slot.relics[2]).toMatchObject({ kind: 'deep', itemId: 30000 })
    expect(slot.relics[1]).toMatchObject({ itemId: 100, favorite: true, acquisitionId: 70001 })
    expect(slot.relics[0].stableInstanceId).not.toBe(slot.relics[1].stableInstanceId)
    expect(slot.presets?.[0]).toMatchObject({
      recordIndex: 0,
      name: 'Test',
      heroId: 1,
      vesselId: 11,
      orderedSlotAssignments: [
        slot.relics[1].stableInstanceId,
        null,
        null,
        slot.relics[2].stableInstanceId,
        null,
        null,
      ],
    })
    expect(slot.activeLoadouts?.[0].orderedSlotAssignments[0]).toBe(slot.relics[0].stableInstanceId)
  })

  it('rejects corrupt non-target entries as well as corrupt inventory', async () => {
    const raw = makeSyntheticContainer()
    const unused = raw.readUInt32LE(64 + 13 * 32 + 16)
    raw[unused + 7] ^= 1
    await expect(parseSave(raw)).rejects.toMatchObject({ code: 'integrity' })
    const slot = makeSyntheticSlot()
    slot.writeUInt32LE(HANDLE, TABLE_COUNT + 4 + 51 * 14)
    await expect(parseSave(makeSyntheticContainer(slot))).rejects.toMatchObject({
      code: 'inventory',
    })
  })

  it('rejects truncation, table aliasing and unknown item layouts', async () => {
    const raw = makeSyntheticContainer()
    await expect(parseSave(raw.subarray(0, raw.length - 1))).rejects.toMatchObject({
      code: 'container',
    })
    raw.writeUInt32LE(raw.readUInt32LE(64 + 16), 64 + 32 + 16)
    await expect(parseSave(raw)).rejects.toMatchObject({ code: 'container' })
    const slot = makeSyntheticSlot()
    slot.writeUInt32LE(0x71000000, STATE_START)
    await expect(parseSave(makeSyntheticContainer(slot))).rejects.toMatchObject({
      code: 'unsupported',
    })
  })

  it('keeps inventory readable when preset references are dangling', async () => {
    const slot = makeSyntheticSlot()
    slot.writeUInt32LE(HANDLE + 3, PRESET + 48)
    const result = await parseSave(makeSyntheticContainer(slot))
    expect(result.slots[0].presets).toBeNull()
    expect(result.slots[0].relics).toHaveLength(3)
    expect(result.parseDiagnostics.join('')).toContain('未持有')
  })

  it('keeps inventory and declines both complete, individually readable loadout blocks', async () => {
    const first = makeSyntheticSlot()
    const second = Buffer.from(first)
    second.write('Twin', PRESET + 4, 'utf16le')
    const both = Buffer.concat([first, second.subarray(PRESET_MARKER)])

    const firstOnly = await parseSave(makeSyntheticContainer(first))
    const secondOnlyBytes = Buffer.from(both)
    secondOnlyBytes[PRESET_MARKER] = 0 // Isolate the second block at its actual position.
    const secondOnly = await parseSave(makeSyntheticContainer(secondOnlyBytes))
    expect(firstOnly.slots[0].presets?.map((preset) => preset.name)).toEqual(['Test'])
    expect(secondOnly.slots[0].presets?.map((preset) => preset.name)).toEqual(['Twin'])
    expect(firstOnly.slots[0].activeLoadouts).toHaveLength(10)
    expect(secondOnly.slots[0].activeLoadouts).toEqual(firstOnly.slots[0].activeLoadouts)

    const result = await parseSave(makeSyntheticContainer(both))
    expect(firstOnly.slots[0].relics).toHaveLength(3)
    expect(result.slots[0].relics).toEqual(firstOnly.slots[0].relics)
    expect(result.slots[0].presets).toBeNull()
    expect(result.slots[0].activeLoadouts).toBeNull()
    expect(result.writeCapability).toBe('read-only')
    expect(result.parseDiagnostics).toContain('存档槽 3：无法唯一定位原生配装区。')
  })
})

describe('BND4 directory and unknown fields', () => {
  it('rejects incompatible endian, descriptor or header layouts and high length bits', async () => {
    for (const [offset, value] of [
      [9, 1],
      [16, 32],
      [32, 64],
      [49, 8],
      [64 + 12, 1],
    ]) {
      const raw = makeSyntheticContainer()
      raw[offset] = value
      await expect(parseSave(raw)).rejects.toHaveProperty('code')
    }
  })

  it('checks encoded name bounds and termination before the first ciphertext', async () => {
    const raw = makeSyntheticContainer()
    const firstData = raw.readUInt32LE(64 + 16)
    raw.writeUInt32LE(firstData - 2, 64 + 20)
    raw.writeUInt16LE(0x5051, firstData - 2)
    await expect(parseSave(raw)).rejects.toMatchObject({ code: 'container' })
  })

  it('treats the unverified four leading plaintext bytes as opaque data', async () => {
    const raw = makeSyntheticContainer()
    const target = raw.readUInt32LE(64 + 2 * 32 + 16)
    const before = await parseSave(raw)
    raw[target] ^= 0x55 // IV byte changes solely the first plaintext byte.
    const after = await parseSave(raw)
    expect(after.writeCapability).toBe('read-only')
    expect(after.sourceHash).not.toBe(before.sourceHash)
    expect(after.slots).toEqual(before.slots)
  })
})
