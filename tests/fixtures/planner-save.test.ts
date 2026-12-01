import { expect, it } from 'vitest'
import { parseSave } from '../../src/domain/save'
import {
  FIXTURE_IDS,
  GUARDIAN_PRESET_NAME,
  PRESET_NAME,
  WYLDER_SECOND_PRESET_NAME,
  plannerEffectsSave,
  plannerPresetsSave,
  plannerSave,
} from './planner-save'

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

it('stores rule, display-only and unknown effect IDs in their original polarities', async () => {
  const { slots } = await parseSave(plannerEffectsSave())
  expect(slots[0].relics[2]).toMatchObject({
    kind: 'normal',
    positiveEffects: [7001000, 90125, 7122700],
    negativeEffects: [],
  })
  expect(slots[0].relics[3]).toMatchObject({
    kind: 'deep',
    positiveEffects: [6001400, 90123, 7000002],
    negativeEffects: [6820000, 90124],
  })
})

it('stores interleaved native presets and equipped loadouts for two synthetic heroes', async () => {
  const { slots } = await parseSave(plannerPresetsSave())
  const [slot] = slots
  expect(slot.presets?.map(({ name, heroId, vesselId }) => ({ name, heroId, vesselId }))).toEqual([
    { name: PRESET_NAME, heroId: 1, vesselId: 1000 },
    { name: GUARDIAN_PRESET_NAME, heroId: 2, vesselId: 2000 },
    { name: WYLDER_SECOND_PRESET_NAME, heroId: 1, vesselId: 1000 },
  ])
  expect(
    slot.activeLoadouts
      ?.filter((loadout) => loadout.orderedSlotAssignments.some(Boolean))
      .map(({ heroId }) => heroId),
  ).toEqual([1, 2])
})
