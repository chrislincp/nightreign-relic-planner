import { expect, it } from 'vitest'
import chineseLabels from '../../../data/effect-labels-1.03.5.zh-CN.json'
import ruleFixture from '../../../data/nightreign-1.03.5.json'
import { gameRules } from '../effect/catalog'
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
it('finds tracked Chinese labels across lines alongside English and raw IDs', () => {
  const localizedRelic = {
    ...relic,
    positiveEffects: [7_000_002, 7_122_700],
    negativeEffects: [12345],
  }
  const candidates = [localizedRelic, inventory[1]]
  const filterContext = { definitions: gameRules.effects, referenced: new Set<string>() }
  const vigorEnglish = ruleFixture.effects.find(({ effectId }) => effectId === 7_000_002)!
    .localizations.en
  const lines = chineseLabels[7_122_700].split('\n')
  expect(lines.length).toBeGreaterThan(1)
  for (const query of [
    chineseLabels[7_000_002],
    vigorEnglish.toLowerCase(),
    lines.join(''),
    lines[1],
    '类别 辉剑',
    '生命 +3',
    '＃１２３４５',
    '#12345',
  ]) {
    expect(filterInventory(candidates, { ...emptyFilter(), query }, filterContext), query).toEqual([
      localizedRelic,
    ])
  }
  expect(
    filterInventory(candidates, { ...emptyFilter(), query: '辉剑 +3' }, filterContext),
  ).toEqual([])
})
it('supports multi-color filtering and favorite/curses sort orders', () => {
  const redFav = {
    ...relic,
    stableInstanceId: 'rf',
    color: 'red' as const,
    favorite: true,
    negativeEffects: [99],
  }
  const yellowClean = {
    ...relic,
    stableInstanceId: 'yc',
    color: 'yellow' as const,
    favorite: false,
    negativeEffects: [],
  }
  const bluePlain = {
    ...relic,
    stableInstanceId: 'bp',
    color: 'blue' as const,
    favorite: false,
    negativeEffects: [99, 98],
  }
  const items = [bluePlain, yellowClean, redFav]

  expect(
    filterInventory(items, { ...emptyFilter(), colors: ['red', 'yellow'] }, context).map(
      (r) => r.stableInstanceId,
    ),
  ).toEqual(['yc', 'rf'])

  expect(
    filterInventory(items, { ...emptyFilter(), order: 'favorite' }, context).map(
      (r) => r.stableInstanceId,
    ),
  ).toEqual(['rf', 'bp', 'yc'])

  expect(
    filterInventory(items, { ...emptyFilter(), order: 'curses' }, context).map(
      (r) => r.stableInstanceId,
    ),
  ).toEqual(['yc', 'rf', 'bp'])
})
