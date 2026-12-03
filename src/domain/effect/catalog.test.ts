import { describe, expect, it } from 'vitest'
import chineseLabels from '../../../data/effect-labels-1.03.5.zh-CN.json'
import fixture from '../../../data/nightreign-1.03.5.json'
import labelFixture from '../../../data/relic-effect-labels-1.03.5.json'
import { gameRules, getEffectLabel, getEffectSearchTerms, startingHeroIds } from './catalog'
import { parseEffectLabelCatalog, parseGameRulesCatalog } from './catalog-schema'
import { evaluateEffects } from './evaluate'

const catalog = parseGameRulesCatalog(fixture)
const labelCatalog = parseEffectLabelCatalog(labelFixture, catalog.gameVersion)

describe('game rules catalog', () => {
  it('loads known native vessel geometry with evidence and preserves wildcard order', () => {
    const chalice = gameRules.vessels.get(1002)
    expect(chalice?.normalSlots.map(({ colors }) => colors)).toEqual([['red'], ['yellow'], 'any'])
    expect(chalice?.deepSlots.map(({ colors }) => colors)).toEqual([['red'], ['blue'], ['green']])
    expect(gameRules.vessels.get(1000)?.starting).toBe(true)
    expect(chalice?.starting).toBe(false)
    expect(chalice?.evidence).toHaveLength(4)
    expect(gameRules.vessels.get(19_010)?.heroEligibility).toHaveLength(10)
    const forgottenGoblet = gameRules.vessels.get(10_006)
    expect(forgottenGoblet).toMatchObject({
      heroEligibility: [10],
      goodsId: 9916,
      unlockFlagId: 60790,
    })
    expect(forgottenGoblet?.normalSlots.map(({ colors }) => colors)).toEqual([
      ['yellow'],
      ['yellow'],
      ['red'],
    ])
    expect(forgottenGoblet?.deepSlots.map(({ colors }) => colors)).toEqual([
      ['blue'],
      ['yellow'],
      'any',
    ])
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
    expect(getEffectLabel(7_000_002)).toBe(chineseLabels[7_000_002])
    expect(getEffectLabel(7_000_002, 'de')).toBe(
      catalog.effects.find(({ effectId }) => effectId === 7_000_002)?.localizations.en,
    )
    expect(getEffectLabel(12345)).toBe('#12345')
    expect(getEffectLabel(12345, 'en')).toBe('#12345')
    expect(getEffectSearchTerms(12345)).toEqual([])
  })

  it('loads the full Chinese mapping for display and search with whitespace intact', () => {
    const knownIds = new Set([
      ...catalog.effects.map(({ effectId }) => effectId),
      ...labelCatalog.labels.flatMap(([ids]) => ids),
    ])
    for (const id of knownIds) expect(chineseLabels).toHaveProperty(String(id))
    for (const [key, label] of Object.entries(chineseLabels)) {
      const id = Number(key)
      expect(getEffectLabel(id), key).toBe(label)
      expect(getEffectSearchTerms(id), key).toContain(label)
    }
  })

  it('preserves the catalog rule IDs and metadata when loading Chinese labels', () => {
    expect(gameRules.effects.size).toBe(catalog.effects.length)
    const expectedLabels: Readonly<Record<number, string>> = chineseLabels
    for (const { effectId, localizations, ...definition } of catalog.effects) {
      expect(gameRules.effects.get(effectId), String(effectId)).toEqual({
        effectId,
        ...definition,
        localizations: { ...localizations, 'zh-CN': expectedLabels[effectId] },
        dataVersion: catalog.dataVersion,
      })
    }
  })

  it('keeps English fallback and keeps provisional/uncataloged curses conservative in strict evaluation', () => {
    const poiseEnglish = labelCatalog.labels.find(([ids]) => ids.includes(7_001_000))?.[2]
    expect(getEffectSearchTerms(7_001_000)).toEqual([chineseLabels[7_001_000], poiseEnglish])
    expect(getEffectLabel(7_001_000, 'constructor')).toBe(poiseEnglish)
    const curse = { effectId: 6_820_000, polarity: 'negative' } as const
    expect(gameRules.effects.get(curse.effectId)).toMatchObject({
      polarity: 'negative',
      stackRule: 'additive',
      confidence: 'provisional',
    })
    const evaluation = evaluateEffects([curse], gameRules.effects, { heroId: 1 })
    expect(evaluation.count(curse)).toEqual({ raw: 1, effective: 0, possibleEffective: 1 })

    const unknownCurse = { effectId: 90_124, polarity: 'negative' } as const
    expect(gameRules.effects.has(unknownCurse.effectId)).toBe(false)
    expect(
      evaluateEffects([unknownCurse], gameRules.effects, { heroId: 1 }).count(unknownCurse),
    ).toEqual({
      raw: 1,
      effective: 0,
      possibleEffective: 1,
    })
  })

  it('covers all 544 zh-CN effect IDs and separates Deep vs fixed Max HP/FP/Stamina rules', () => {
    expect(gameRules.effects.size).toBe(Object.keys(chineseLabels).length)
    for (const id of [6_610_400, 6_610_500, 6_610_600]) {
      expect(gameRules.effects.get(id)).toMatchObject({
        stackRule: 'additive',
        confidence: 'provisional',
      })
    }
    for (const id of [7_000_090, 7_000_190, 7_000_290]) {
      expect(gameRules.effects.get(id)).toMatchObject({
        stackRule: 'capped',
        cap: 1,
        confidence: 'provisional',
      })
    }
    expect(gameRules.effects.get(7_100_100)).toMatchObject({
      stackRule: 'capped-per-tier',
      cap: 1,
      tier: 1,
    })
    expect(gameRules.effects.get(7_100_110)).toMatchObject({
      stackRule: 'capped-per-tier',
      cap: 1,
      tier: 2,
    })
    expect(gameRules.effects.get(7_001_100)).toMatchObject({ stackRule: 'additive' })
    expect(gameRules.effects.get(6_030_200)).toMatchObject({
      stackRule: 'capped-per-tier',
      cap: 1,
      tier: 2,
    })
    expect(gameRules.effects.get(7_030_200)).toMatchObject({
      stackRule: 'capped-per-tier',
      cap: 1,
      tier: 1,
    })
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
