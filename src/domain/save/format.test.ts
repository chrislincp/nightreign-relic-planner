import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { parseSave } from './index'
import {
  makeSyntheticContainer,
  makeSyntheticSlot,
  HANDLE,
  PRESET,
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
})
