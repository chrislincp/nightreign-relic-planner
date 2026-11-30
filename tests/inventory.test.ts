import { describe, expect, it } from 'vitest'
import type { EffectDefinition } from '../src/domain/effect/types'
import { emptyFilter, filterInventory } from '../src/domain/inventory/filter'
import { parseSave } from '../src/domain/save'
import { plannerSave } from './fixtures/planner-save'

const makeEffect = (effectId: number, tier: number): EffectDefinition => ({
  effectId,
  tier,
  polarity: 'positive',
  localizations: { 'zh-CN': '合成正面词条', en: 'Synthetic positive effect' },
  stackRule: 'additive',
  applicableHeroes: [1],
  conditions: [],
  evidence: ['Synthetic scenario'],
  dataVersion: 'qa',
  confidence: 'verified',
})

describe('inventory filters on parsed handles', async () => {
  const {
    slots: [slot],
  } = await parseSave(plannerSave())
  const relics = slot.relics
  const definitions = new Map([
    [90123, makeEffect(90123, 1)],
    [90125, makeEffect(90125, 3)],
  ])
  const context = { definitions, referenced: new Set([relics[1].stableInstanceId]) }

  it('combines positive any or all, negative exclusion and independent color and type predicates', () => {
    const filter = {
      ...emptyFilter(),
      kind: 'normal',
      positive: { include: [90123, 90125], exclude: [], match: 'any' },
      negative: { include: [], exclude: [90124], match: 'all' },
    } as const
    expect(filterInventory(relics, filter, context)).toEqual([relics[0], relics[2]])
    expect(filterInventory(relics, { ...filter, color: 'blue' }, context)).toEqual([relics[2]])
    expect(
      filterInventory(
        relics,
        { ...filter, positive: { ...filter.positive, match: 'all' } },
        context,
      ),
    ).toEqual([])
    expect(
      filterInventory(relics, { ...filter, positive: { ...filter.positive, minTier: 2 } }, context),
    ).toEqual([relics[2]])
  })

  it('matches effect ID and both supported label languages with slot and instance constraints', () => {
    for (const query of ['90123', '合成正面词条', 'POSITIVE EFFECT']) {
      const result = filterInventory(
        relics,
        { ...emptyFilter(), query, heroId: 1 },
        {
          ...context,
          target: {
            slot: { id: 'red-normal', kind: 'normal', colors: ['red'], unlockState: 'unlocked' },
            saveSlotId: slot.slotId,
            used: new Set([relics[0].stableInstanceId]),
          },
        },
      )
      expect(result).toEqual([relics[1]])
    }
    expect(filterInventory(relics, { ...emptyFilter(), referenced: true }, context)).toEqual([
      relics[1],
    ])
  })
})
