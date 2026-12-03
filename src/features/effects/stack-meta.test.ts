import { describe, expect, it } from 'vitest'
import { gameRules } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import { effectStackBadge, evaluateBuildUiSummary } from './stack-meta'

function makeRelic(
  id: string,
  positiveEffects: readonly number[],
  negativeEffects: readonly number[] = [],
): Relic {
  return {
    stableInstanceId: id,
    itemId: 100,
    kind: 'normal',
    color: 'red',
    quality: 'grand',
    positiveEffects,
    negativeEffects,
    source: 'random',
    rawReference: { slotId: 'USERDATA_00', handle: 1, stateIndex: 1, entryIndex: 1 },
  }
}

describe('effect stacking UI metadata and summary', () => {
  it('distinguishes verified, provisional community, and unknown stacking rules', () => {
    expect(effectStackBadge(gameRules.effects.get(11_000))).toMatchObject({
      tone: 'verified-cap',
      suggestLimitOne: true,
    })
    expect(effectStackBadge(gameRules.effects.get(7_000_002))).toMatchObject({
      tone: 'verified-ok',
      suggestLimitOne: false,
    })
    expect(effectStackBadge(gameRules.effects.get(6_610_400))).toMatchObject({
      tone: 'provisional-ok',
      suggestLimitOne: false,
    })
    expect(effectStackBadge(gameRules.effects.get(7_000_090))).toMatchObject({
      tone: 'provisional-cap',
      suggestLimitOne: true,
    })
    expect(effectStackBadge(gameRules.effects.get(7_100_100))).toMatchObject({
      tone: 'provisional-cap',
      suggestLimitOne: true,
    })
    expect(effectStackBadge(gameRules.effects.get(7_120_000))).toMatchObject({
      tone: 'first',
      suggestLimitOne: true,
    })
    expect(effectStackBadge(undefined)).toMatchObject({
      tone: 'muted',
      suggestLimitOne: false,
    })
  })

  it('flags verified overflow, provisional cap overflow, wrong-hero effects, and curses with slot sources', () => {
    const slots = [
      {
        slotIndex: 0,
        label: '普通槽 1',
        shortLabel: '普1',
        occupied: true,
        relic: makeRelic('r1', [11_000, 7_100_100, 7_000_090]),
      },
      {
        slotIndex: 1,
        label: '普通槽 2',
        shortLabel: '普2',
        occupied: true,
        relic: makeRelic('r2', [7_033_200, 7_100_100, 6_610_400], [6_820_000]),
      },
      {
        slotIndex: 2,
        label: '普通槽 3',
        shortLabel: '普3',
        occupied: true,
        relic: makeRelic('r3', [7_100_110, 6_610_400]),
      },
    ]

    const wylder = evaluateBuildUiSummary(slots, 1)
    expect(wylder.verifiedOverflowTotal).toBe(1)
    // 7100100 repeated twice (same tier +0), while 7100110 (+1) is a separate tier and 6610400 is additive!
    expect(wylder.provisionalOverflowTotal).toBe(1)
    expect(wylder.wrongHeroTotal).toBe(0)
    expect(wylder.curses).toHaveLength(1)
    expect(wylder.curses[0]).toMatchObject({ slotIndex: 1, slotShort: '普2', effectId: 6_820_000 })

    // Switching hero to Ironeye (3) flags both Wylder-only skill charge effects as wrong-hero
    const ironeye = evaluateBuildUiSummary(slots, 3)
    expect(ironeye.wrongHeroTotal).toBe(2)
  })
})
