import { expect, it } from 'vitest'
import { parseSave } from '../../src/domain/save'
import { FIXTURE_IDS, PRESET_NAME, plannerSave } from './planner-save'

it('constructs a synthetic browser fixture with two duplicate item IDs and six native assignments', async () => {
  const document = await parseSave(plannerSave())
  expect(document.writeCapability).toBe('read-only')
  expect(document.slots).toHaveLength(1)
  const [slot] = document.slots
  expect(slot.deepUnlockState).toBe('unknown')
  expect(slot.relics.map(({ itemId }) => itemId)).toEqual(FIXTURE_IDS)
  expect(slot.relics.map(({ kind }) => kind)).toEqual([
    'normal',
    'normal',
    'normal',
    'deep',
    'deep',
    'deep',
  ])
  expect(slot.relics.map(({ color }) => color)).toEqual([
    'red',
    'red',
    'blue',
    'red',
    'red',
    'blue',
  ])
  expect(slot.relics.filter(({ negativeEffects }) => negativeEffects.length)).toHaveLength(2)
  const orderedSlotAssignments = slot.relics.map(({ stableInstanceId }) => stableInstanceId)
  expect(new Set(orderedSlotAssignments).size).toBe(6)
  expect(slot.presets).toEqual([
    { recordIndex: 0, name: PRESET_NAME, heroId: 1, vesselId: 1000, orderedSlotAssignments },
  ])
})
