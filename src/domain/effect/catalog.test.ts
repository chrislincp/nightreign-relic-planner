import { describe, expect, it } from 'vitest'
import fixture from '../../../data/nightreign-1.03.5.json'
import { gameRules, getEffectLabel, startingHeroIds } from './catalog'
import { parseGameRulesCatalog } from './catalog-schema'
import { evaluateEffects } from './evaluate'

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

  it('keeps exact held-goods bindings distinct from unlock flags', () => {
    expect(gameRules.vessels.get(1000)).toMatchObject({ goodsId: 9600, starting: true })
    expect(gameRules.vessels.get(1000)?.unlockFlagId).toBeUndefined()
    expect(gameRules.vessels.get(1002)).toMatchObject({
      goodsId: 9602,
      unlockFlagId: 60020,
      starting: false,
    })
  })

  it('exposes only verified complete families and validates their membership', () => {
    expect(gameRules.verifiedStackGroups).toHaveLength(1)
    expect(gameRules.verifiedStackGroups[0]).toMatchObject({
      polarity: 'positive',
      stackGroup: 'wylder-skill-charge',
      memberEffectIds: [11000, 7033200],
    })
    const selector = gameRules.verifiedStackGroups[0]!
    const occurrences = selector.memberEffectIds.map((effectId) => ({
      effectId,
      polarity: selector.polarity,
    }))
    expect(evaluateEffects(occurrences, gameRules.effects, { heroId: 1 }).count(selector)).toEqual({
      raw: 2,
      effective: 1,
      possibleEffective: 1,
    })
    expect(evaluateEffects(occurrences, gameRules.effects, { heroId: 3 }).count(selector)).toEqual({
      raw: 2,
      effective: 0,
      possibleEffective: 0,
    })
    expect(() =>
      parseGameRulesCatalog({
        ...fixture,
        verifiedStackGroups: [{ ...fixture.verifiedStackGroups[0], memberEffectIds: [11000] }],
      }),
    ).toThrow('Incomplete or inconsistent verified effect family')
    expect(() =>
      parseGameRulesCatalog({
        ...fixture,
        effects: fixture.effects.map((entry) =>
          entry.effectId === 11000 ? { ...entry, confidence: 'provisional' } : entry,
        ),
      }),
    ).toThrow('Incomplete or inconsistent verified effect family')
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
