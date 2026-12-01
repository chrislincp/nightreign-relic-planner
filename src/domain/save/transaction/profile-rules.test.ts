import { describe, expect, it } from 'vitest'
import { parseSave } from '..'
import { makeSyntheticContainer } from '../format.fixture'
import { planPatches } from './plan'
import { validateNativeRules, type NativeRules } from './profile-rules'

describe('native format policy checks', () => {
  it('checks native name policy for name-only edits and checks unlocks as soon as assignments change', async () => {
    const doc = await parseSave(makeSyntheticContainer())
    const slot = doc.slots[0]
    const row = slot.presets![0]
    const projected = {
      existing: new Map([[row.recordIndex, { ...row, name: 'Next' }]]),
      additions: [],
    }
    const plan = new Map([[slot.slotId, projected]])
    const rules: NativeRules = {
      acceptsName: (name) => name === 'Next',
      capacity: () => 100,
      collisionKey: () => null,
      vessel: () => undefined,
      acceptsVacancies: () => true,
    }
    expect(() => validateNativeRules(doc, plan, rules)).not.toThrow()
    expect(() => validateNativeRules(doc, plan, { ...rules, acceptsName: () => false })).toThrow(
      '输入规则',
    )
    projected.existing.set(row.recordIndex, { ...row, orderedSlotAssignments: Array(6).fill(null) })
    expect(() => validateNativeRules(doc, plan, rules)).toThrow('解锁条件')
  })

  it('enforces observed capacity, name and unlock policies before encoding', async () => {
    const document = await parseSave(makeSyntheticContainer())
    const slot = document.slots[0]
    const row = slot.presets![0]
    const plan = planPatches(document, {
      sourceHash: document.sourceHash,
      patches: [
        {
          action: 'duplicate',
          sourceSaveFingerprint: document.sourceHash,
          slotId: slot.slotId,
          recordIndex: row.recordIndex,
          expected: row,
          name: 'Copy',
        },
      ],
    })
    const rules: NativeRules = {
      capacity: () => 2,
      acceptsName: () => true,
      collisionKey: (p) => p.name,
      vessel: () => undefined,
      acceptsVacancies: () => true,
    }
    expect(() => validateNativeRules(document, plan, { ...rules, capacity: () => 1 })).toThrow(
      '容量',
    )
    expect(() =>
      validateNativeRules(document, plan, { ...rules, collisionKey: () => 'same' }),
    ).toThrow('重名')
    expect(() =>
      validateNativeRules(document, plan, { ...rules, acceptsName: () => false }),
    ).toThrow('输入规则')
    expect(() => validateNativeRules(document, plan, rules)).toThrow('解锁条件')
  })
})
