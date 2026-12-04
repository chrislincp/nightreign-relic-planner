import { describe, expect, it } from 'vitest'
import type { BossAttribute, BossReference } from './boss-reference'
import { nightlordPatterns, predictNightlords, type NightlordPatternDataset } from './predictor'

const fixture: NightlordPatternDataset = {
  version: 'synthetic',
  coverage: 'base-320',
  sources: [],
  nightlords: ['A', 'B', 'C'],
  shiftingEarths: ['base', 'hollow'],
  night1Bosses: ['knight', 'wolf'],
  night2Bosses: ['dragon', 'mohg'],
  specialEvents: ['none', 'raid'],
  labels: { shiftingEarths: {}, specialEvents: {} },
  dlcPoolRules: {},
  rows: [
    [0, 0, 0, 0, 0, 3, 0],
    [1, 0, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 0, 2, 0],
    [2, 1, 0, 1, 0, 4, 1],
    [2, 1, 1, 1, 1, 1, 1],
    [1, 0, 0, 1, 0, 1, 0],
  ],
}

function boss(
  id: string,
  recommendedAttributes: BossAttribute[],
  avoidAttributes: BossAttribute[],
): BossReference {
  return {
    id,
    name: id,
    englishName: id,
    aliases: [],
    categories: ['nightlord'],
    dlc: false,
    precision: 'community-summary',
    affinities: {},
    statuses: {},
    weaknesses: [],
    resistances: [],
    mechanic: '',
    recommendedEffectIds: [],
    recommendedAttributes,
    avoidAttributes,
    sourceIds: [],
  }
}

const bosses = [
  boss('A', ['holy', 'lightning'], ['fire', 'frost']),
  boss('B', ['holy', 'fire'], ['fire', 'magic']),
  boss('C', ['rot'], ['poison']),
]

describe('predictNightlords', () => {
  it('weights compact patterns by multiplicity and ranks candidates by hits', () => {
    const result = predictNightlords({}, fixture, bosses)
    expect(result.totalPatterns).toBe(12)
    expect(result.matchedPatterns).toBe(12)
    expect(result.candidates).toEqual([
      { nightlordId: 'C', count: 5, probability: 5 / 12 },
      { nightlordId: 'B', count: 4, probability: 4 / 12 },
      { nightlordId: 'A', count: 3, probability: 3 / 12 },
    ])
    expect(result.recommendedAttributes).toEqual([])
    expect(result.avoidAttributes).toEqual([])
  })

  it('intersects selected clues and computes viable choices while omitting each field itself', () => {
    const result = predictNightlords({ shiftingEarth: 'base', night1: 'knight' }, fixture, bosses)
    expect(result.matchedPatterns).toBe(5)
    expect(result.candidates).toEqual([
      { nightlordId: 'A', count: 3, probability: 3 / 5 },
      { nightlordId: 'B', count: 2, probability: 2 / 5 },
    ])
    expect(result.options).toEqual({
      shiftingEarth: [
        { value: 'base', count: 5 },
        { value: 'hollow', count: 4 },
      ],
      night1: [
        { value: 'knight', count: 5 },
        { value: 'wolf', count: 2 },
      ],
      night2: [
        { value: 'dragon', count: 4 },
        { value: 'mohg', count: 1 },
      ],
      specialEvent: [
        { value: 'none', count: 4 },
        { value: 'raid', count: 1 },
      ],
    })
    expect(result.recommendedAttributes).toEqual(['holy'])
    expect(result.avoidAttributes).toEqual(['fire'])

    const raid = predictNightlords(
      { shiftingEarth: 'base', night1: 'knight', night2: 'dragon', specialEvent: 'raid' },
      fixture,
      bosses,
    )
    expect(raid.candidates).toEqual([{ nightlordId: 'B', count: 1, probability: 1 }])
  })

  it('allows recovery from contradictory clues without producing a probability or recommendation', () => {
    const result = predictNightlords({ shiftingEarth: 'hollow', night2: 'dragon' }, fixture, bosses)
    expect(result.matchedPatterns).toBe(0)
    expect(result.candidates).toEqual([])
    expect(result.recommendedAttributes).toEqual([])
    expect(result.avoidAttributes).toEqual([])
    expect(result.options).toEqual({
      shiftingEarth: [{ value: 'base', count: 6 }],
      night1: [],
      night2: [{ value: 'mohg', count: 5 }],
      specialEvent: [],
    })
  })

  it('counts matches in additional night bosses without counting a map twice', () => {
    const dataset: NightlordPatternDataset = {
      ...fixture,
      extraBossesByRow: { 0: [1, 1], 1: [0, 0], 2: [null, 1] },
    }
    const extraOnly = predictNightlords(
      { shiftingEarth: 'base', night1: 'wolf', night2: 'mohg' },
      dataset,
      bosses,
    )
    expect(extraOnly.totalPatterns).toBe(12)
    expect(extraOnly.matchedPatterns).toBe(5)
    expect(extraOnly.candidates).toEqual([
      { nightlordId: 'A', count: 3, probability: 3 / 5 },
      { nightlordId: 'B', count: 2, probability: 2 / 5 },
    ])
    expect(extraOnly.options.night1).toEqual([
      { value: 'knight', count: 4 },
      { value: 'wolf', count: 5 },
    ])
    expect(extraOnly.options.night2).toEqual([
      { value: 'dragon', count: 5 },
      { value: 'mohg', count: 5 },
    ])

    const repeatedPrimary = predictNightlords(
      { night1: 'knight', night2: 'dragon' },
      dataset,
      bosses,
    )
    expect(repeatedPrimary.matchedPatterns).toBe(4)
    expect(repeatedPrimary.candidates).toEqual([
      { nightlordId: 'A', count: 3, probability: 3 / 4 },
      { nightlordId: 'B', count: 1, probability: 1 / 4 },
    ])
    expect(repeatedPrimary.options.night1).toEqual([
      { value: 'knight', count: 4 },
      { value: 'wolf', count: 5 },
    ])
  })

  it('matches the versioned corpus coverage and preserves the source base/DLC split', () => {
    const result = predictNightlords()
    const full = nightlordPatterns.coverage === 'full-520'
    expect(result.totalPatterns).toBe(full ? 520 : 320)
    expect(result.matchedPatterns).toBe(result.totalPatterns)
    expect(result.candidates).toHaveLength(full ? 10 : 8)
    const totals = { base: 0, deepExpansion: 0, dlcNightlords: 0 }
    for (const [nightlord, , , , , count, deepOnly] of nightlordPatterns.rows) {
      const id = nightlordPatterns.nightlords[nightlord]
      if (id === 'Harmonia' || id === 'Straghess') totals.dlcNightlords += count
      else if (deepOnly) totals.deepExpansion += count
      else totals.base += count
    }
    expect(totals).toEqual({
      base: 320,
      deepExpansion: full ? 80 : 0,
      dlcNightlords: full ? 120 : 0,
    })
    expect(
      result.candidates.reduce((sum, candidate) => sum + candidate.probability, 0),
    ).toBeCloseTo(1)
  })
})
