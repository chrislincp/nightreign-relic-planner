import { describe, expect, it } from 'vitest'
import fixture from '../../../data/nightreign-1.03.5.json'
import { gameRules, getEffectLabel, startingHeroIds } from './catalog'
import { parseGameRulesCatalog } from './catalog-schema'

describe('game rules catalog', () => {
  it('loads known native vessel geometry with evidence and preserves wildcard order', () => {
    const chalice = gameRules.vessels.get(1002)
    expect(chalice?.normalSlots.map(({ colors }) => colors)).toEqual([['red'], ['yellow'], 'any'])
    expect(chalice?.deepSlots.map(({ colors }) => colors)).toEqual([['red'], ['blue'], ['green']])
    expect(gameRules.vessels.get(1000)?.starting).toBe(true)
    expect(chalice?.starting).toBe(false)
    expect(chalice?.evidence).toHaveLength(2)
    expect(gameRules.vessels.get(19_010)?.heroEligibility).toHaveLength(10)
    expect(gameRules.vessels.has(10_006)).toBe(false)
    expect([...startingHeroIds].sort()).toEqual([1, 2, 3, 5, 7, 8])
  })

  it('carries a rule revision on definitions and falls back to raw IDs', () => {
    expect(gameRules.effects.get(7_000_002)?.dataVersion).toBe(gameRules.dataVersion)
    expect(getEffectLabel(7_000_002)).toBe('生命力 +3')
    expect(getEffectLabel(7_000_002, 'de')).toBe('Vigor +3')
    expect(getEffectLabel(12345)).toBe('#12345')
  })

  it('rejects duplicates, unsupported fields, and invalid colors', () => {
    expect(() =>
      parseGameRulesCatalog({
        ...fixture,
        effects: [...fixture.effects, fixture.effects[0]],
      }),
    ).toThrow('effect definition')
    expect(() => parseGameRulesCatalog({ ...fixture, unknown: [] })).toThrow('catalog header')
    const invalidVessel = { ...fixture.vessels[0], deepColors: ['unknown', 'red', 'blue'] }
    expect(() => parseGameRulesCatalog({ ...fixture, vessels: [invalidVessel] })).toThrow(
      'vessel definition',
    )
  })
})
