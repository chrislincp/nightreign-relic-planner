import { describe, expect, it } from 'vitest'
import { classifyRelic } from '../relic/classify'
import { checkRelicLegality } from '../relic/legality'
import type { Relic } from '../relic/types'
import { findCleanupCandidates } from './cleanup'

function relic(
  id: string,
  itemId: number,
  acquisitionId: number,
  positiveEffects: readonly number[],
  negativeEffects: readonly number[] = [],
): Relic {
  return {
    ...classifyRelic(itemId),
    stableInstanceId: id,
    itemId,
    acquisitionId,
    positiveEffects,
    negativeEffects,
    favorite: false,
    rawReference: { slotId: 'synthetic', handle: acquisitionId, stateIndex: 0, entryIndex: 0 },
  }
}

const ready = { referencesKnown: true, protectedIds: new Set<string>() }

describe('findCleanupCandidates', () => {
  it('keeps referenced and favorite duplicates and resolves an otherwise tied primary deterministically', () => {
    const early = relic('early', 100, 1, [7_000_700])
    const late = relic('late', 100, 2, [7_000_700])
    const favorite = { ...relic('favorite', 100, 3, [7_000_700]), favorite: true }
    const protectedRelic = relic('protected', 100, 4, [7_000_700])
    expect(checkRelicLegality(early).legal).toBe(true)

    expect(findCleanupCandidates([late, early], ready)).toMatchObject([
      { relic: late, keeper: early, category: 'duplicate' },
    ])
    expect(findCleanupCandidates([late, favorite, early], ready)).toMatchObject([
      { relic: early, keeper: favorite, category: 'duplicate' },
      { relic: late, keeper: favorite, category: 'duplicate' },
    ])
    expect(
      findCleanupCandidates([early, favorite, protectedRelic], {
        referencesKnown: true,
        protectedIds: new Set([protectedRelic.stableInstanceId]),
      }),
    ).toMatchObject([{ relic: early, keeper: protectedRelic, category: 'duplicate' }])

    const tied = { ...late, acquisitionId: early.acquisitionId }
    expect(findCleanupCandidates([tied, early], ready)).toMatchObject([
      { relic: tied, keeper: early, category: 'duplicate' },
    ])
  })

  it('only proposes strict coverage within the same known color and kind', () => {
    const weak = relic('red-weak', 100, 1, [7_000_700])
    const strong = relic('red-strong', 101, 2, [7_000_700, 7_001_000])
    const blue = relic('blue', 109, 3, [7_000_700])
    const illegal = relic('illegal', 102, 4, [7_000_700, 7_001_000, 999_999_999])
    expect([weak, strong, blue].every((item) => checkRelicLegality(item).legal)).toBe(true)
    expect(checkRelicLegality(illegal).legal).toBe(false)
    expect(findCleanupCandidates([blue, illegal, strong, weak], ready)).toMatchObject([
      {
        relic: weak,
        keeper: strong,
        category: 'dominated',
        evidence: { additionalPositiveCount: 1, higherTierCount: 0, fewerNegativeCount: 0 },
      },
    ])
    expect(findCleanupCandidates([weak, illegal, blue], ready)).toEqual([])
    expect(findCleanupCandidates([weak, strong], { ...ready, referencesKnown: false })).toEqual([])
  })

  it('forbids a replacement that introduces a different curse, even if its positive set is larger', () => {
    const weak = relic('deep-weak', 2_000_000, 1, [6_001_400], [6_820_000])
    const compatible = relic('deep-strong', 2_000_001, 2, [6_001_400, 6_003_000], [6_820_000])
    const differentCurse = relic(
      'different-curse',
      2_000_001,
      3,
      [6_001_400, 6_003_000],
      [6_820_100],
    )
    expect([weak, compatible, differentCurse].every((item) => checkRelicLegality(item).legal)).toBe(
      true,
    )
    expect(findCleanupCandidates([differentCurse, weak], ready)).toEqual([])
    expect(findCleanupCandidates([compatible, weak], ready)).toMatchObject([
      { relic: weak, keeper: compatible, category: 'dominated' },
    ])
  })

  it('substitutes supported scalar tiers and keeps named relics', () => {
    const lowTier = relic('tier-one', 100, 1, [7_001_401])
    const highTier = relic('tier-two', 100, 2, [7_001_402])
    const named = relic('named-one', 11_001, 3, [11_000, 7_010_500, 7_100_100])
    const namedCopy = { ...named, stableInstanceId: 'named-two', acquisitionId: 4 }
    expect([lowTier, highTier, named].every((item) => checkRelicLegality(item).legal)).toBe(true)
    expect(findCleanupCandidates([lowTier, highTier, named, namedCopy], ready)).toMatchObject([
      {
        relic: lowTier,
        keeper: highTier,
        category: 'dominated',
        evidence: { additionalPositiveCount: 0, higherTierCount: 1, fewerNegativeCount: 0 },
      },
    ])
  })
})
