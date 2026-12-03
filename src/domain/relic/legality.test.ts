import { describe, expect, it } from 'vitest'
import { checkRelicLegality } from './legality'
import type { Relic } from './types'

function makeRelic(overrides: Partial<Relic> = {}): Relic {
  return {
    stableInstanceId: 'USERDATA_00/c0800001',
    itemId: 202,
    kind: 'normal',
    color: 'red',
    quality: 'grand',
    positiveEffects: [7_001_402, 7_001_000, 7_000_700],
    negativeEffects: [],
    effectSlots: [
      { positive: 7_001_402, negative: null },
      { positive: 7_001_000, negative: null },
      { positive: 7_000_700, negative: null },
    ],
    rawReference: { slotId: 'USERDATA_00', handle: 0xc0800001, stateIndex: 0, entryIndex: 0 },
    ...overrides,
  }
}

describe('checkRelicLegality', () => {
  it('accepts a valid 3-effect normal relic in official sortId order', () => {
    // 7001402 (Physical Attack +2), 7001000 (Poise +1), 7000700 (Arcane +1)
    const initial = checkRelicLegality(makeRelic())
    const ordered = initial.expectedPositiveOrder ?? [7_001_402, 7_001_000, 7_000_700]
    const valid = checkRelicLegality(
      makeRelic({
        positiveEffects: ordered.filter((id): id is number => id !== null),
        effectSlots: ordered.map((positive) => ({ positive, negative: null })),
      }),
    )
    expect(valid.legal).toBe(true)
    expect(valid.issues).toEqual([])
  })

  it('flags out-of-order positive effects while reporting the expected official order', () => {
    const initial = checkRelicLegality(makeRelic())
    const ordered = (initial.expectedPositiveOrder ?? [7_001_402, 7_001_000, 7_000_700]).filter(
      (id): id is number => id !== null,
    )
    const reversed = [...ordered].reverse()
    const result = checkRelicLegality(
      makeRelic({
        positiveEffects: reversed,
        effectSlots: reversed.map((positive) => ({ positive, negative: null })),
      }),
    )
    expect(result.legal).toBe(false)
    expect(result.issues.some((issue) => issue.code === 'effects-not-sorted')).toBe(true)
    expect(result.expectedPositiveOrder).toEqual(ordered)
  })

  it('flags deep-only effects or curses placed on an ordinary relic', () => {
    const result = checkRelicLegality(
      makeRelic({
        itemId: 202,
        positiveEffects: [6_001_401, 7_001_000, 7_000_700],
        negativeEffects: [6_820_000],
        effectSlots: [
          { positive: 6_001_401, negative: 6_820_000 },
          { positive: 7_001_000, negative: null },
          { positive: 7_000_700, negative: null },
        ],
      }),
    )
    expect(result.legal).toBe(false)
    expect(result.issues.some((issue) => issue.code === 'effect-not-in-pool')).toBe(true)
    expect(result.issues.some((issue) => issue.code === 'curse-must-empty')).toBe(true)
  })

  it('flags duplicate compatibilityId conflicts on the same relic', () => {
    // 7001401 (Physical Attack +1) and 7001402 (Physical Attack +2) share the same compatibilityId.
    const result = checkRelicLegality(
      makeRelic({
        itemId: 202,
        positiveEffects: [7_001_401, 7_001_402, 7_001_000],
        effectSlots: [
          { positive: 7_001_401, negative: null },
          { positive: 7_001_402, negative: null },
          { positive: 7_001_000, negative: null },
        ],
      }),
    )
    expect(result.legal).toBe(false)
    expect(result.issues.some((issue) => issue.code === 'effect-conflict')).toBe(true)
  })

  it('flags illegal internal base template IDs (20000-30035)', () => {
    const result = checkRelicLegality(
      makeRelic({
        itemId: 30009,
        kind: 'deep',
      }),
    )
    expect(result.legal).toBe(false)
    expect(result.issues.some((issue) => issue.code === 'illegal-id-range')).toBe(true)
  })

  it('accepts fixed named relics like Wylder Earring (#11001)', () => {
    const result = checkRelicLegality(
      makeRelic({
        itemId: 11001,
        color: 'red',
        source: 'fixed',
        positiveEffects: [11_000, 7_010_500, 7_100_100],
        effectSlots: [
          { positive: 11_000, negative: null },
          { positive: 7_010_500, negative: null },
          { positive: 7_100_100, negative: null },
        ],
      }),
    )
    expect(result.legal).toBe(true)
    expect(result.issues).toEqual([])
  })
})
