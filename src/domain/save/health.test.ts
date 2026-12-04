import { describe, expect, it } from 'vitest'
import { makeSyntheticContainer, makeSyntheticSlot, TABLE_COUNT } from './format.fixture'
import { summarizeSaveHealth } from './health'
import { parseSave } from './index'

describe('local save health', () => {
  it('retains the checked entry and slot header evidence after parsing', async () => {
    const data = makeSyntheticSlot()
    const header = data.readUInt32LE(TABLE_COUNT) + 5
    data.writeUInt32LE(header, TABLE_COUNT)
    const document = await parseSave(makeSyntheticContainer(data))
    const [slot] = document.slots
    expect(document.verifiedContainerEntries).toBe(14)
    expect(slot.countMismatch).toEqual({ scanned: header - 5, header })
    const health = summarizeSaveHealth(document, slot)
    expect(health.writable).toBe(false)
    expect(health.issues.join(' ')).toContain('差值 -5')
  })

  it('distinguishes unknown evidence, missing references and slot-specific write access', async () => {
    const document = await parseSave(makeSyntheticContainer())
    const slot = { ...document.slots[0], relics: [], activeLoadouts: [], presets: [] }
    expect(slot.countMismatch).toBeNull()
    expect(summarizeSaveHealth(document, slot)).toEqual({
      issues: [],
      total: 0,
      illegalCount: 0,
      writable: false,
    })
    expect(
      summarizeSaveHealth({ ...document, writeCapability: 'preset-edit' }, slot).writable,
    ).toBe(false)
    const older = summarizeSaveHealth(
      { ...document, verifiedContainerEntries: undefined },
      { ...slot, countMismatch: undefined, presets: null },
    )
    expect(older.issues).toHaveLength(3)
    const broken = summarizeSaveHealth(document, {
      ...slot,
      activeLoadouts: [{ heroId: 1, vesselId: 1, orderedSlotAssignments: ['absent'] }],
    })
    expect(broken.issues.join(' ')).toContain('引用了未持有的遗物')
  })
})
