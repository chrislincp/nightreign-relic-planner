import { describe, expect, it } from 'vitest'
import fixture from '../../../data/nightreign-1.03.5.json'
import labelFixture from '../../../data/relic-effect-labels-1.03.5.json'
import { gameRules, getEffectLabel, getEffectSearchTerms, startingHeroIds } from './catalog'
import { parseEffectLabelCatalog, parseGameRulesCatalog } from './catalog-schema'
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
    expect(getEffectSearchTerms(12345)).toEqual([])
  })

  it('labels regular effects, deep tiers, curses and aliases without conferring rule evidence', () => {
    expect(getEffectSearchTerms(7_001_000)).toEqual(['强韧度 +1', 'Poise +1'])
    expect(getEffectLabel(7_001_000, 'constructor')).toBe('Poise +1')
    expect(getEffectLabel(6_001_400)).toBe('物理攻击力 +3')
    expect(getEffectLabel(6_001_401)).toBe('物理攻击力 +4')
    expect(getEffectLabel(6_820_000)).toBe('受伤时积累中毒')
    expect(getEffectLabel(7_001_409)).toBe(getEffectLabel(7_001_402))
    const curse = { effectId: 6_820_000, polarity: 'negative' } as const
    const evaluation = evaluateEffects([curse], gameRules.effects, { heroId: 1 })
    expect(evaluation.count(curse)).toEqual({ raw: 1, effective: 0, possibleEffective: 1 })
  })

  it('validates the display catalog game version and rejects repeated IDs across label rows', () => {
    expect(() =>
      parseEffectLabelCatalog(labelFixture, { ...gameRules.gameVersion, app: '1.0.0' }),
    ).toThrow('Invalid or repeated effect label')
    expect(() =>
      parseEffectLabelCatalog(
        { ...labelFixture, labels: [...labelFixture.labels, labelFixture.labels[0]] },
        gameRules.gameVersion,
      ),
    ).toThrow('Invalid or repeated effect label')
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
