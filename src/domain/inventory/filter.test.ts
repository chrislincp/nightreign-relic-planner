import { expect, it } from 'vitest'
import type { EffectDefinition } from '../effect/types'
import type { Relic } from '../relic/types'
import { emptyFilter, filterInventory } from './filter'

const relic: Relic = {
  stableInstanceId: 'a',
  itemId: 100,
  kind: 'normal',
  color: 'red',
  quality: 'grand',
  positiveEffects: [10, 11],
  negativeEffects: [99],
  favorite: true,
  rawReference: { slotId: 's', handle: 1, stateIndex: 1, entryIndex: 1 },
}
const inventory = [
  relic,
  { ...relic, stableInstanceId: 'b', positiveEffects: [11], negativeEffects: [] },
]
const definition: EffectDefinition = {
  effectId: 10,
  polarity: 'positive',
  localizations: { 'zh-CN': '力量', en: 'Strength' },
  tier: 2,
  stackRule: 'unknown',
  conditions: [],
  evidence: [],
  dataVersion: 'fixture',
  confidence: 'unknown',
}
const context = { definitions: new Map([[10, definition]]), referenced: new Set(['b']) }
it('applies independent positive/negative matching and raw exclusions', () => {
  const filters = emptyFilter()
  expect(
    filterInventory(
      inventory,
      { ...filters, positive: { include: [10, 11], exclude: [], match: 'all' } },
      context,
    ),
  ).toEqual([relic])
  expect(
    filterInventory(
      inventory,
      {
        ...filters,
        positive: { include: [10, 11], exclude: [], match: 'any' },
        negative: { ...filters.negative, exclude: [99] },
      },
      context,
    ),
  ).toEqual([inventory[1]])
})
it('resolves localized text, unknown IDs and tier boundaries', () => {
  for (const query of ['力量', 'STRENGTH', '99'])
    expect(filterInventory(inventory, { ...emptyFilter(), query }, context)).toEqual([relic])
  const filters = emptyFilter()
  expect(
    filterInventory(
      inventory,
      { ...filters, positive: { ...filters.positive, minTier: 2, maxTier: 2 } },
      context,
    ),
  ).toEqual([relic])
  expect(filterInventory(inventory, { ...filters, referenced: true }, context)).toEqual([
    inventory[1],
  ])
})
it('checks the requested slot and existing instance assignments', () => {
  expect(
    filterInventory(inventory, emptyFilter(), {
      ...context,
      target: {
        slot: { id: 'r', kind: 'normal', colors: ['red'], unlockState: 'unlocked' },
        saveSlotId: 's',
        used: new Set(['a']),
      },
    }),
  ).toEqual([inventory[1]])
})
