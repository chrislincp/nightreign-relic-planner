import { describe, expect, it } from 'vitest'
import { evaluateEffects } from './evaluate'
import type { EffectDefinition, EffectOccurrence, EffectSelector } from './types'

function definition(overrides: Partial<EffectDefinition>): EffectDefinition {
  return {
    effectId: 11,
    localizations: { en: 'Example' },
    polarity: 'positive',
    applicableHeroes: 'any',
    stackGroup: 'example',
    stackRule: 'additive',
    conditions: [],
    evidence: [],
    dataVersion: 'test',
    confidence: 'verified',
    ...overrides,
  }
}

const effect = (effectId: number): EffectOccurrence => ({ effectId, polarity: 'positive' })
const selector = (effectId: number): EffectSelector => ({ effectId, polarity: 'positive' })
const example: EffectSelector = { polarity: 'positive', stackGroup: 'example' }
const map = (...definitions: EffectDefinition[]) =>
  new Map(definitions.map((entry) => [entry.effectId, entry]))

describe('evaluateEffects', () => {
  it('preserves unknown ID and polarity independently in raw counts', () => {
    const evaluation = evaluateEffects(
      [effect(11), { effectId: 11, polarity: 'negative' }, effect(27)],
      map(definition({})),
    )
    expect(evaluation.count(selector(11))).toEqual({ raw: 1, effective: 1, possibleEffective: 1 })
    expect(evaluation.count({ effectId: 11, polarity: 'negative' })).toEqual({
      raw: 1,
      effective: 0,
      possibleEffective: 1,
    })
    expect(evaluation.occurrences.map(({ status }) => status)).toEqual([
      'effective',
      'unknown-definition',
      'unknown-definition',
    ])
  })

  it('counts selected alternatives together through shared and independent stacking rules', () => {
    const defs = map(
      definition({ tier: 3, stackRule: 'strongest' }),
      definition({ effectId: 12, tier: 4, stackRule: 'strongest', conditions: ['low-hp'] }),
      definition({ effectId: 13, stackGroup: undefined }),
    )
    const results = evaluateEffects(
      [effect(11), effect(12), effect(13), { effectId: 13, polarity: 'negative' }, effect(99)],
      defs,
    )
    expect(results.count({ polarity: 'positive', effectIds: [11, 12] })).toEqual({
      raw: 2,
      effective: 1,
      possibleEffective: 1,
    })
    expect(results.count({ polarity: 'positive', effectIds: [11, 12, 13, 13, 99] })).toEqual({
      raw: 4,
      effective: 2,
      possibleEffective: 3,
    })
  })

  it('includes matching tier across slots and retains hero/context limits', () => {
    const selected = [effect(11), effect(11), effect(12), effect(13)]
    const defs = map(
      definition({ tier: 1 }),
      definition({ effectId: 12, tier: 2, conditions: ['low-hp'] }),
      definition({ effectId: 13, tier: 2, applicableHeroes: [5] }),
    )
    const withUnknown = evaluateEffects(selected, defs, { heroId: 4 })
    expect(withUnknown.count(example)).toEqual({ raw: 4, effective: 2, possibleEffective: 3 })
    expect(withUnknown.count({ ...example, tiers: [2] })).toEqual({
      raw: 2,
      effective: 0,
      possibleEffective: 1,
    })
    const withKnown = evaluateEffects(selected, defs, {
      heroId: 4,
      conditions: { 'low-hp': false },
    })
    expect(withKnown.occurrences.map(({ status }) => status)).toEqual([
      'effective',
      'effective',
      'condition-unmet',
      'inapplicable-hero',
    ])
  })

  it('counts the group cap without picking an unevidenced winner', () => {
    const defs = map(
      definition({ stackRule: 'capped', cap: 2 }),
      definition({ effectId: 12, stackRule: 'capped', cap: 2 }),
    )
    const results = evaluateEffects([effect(11), effect(11), effect(12)], defs)
    expect(results.count(example)).toEqual({ raw: 3, effective: 2, possibleEffective: 2 })
    expect(results.count(selector(11))).toEqual({ raw: 2, effective: 1, possibleEffective: 2 })
  })

  it('applies a per-tier cap while combining different tiers', () => {
    const defs = map(
      definition({ tier: 1, stackRule: 'capped-per-tier', cap: 1 }),
      definition({ effectId: 12, tier: 2, stackRule: 'capped-per-tier', cap: 1 }),
    )
    const results = evaluateEffects([effect(11), effect(11), effect(12)], defs)
    expect(results.count(example)).toEqual({ raw: 3, effective: 2, possibleEffective: 2 })
    expect(results.count(selector(12))).toEqual({ raw: 1, effective: 1, possibleEffective: 1 })
  })

  it('accounts for a potentially active higher tier displacing a confirmed lower tier', () => {
    const defs = map(
      definition({ tier: 1, stackRule: 'strongest' }),
      definition({ effectId: 12, tier: 2, stackRule: 'strongest', conditions: ['low-hp'] }),
    )
    const results = evaluateEffects([effect(11), effect(12)], defs)
    expect(results.count(example)).toEqual({ raw: 2, effective: 1, possibleEffective: 1 })
    expect(results.count(selector(11))).toEqual({ raw: 1, effective: 0, possibleEffective: 1 })
    const known = evaluateEffects([effect(11), effect(12)], defs, {
      conditions: { 'low-hp': true },
    })
    expect(known.count(selector(11))).toEqual({ raw: 1, effective: 0, possibleEffective: 0 })
  })

  it('uses occurrence order when the rule gives priority to the leftmost slot', () => {
    const defs = map(
      definition({ stackRule: 'first' }),
      definition({ effectId: 12, stackRule: 'first' }),
    )
    const original = evaluateEffects([effect(11), effect(12)], defs)
    const reversed = evaluateEffects([effect(12), effect(11)], defs)
    expect(original.count(selector(11)).effective).toBe(1)
    expect(reversed.count(selector(11)).effective).toBe(0)
  })

  it('withholds verified counts when definitions conflict', () => {
    const defs = map(definition({}), definition({ effectId: 12, stackRule: 'capped', cap: 2 }))
    const result = evaluateEffects([effect(11), effect(12)], defs)
    expect(result.count(example)).toEqual({ raw: 2, effective: 0, possibleEffective: 2 })
  })
})
