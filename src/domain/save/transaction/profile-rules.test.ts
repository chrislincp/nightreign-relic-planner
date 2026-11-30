import { describe, expect, it } from 'vitest'
import { parseSave } from '..'
import { makeSyntheticContainer } from '../format.fixture'
import { planPatches } from './plan'
import { validateNativeRules, type NativeRules } from './profile-rules'

describe('native format policy checks', () => {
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
