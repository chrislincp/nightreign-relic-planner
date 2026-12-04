import { describe, expect, it } from 'vitest'
import type { EffectDefinition } from '../src/domain/effect/types'
import type { Relic } from '../src/domain/relic/types'
import { solve } from '../src/domain/solver'
import type {
  MatchStrategy,
  SolveInput,
  SolveTarget,
  StackingOverflowPolicy,
} from '../src/domain/solver/types'
import type { Vessel, VesselSlot } from '../src/domain/vessel/types'

const VERSION = 'qa-synthetic-rules'
const POSITIVE_IDS = [101, 102, 103, 104, 105] as const
const CURSE_IDS = [201, 202] as const
const ORDERED_GROUP = 'first-occurrence'
const PER_TIER_GROUP = 'per-tier'
const CAPPED_GROUP = 'both-polarities'
const MIXED_GROUP = 'provisional-capped'
const overflowPolicies = ['warn', 'penalize', 'forbid'] as const satisfies StackingOverflowPolicy[]

function definition(effectId: number, overrides: Partial<EffectDefinition> = {}): EffectDefinition {
  return {
    dataVersion: VERSION,
    effectId,
    polarity: 'positive',
    localizations: {},
    applicableHeroes: 'any',
    confidence: 'verified',
    conditions: [],
    evidence: ['Synthetic scenario'],
    stackRule: 'additive',
    ...overrides,
  }
}

const effects = [
  definition(101, {
    stackRule: 'first',
    stackGroup: ORDERED_GROUP,
    tier: 1,
    conditions: ['night'],
  }),
  definition(102, { stackRule: 'first', stackGroup: ORDERED_GROUP, tier: 2 }),
  definition(103, { applicableHeroes: [2] }),
  definition(104, { stackRule: 'capped-per-tier', stackGroup: PER_TIER_GROUP, cap: 1, tier: 1 }),
  definition(105, { stackRule: 'capped-per-tier', stackGroup: PER_TIER_GROUP, cap: 1, tier: 2 }),
  definition(106, { stackRule: 'capped', stackGroup: CAPPED_GROUP, cap: 1 }),
  definition(107, {
    stackRule: 'capped',
    stackGroup: MIXED_GROUP,
    cap: 1,
    confidence: 'provisional',
  }),
  definition(108, { stackRule: 'unknown', stackGroup: MIXED_GROUP, conditions: ['night'] }),
  definition(201, { polarity: 'negative', stackRule: 'additive' }),
  definition(202, { polarity: 'negative', stackRule: 'additive' }),
  definition(203, { polarity: 'negative', stackRule: 'capped', stackGroup: CAPPED_GROUP, cap: 2 }),
]
const verifiedStackGroups = [
  { polarity: 'positive', stackGroup: ORDERED_GROUP },
  { polarity: 'positive', stackGroup: PER_TIER_GROUP },
] as const

interface World {
  night: boolean
  heroId: number
}

// Enumerate plausible worlds directly and resolve first occurrence by native position.
// This oracle never calls production matching, rule evaluation, sorting or search helpers.
function concreteWorld(relics: readonly Relic[], { night, heroId }: World) {
  const positive = relics.flatMap((relic) => relic.positiveEffects)
  const eligible = positive.filter((id) => (id !== 101 || night) && (id !== 103 || heroId === 2))
  const first = eligible.findIndex((id) => id === 101 || id === 102)
  const cancelledByOrder = positive.flatMap((id, position) => {
    if ((id !== 101 && id !== 102) || (id === 101 && !night)) return []
    const earlier = positive
      .slice(0, position)
      .some((other) => other === 102 || (other === 101 && night))
    return earlier ? [position] : []
  })
  const effective = eligible.filter((id, index) => (id !== 101 && id !== 102) || index === first)
  const curses = relics.flatMap((relic) => relic.negativeEffects)
  return {
    firstWinner: eligible[first],
    positive: effective.filter(
      (id, index) => ![104, 105, 106].includes(id) || effective.indexOf(id) === index,
    ),
    negative: curses.filter(
      (id, index) =>
        id !== 203 || curses.slice(0, index).filter((previous) => previous === id).length < 2,
    ),
    cancelledByOrder,
  }
}

function matchingIds({ selector }: SolveTarget): readonly number[] {
  if ('effectId' in selector) return [selector.effectId]
  if ('effectIds' in selector) return selector.effectIds
  const group = selector.stackGroup === ORDERED_GROUP ? [101, 102] : [104, 105]
  return selector.tiers ? group.filter((_id, index) => selector.tiers?.includes(index + 1)) : group
}

function evaluate(input: SolveInput, relics: readonly Relic[]) {
  const { heroId, contextConditions, curseWeight, wasteWeight } = input
  const positive = relics.flatMap((relic) => relic.positiveEffects)
  const worlds = (
    contextConditions?.night === undefined ? [false, true] : [contextConditions.night]
  ).map((night) => concreteWorld(relics, { night, heroId }))
  const negative = relics.flatMap((relic) => relic.negativeEffects)
  if (input.banCurses && negative.length) return

  // Closed-form counts for the synthetic rules, independent of production buckets/pruning.
  const night = contextConditions?.night
  const surplus = (occurrences: number, cap: number) => Math.max(0, occurrences - cap)
  const occurrences = (id: number) => positive.filter((present) => present === id).length
  const mixedBucket = positive.includes(108) && night !== false
  const overflowCount =
    surplus(occurrences(102) + (night === true ? occurrences(101) : 0), 1) +
    surplus(occurrences(104), 1) +
    surplus(occurrences(105), 1) +
    surplus(occurrences(106), 1) +
    (mixedBucket ? 0 : surplus(occurrences(107), 1)) +
    surplus(negative.filter((id) => id === 203).length, 2)
  if (input.stackingOverflowPolicy === 'forbid' && overflowCount) return
  const overflowPenalty =
    input.stackingOverflowPolicy === 'penalize'
      ? overflowCount * (input.overflowPenaltyWeight ?? 12)
      : 0

  const targets = input.targets.map((target) => {
    const ids = matchingIds(target)
    const polarity = target.selector.polarity
    const appearances = (values: readonly number[]) =>
      values.filter((id) => ids.includes(id)).length
    const raw = appearances(polarity === 'negative' ? negative : positive)
    const counts = worlds.map((world) => appearances(world[polarity]))
    const effective = Math.min(...counts)
    const possibleEffective = Math.max(...counts)
    const lower = target.basis === 'raw' ? raw : effective
    const upper = target.basis === 'raw' ? raw : possibleEffective
    return {
      passes:
        (!target.excludeRaw || raw === 0) &&
        lower >= (target.min ?? 0) &&
        upper <= (target.max ?? Infinity),
      raw,
      effective,
      possibleEffective,
      preferenceScore: (target.preferWeight ?? 0) * lower,
      avoidancePenalty: (target.avoidWeight ?? 0) * upper,
    }
  })
  if (targets.some((target) => !target.passes)) return
  const wastedCount = worlds[0].cancelledByOrder.filter((position) =>
    worlds.every((world) => world.cancelledByOrder.includes(position)),
  ).length
  const cursePenalty = curseWeight * negative.length
  const wastePenalty = wasteWeight * wastedCount
  const demanded = input.targets.map(
    ({ min, preferWeight, excludeRaw }) => !excludeRaw && Boolean(min || preferWeight),
  )
  const demanding = input.targets.filter((_, index) => demanded[index])
  const rawMatches = targets.filter((_, index) => demanded[index]).map(({ raw }) => raw)
  const slotTargetHits = relics.map((relic) => {
    return demanding.filter((target) => {
      const ids = matchingIds(target)
      const values =
        target.selector.polarity === 'negative' ? relic.negativeEffects : relic.positiveEffects
      return values.some((id) => ids.includes(id))
    }).length
  })
  return {
    firstWinners: worlds.map(({ firstWinner }) => firstWinner),
    coveredTargetCount: rawMatches.filter((count) => count > 0).length,
    desiredTargetCount: rawMatches.length,
    targetOccurrenceCount: rawMatches.reduce((sum, count) => sum + count, 0),
    slotTargetHits,
    score:
      targets.reduce((s, item) => s + item.preferenceScore - item.avoidancePenalty, 0) -
      cursePenalty -
      wastePenalty -
      overflowPenalty,
    targets: targets.map(({ passes, ...target }) => {
      expect(passes).toBe(true)
      return target
    }),
    curseCount: negative.length,
    cursePenalty,
    wastedCount,
    wastePenalty,
    overflowCount,
    overflowPenalty,
  }
}

function oracle(input: SolveInput) {
  type Score = Omit<NonNullable<ReturnType<typeof evaluate>>, 'firstWinners'>
  const all: (Score & { identity: string; vesselId: number; ids: string[] })[] = []
  for (const vessel of input.vessels) {
    if (
      !vessel.heroEligibility.includes(input.heroId) ||
      vessel.unlockState !== 'unlocked' ||
      input.locks.some((lock) => lock.vesselId !== vessel.vesselId)
    )
      continue
    const slots =
      input.mode === 'deep' ? vessel.normalSlots.concat(vessel.deepSlots) : vessel.normalSlots
    if (slots.some(({ unlockState }) => unlockState !== 'unlocked')) continue

    function enumerate(tuple: Relic[]) {
      if (tuple.length === slots.length) {
        const ids = tuple.map((relic) => relic.stableInstanceId)
        if (!input.requiredInstanceIds.every((id) => ids.includes(id))) return
        const evaluation = evaluate(input, tuple)
        if (!evaluation) return
        const { firstWinners, ...score } = evaluation
        // This fixture has one conditional first effect, so its winner in each world
        // fully distinguishes the possible outcomes of different slot assignments.
        const { vesselId } = vessel
        const identity = JSON.stringify([vesselId, [...ids].sort(), firstWinners])
        all.push({ ...score, identity, vesselId, ids })
        return
      }
      const slot = slots[tuple.length]
      const locked = input.locks.find(({ slotId }) => slotId === slot.id)
      for (const relic of input.relics) {
        if (
          relic.kind !== slot.kind ||
          relic.color === 'unknown' ||
          (slot.colors !== 'any' && !slot.colors.includes(relic.color)) ||
          relic.rawReference.slotId !== input.slotId ||
          tuple.includes(relic) ||
          (locked && locked.stableInstanceId !== relic.stableInstanceId)
        )
          continue
        enumerate([...tuple, relic])
      }
    }
    enumerate([])
  }
  const seen = new Set<string>()
  return all
    .sort((a, b) => {
      if (input.matchStrategy === 'quantity' && a.targetOccurrenceCount !== b.targetOccurrenceCount)
        return b.targetOccurrenceCount - a.targetOccurrenceCount
      if (a.coveredTargetCount !== b.coveredTargetCount)
        return b.coveredTargetCount - a.coveredTargetCount
      const aHits = [...a.slotTargetHits].sort((first, second) => second - first)
      const bHits = [...b.slotTargetHits].sort((first, second) => second - first)
      for (let index = 0; index < aHits.length; index++) {
        if (aHits[index] !== bHits[index]) return bHits[index] - aHits[index]
      }
      if (a.score !== b.score) return b.score - a.score
      if (a.vesselId !== b.vesselId) return a.vesselId - b.vesselId
      for (let i = 0; i < a.ids.length; i++) {
        if (a.ids[i] !== b.ids[i]) return a.ids[i] < b.ids[i] ? -1 : 1
      }
      return 0
    })
    .flatMap(({ identity, ...entry }) => {
      if (seen.has(identity)) return []
      seen.add(identity)
      return [entry]
    })
    .slice(0, input.k)
}

function generatedInput(seed: number, trial: number): SolveInput {
  function next(upper: number) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) % upper
  }
  const heroId = (trial % 2) + 1
  const fixtureIds = ['z', 'a', 'aa', 'b', '中', 'ab', 'a-b', 'a中', 'b-a', 'z1']
  const relics = fixtureIds.map((stableInstanceId, index): Relic => ({
    stableInstanceId,
    itemId: 100,
    kind: index < 5 || index === 9 ? 'normal' : 'deep',
    color: next(4) === 0 ? 'green' : 'red',
    quality: 'grand',
    positiveEffects: POSITIVE_IDS.filter(() => next(2) === 1),
    negativeEffects: CURSE_IDS.filter(() => next(4) === 1),
    rawReference: {
      slotId: index === 9 ? 'other' : 'main',
      handle: index,
      stateIndex: index,
      entryIndex: index,
    },
  }))
  const vessels = [12, 2, 20, 1].map((vesselId): Vessel => {
    const slots = (kind: 'normal' | 'deep'): VesselSlot[] =>
      [0, 1, 2].map((index) => ({
        id: kind + index,
        kind,
        colors: vesselId === 12 && index !== 2 ? ['red'] : 'any',
        unlockState: 'unlocked',
      }))
    return {
      vesselId,
      heroEligibility: vesselId === 1 ? [3] : [1, 2],
      unlockState: vesselId === 20 ? 'unknown' : 'unlocked',
      normalSlots: slots('normal'),
      deepSlots: slots('deep'),
    }
  })
  const targets: SolveTarget[] = [
    {
      selector:
        trial % 2 === 0
          ? { stackGroup: ORDERED_GROUP, tiers: [2], polarity: 'positive' }
          : { effectIds: [101, 102], polarity: 'positive' },
      basis: 'effective',
      preferWeight: next(3),
      max: trial % 7 === 1 ? 0 : 1,
    },
    {
      selector: { stackGroup: PER_TIER_GROUP, polarity: 'positive' },
      basis: 'effective',
      min: next(2),
      preferWeight: next(4),
    },
    { selector: { effectId: 103, polarity: 'positive' }, basis: 'effective', avoidWeight: next(3) },
    {
      selector:
        trial % 3 !== 0
          ? { effectIds: [201, 202], polarity: 'negative' }
          : { effectId: 201, polarity: 'negative' },
      basis: 'raw',
      excludeRaw: trial % 9 === 2,
      avoidWeight: next(3),
    },
    {
      selector: { effectId: 202, polarity: 'negative' },
      basis: 'effective',
      max: trial % 5 === 0 ? 1 : undefined,
      avoidWeight: next(2),
    },
    {
      selector: { effectIds: [101, 103, 101], polarity: 'positive' },
      basis: 'raw',
      max: trial % 6 === 0 ? 2 : undefined,
      preferWeight: next(3),
    },
  ]
  return {
    sourceSaveFingerprint: 'synthetic',
    slotId: 'main',
    heroId,
    heroUnlockState: 'unlocked',
    mode: trial % 3 === 0 ? 'deep' : 'normal',
    relics,
    vessels,
    dataVersion: VERSION,
    definitions: effects,
    verifiedStackGroups,
    contextConditions: trial % 4 ? { night: trial % 4 === 1 } : undefined,
    locks: trial % 4 === 1 ? [{ vesselId: 2, slotId: 'normal1', stableInstanceId: 'a' }] : [],
    requiredInstanceIds: trial % 6 === 3 ? ['b'] : [],
    targets,
    banCurses: trial % 11 === 2,
    curseWeight: next(3),
    wasteWeight: next(3),
    k: ([10, 20, 50, 100] as const)[trial % 4],
    budgetMs: 1000,
  }
}

describe('independent exhaustive oracle', () => {
  it('ranks full coverage or total occurrences among feasible six-slot plans', async () => {
    const base = generatedInput(1, 2)
    const inventories: [string, Relic['kind'], Relic['color'], number[]][] = [
      ['normal-a', 'normal', 'red', []],
      ['normal-b', 'normal', 'red', []],
      ['normal-c', 'normal', 'blue', []],
      ['deep-three', 'deep', 'red', [101, 102, 103]],
      ['deep-two', 'deep', 'red', [101, 102]],
      ['deep-quantity', 'deep', 'blue', [101, 102, 104]],
      ['deep-coverage', 'deep', 'blue', [104, 105]],
    ]
    const relics = inventories.map(([id, kind, color, positiveEffects], index): Relic => ({
      ...base.relics[index],
      stableInstanceId: id,
      kind,
      color,
      positiveEffects,
      negativeEffects: [],
    }))
    const vessel = base.vessels[1]
    const byColor = (slots: readonly VesselSlot[]): VesselSlot[] =>
      slots.map((slot, index) => ({ ...slot, colors: [index === 2 ? 'blue' : 'red'] }))
    const targets = POSITIVE_IDS.map((effectId): SolveTarget => ({
      selector: { effectId, polarity: 'positive' },
      basis: 'raw',
      ...(effectId === 105 ? { preferWeight: 1 } : { min: 1 }),
    }))
    const input: SolveInput = {
      ...base,
      mode: 'deep',
      relics,
      vessels: [
        {
          ...vessel,
          normalSlots: byColor(vessel.normalSlots),
          deepSlots: byColor(vessel.deepSlots),
        },
      ],
      locks: [{ vesselId: vessel.vesselId, slotId: 'normal0', stableInstanceId: 'normal-a' }],
      requiredInstanceIds: ['deep-three'],
      targets,
    }
    for (const matchStrategy of [undefined, 'coverage', 'quantity'] as const) {
      for (const variant of ['optional', 'required', 'capped']) {
        const configured = {
          ...input,
          matchStrategy,
          targets: targets.map((target, index) => {
            if (variant === 'required' && index === 4) return { ...target, min: 1 }
            if (variant === 'capped' && index === 0) return { ...target, max: 2 }
            return target
          }),
        }
        const { status, results } = await solve(configured, { now: () => 0 })
        const expected = oracle(configured)
        expect(status).toBe('exact')
        expect(results.map(({ build }) => build.orderedSlotAssignments)).toEqual(
          expected.map(({ ids }) => ids),
        )
        const prefersQuantity = variant === 'optional' && matchStrategy === 'quantity'
        expect(results[0]).toMatchObject({
          coveredTargetCount: prefersQuantity ? 4 : 5,
          desiredTargetCount: 5,
          targetOccurrenceCount: prefersQuantity ? 8 : 7,
        })
        expect([...results[0].slotTargetHits].sort((a, b) => b - a)).toEqual([
          3,
          prefersQuantity ? 3 : 2,
          2,
          0,
          0,
          0,
        ])
        if (variant !== 'optional') {
          expect(
            results.every(({ build }) => !build.orderedSlotAssignments.includes('deep-quantity')),
          ).toBe(true)
        }
      }
    }
  })

  it('ranks a three-group relic ahead of two two-group relics and preserves raw limits', async () => {
    const base = generatedInput(1, 2)
    const inventory = [
      { id: 'z-concentrated', color: 'red', effects: [102, 104, 105], curses: [201] },
      { id: 'a-spread-red', color: 'red', effects: [101, 104], curses: [] },
      { id: 'a-spread-green', color: 'green', effects: [103, 105], curses: [] },
      { id: 'z-single', color: 'green', effects: [103], curses: [] },
      { id: 'neutral', color: 'blue', effects: [], curses: [] },
      { id: 'duplicate', color: 'blue', effects: [103], curses: [] },
    ] as const
    const relics = inventory.map(({ id, color, effects, curses }, index): Relic => ({
      ...base.relics[index],
      kind: 'normal',
      stableInstanceId: id,
      color,
      positiveEffects: effects,
      negativeEffects: curses,
    }))
    const vessel = base.vessels[1]
    const normalSlots = vessel.normalSlots.map((slot, index): VesselSlot => ({
      ...slot,
      colors: [(['green', 'blue', 'red'] as const)[index]],
    }))
    const input: SolveInput = {
      ...base,
      relics,
      vessels: [{ ...vessel, normalSlots }],
      banCurses: false,
      curseWeight: 9,
      targets: [
        {
          selector: { effectIds: [101, 102, 102], polarity: 'positive' },
          basis: 'raw',
          min: 1,
        },
        { selector: { effectId: 104, polarity: 'positive' }, basis: 'raw', min: 1 },
        { selector: { effectId: 105, polarity: 'positive' }, basis: 'raw', min: 1, max: 1 },
        { selector: { effectId: 103, polarity: 'positive' }, basis: 'raw', min: 1, max: 1 },
        { selector: { effectId: 201, polarity: 'negative' }, basis: 'raw', avoidWeight: 1 },
        { selector: { effectId: 102, polarity: 'positive' }, basis: 'raw', max: 1 },
        {
          selector: { effectId: 202, polarity: 'negative' },
          basis: 'raw',
          excludeRaw: true,
          preferWeight: 1,
        },
      ],
    }
    const expected = oracle(input)
    expect(expected.map(({ slotTargetHits }) => slotTargetHits)).toEqual([
      [1, 0, 3],
      [2, 0, 2],
    ])
    expect(expected.map(({ score }) => score)).toEqual([-10, 0])
    for (const ordered of [input, { ...input, relics: [...relics].reverse() }]) {
      const result = await solve(ordered, { now: () => 0 })
      expect(result.status).toBe('exact')
      expect(
        result.results.map(({ build, slotTargetHits, score }) => ({
          ids: build.orderedSlotAssignments,
          slotTargetHits,
          score,
        })),
      ).toEqual(expected.map(({ ids, slotTargetHits, score }) => ({ ids, slotTargetHits, score })))
    }
  })

  it('matches wide target vectors and falls back to score for avoidance-only targets', async () => {
    const base = generatedInput(20261130, 10)
    const preferences = Array.from({ length: 200 }, (_, index): SolveTarget => ({
      selector: { effectId: POSITIVE_IDS[index % POSITIVE_IDS.length], polarity: 'positive' },
      basis: 'raw',
      preferWeight: 1,
    }))
    const avoidance: SolveTarget = {
      selector: { effectId: 201, polarity: 'negative' },
      basis: 'raw',
      avoidWeight: 2,
    }
    for (const targets of [[avoidance], [...preferences, avoidance]]) {
      const input: SolveInput = { ...base, banCurses: false, targets }
      const expected = oracle(input)
      const result = await solve(input, { now: () => 0 })
      expect(result.status).toBe('exact')
      expect(
        result.results.map(({ build, slotTargetHits, score }) => ({
          vesselId: build.vesselId,
          ids: build.orderedSlotAssignments,
          slotTargetHits,
          score,
        })),
      ).toEqual(
        expected.map(({ vesselId, ids, slotTargetHits, score }) => ({
          vesselId,
          ids,
          slotTargetHits,
          score,
        })),
      )
    }
  })

  it.each(['coverage', 'quantity'] as const)(
    'enforces effective limits and counts overlapping raw groups with %s ranking',
    async (matchStrategy) => {
      const base = generatedInput(1, 2)
      const relics = [101, 102, 105].map((effectId, index) => ({
        ...base.relics[index],
        positiveEffects: [effectId],
        negativeEffects: [],
      }))
      const input: SolveInput = {
        ...base,
        matchStrategy,
        contextConditions: undefined,
        relics,
        vessels: base.vessels.filter(({ vesselId }) => vesselId === 2),
        targets: [
          {
            selector: { effectIds: [101, 102], polarity: 'positive' },
            basis: 'effective',
            min: 1,
            max: 1,
            preferWeight: 3,
          },
          {
            selector: { effectIds: [102, 105], polarity: 'positive' },
            basis: 'raw',
            min: 2,
            max: 2,
            avoidWeight: 1,
          },
        ],
      }
      const expected = oracle(input)
      expect(expected).toHaveLength(2)
      const result = await solve(input, { now: () => 0 })
      expect(result.status).toBe('exact')
      expect(
        result.results.every(
          ({ coveredTargetCount, targetOccurrenceCount }) =>
            coveredTargetCount === 2 && targetOccurrenceCount === 4,
        ),
      ).toBe(true)
      expect(
        result.results.map(({ build, targets, score }) => ({
          ids: build.orderedSlotAssignments,
          targets: targets.map(({ target, ...counts }) => {
            expect(input.targets).toContain(target)
            return counts
          }),
          score,
        })),
      ).toEqual(expected.map(({ ids, targets, score }) => ({ ids, targets, score })))
    },
  )

  it('fills Top-K with distinct holdings and first-rule outcomes across shared and pinned slots', async () => {
    const base = generatedInput(20261130, 2)
    function relic(
      stableInstanceId: string,
      color: Relic['color'],
      kind: Relic['kind'],
      positiveEffects: readonly number[],
    ): Relic {
      return {
        ...base.relics[0],
        stableInstanceId,
        color,
        kind,
        positiveEffects,
        negativeEffects: [],
      }
    }
    const relics = [
      ...Array.from({ length: 38 }, (_, index) =>
        relic('red-' + String(index).padStart(2, '0'), 'red', 'normal', [
          ...(index % 2 ? [102, 101] : [101, 102]),
          104,
        ]),
      ),
      relic('z-required', 'red', 'normal', [102, 101, 104]),
      relic('blue-normal', 'blue', 'normal', [105]),
      relic('green-normal', 'green', 'normal', []),
      relic('z-locked', 'red', 'deep', [104]),
      relic('deep-red', 'red', 'deep', [104]),
      relic('deep-green', 'green', 'deep', []),
      relic('deep-blue', 'blue', 'deep', []),
    ]
    const vessel = base.vessels[1]
    function slots(kind: 'normal' | 'deep', colors: VesselSlot['colors'][]): VesselSlot[] {
      return colors.map((colors, index) => ({
        id: kind + index,
        kind,
        colors,
        unlockState: 'unlocked',
      }))
    }
    const input: SolveInput = {
      ...base,
      mode: 'deep',
      k: 10,
      relics,
      vessels: [
        {
          ...vessel,
          normalSlots: slots('normal', [['red'], 'any', ['blue']]),
          deepSlots: slots('deep', [['red'], ['green'], ['blue']]),
        },
      ],
      contextConditions: { night: true },
      locks: [{ vesselId: vessel.vesselId, slotId: 'deep0', stableInstanceId: 'z-locked' }],
      requiredInstanceIds: ['z-required'],
      banCurses: false,
      wasteWeight: 0,
      targets: [],
    }
    for (const basis of ['raw', 'effective'] as const) {
      const candidate: SolveInput = {
        ...input,
        targets: [{ selector: { effectId: 102, polarity: 'positive' }, basis, min: 1 }],
      }
      const expected = oracle(candidate)
      expect(expected).toHaveLength(10)
      for (const ordered of [candidate, { ...candidate, relics: [...relics].reverse() }]) {
        const { status, results } = await solve(ordered, { now: () => 0 })
        expect(status, basis).toBe('exact')
        expect(
          results.map(({ build, dataVersion, slotIds, targets, ...row }) => {
            expect(dataVersion).toBe(candidate.dataVersion)
            expect(slotIds).toEqual(['normal0', 'normal1', 'normal2', 'deep0', 'deep1', 'deep2'])
            return {
              ...row,
              vesselId: build.vesselId,
              ids: build.orderedSlotAssignments,
              targets: targets.map(({ target, ...counts }) => {
                expect(candidate.targets).toContain(target)
                return counts
              }),
            }
          }),
          basis,
        ).toEqual(expected)
      }
    }
  })

  it('retains the late overflow-free holding through compression, score bounds and deterministic ties', async () => {
    const base = generatedInput(1847, 2)
    const fixed = { ...base.relics[0], kind: 'normal', negativeEffects: [] } as const
    const locked: Relic = {
      ...fixed,
      stableInstanceId: 'locked-red',
      color: 'red',
      positiveEffects: [106],
    }
    const blue: Relic = {
      ...fixed,
      stableInstanceId: 'normal-blue',
      color: 'blue',
      positiveEffects: [],
    }
    const candidates = Array.from({ length: 20 }, (_, index): Relic => ({
      ...locked,
      stableInstanceId: `early-${String(index).padStart(2, '0')}`,
      positiveEffects: [104, 106],
    }))
    const safe: Relic = { ...locked, stableInstanceId: 'z-safe', positiveEffects: [104] }
    const vessel = base.vessels[1]
    const input: SolveInput = {
      ...base,
      k: 10,
      relics: [locked, blue, ...candidates, safe],
      vessels: [
        {
          ...vessel,
          normalSlots: vessel.normalSlots.map((slot, index) => ({
            ...slot,
            colors: [index < 2 ? 'red' : 'blue'],
          })),
        },
      ],
      locks: [
        { vesselId: vessel.vesselId, slotId: 'normal0', stableInstanceId: locked.stableInstanceId },
      ],
      requiredInstanceIds: [blue.stableInstanceId],
      banCurses: false,
      targets: [{ selector: { effectId: 104, polarity: 'positive' }, basis: 'raw', min: 1 }],
    }
    for (const stackingOverflowPolicy of overflowPolicies) {
      const configured = { ...input, stackingOverflowPolicy }
      await expectOrderedResults(configured, 0)
      const { results } = await solve(configured, { now: () => 0 })
      expect(results).toHaveLength(stackingOverflowPolicy === 'forbid' ? 1 : 10)
      expect(results[0].build.orderedSlotAssignments[1]).toBe(
        stackingOverflowPolicy === 'warn' ? 'early-00' : safe.stableInstanceId,
      )
      expect(results[0].overflowCount).toBe(stackingOverflowPolicy === 'warn' ? 1 : 0)
    }

    // Raw hit quantity still precedes score, even with a large overflow penalty.
    const demandOverflowEffect: SolveInput = {
      ...input,
      matchStrategy: 'quantity',
      stackingOverflowPolicy: 'penalize',
      overflowPenaltyWeight: 100,
      targets: [
        ...input.targets,
        { selector: { effectId: 106, polarity: 'positive' }, basis: 'raw', preferWeight: 1 },
      ],
    }
    await expectOrderedResults(demandOverflowEffect, 0)
    const ranked = await solve(demandOverflowEffect, { now: () => 0 })
    expect(ranked.results[0].build.orderedSlotAssignments[1]).toBe('early-00')
    expect(ranked.results[0]).toMatchObject({ overflowCount: 1, overflowPenalty: 100, score: -98 })

    const impossible = await solve(
      {
        ...input,
        relics: input.relics.filter((relic) => relic !== safe),
        stackingOverflowPolicy: 'forbid',
      },
      { now: () => 0 },
    )
    expect(impossible.status).toBe('no-solution')
    expect(impossible.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'stacking-overflow' })]),
    )
  })

  it('defers provisional overflow until selected possible unknown rules can no longer change it', async () => {
    const base = generatedInput(1847, 2)
    const inventory = [
      { id: 'red-a', color: 'red', effects: [107] },
      { id: 'red-b', color: 'red', effects: [107] },
      { id: 'blue-a-safe-definition', color: 'blue', effects: [] },
      { id: 'blue-z-unknown-definition', color: 'blue', effects: [108] },
    ] as const
    const vessel = base.vessels[1]
    const input: SolveInput = {
      ...base,
      relics: inventory.map(({ id, color, effects }, index) => ({
        ...base.relics[index],
        stableInstanceId: id,
        color,
        positiveEffects: effects,
        negativeEffects: [],
      })),
      vessels: [
        {
          ...vessel,
          normalSlots: vessel.normalSlots.map((slot, index) => ({
            ...slot,
            colors: [index < 2 ? 'red' : 'blue'],
          })),
        },
      ],
      locks: [{ vesselId: vessel.vesselId, slotId: 'normal0', stableInstanceId: 'red-a' }],
      targets: [],
    }
    for (const night of [false, true, undefined]) {
      for (const stackingOverflowPolicy of overflowPolicies) {
        const contextConditions = night === undefined ? undefined : { night }
        const candidate = { ...input, contextConditions, stackingOverflowPolicy }
        await expectOrderedResults(candidate, 0)
        const { results } = await solve(candidate, { now: () => 0 })
        if (stackingOverflowPolicy === 'forbid') {
          expect(results.map(({ build }) => build.orderedSlotAssignments[2])).toEqual(
            night === false ? [] : ['blue-z-unknown-definition'],
          )
        }
      }
    }
  })

  it('rejects requirements competing for a single slot within a bounded search', async () => {
    const base = generatedInput(1847, 2)
    const redFillers = Array.from({ length: 60 }, (_, index): Relic => ({
      ...base.relics[0],
      stableInstanceId: 'filler-' + index,
      kind: index < 30 ? 'normal' : 'deep',
      color: 'red',
      positiveEffects: [300 + index],
      negativeEffects: [],
    }))
    const blueChoices = [101, 104].map((effectId): Relic => ({
      ...base.relics[0],
      stableInstanceId: 'blue-' + effectId,
      color: 'blue',
      kind: 'deep',
      positiveEffects: [effectId],
      negativeEffects: [],
    }))
    const blueFillers = Array.from({ length: 31 }, (_, index): Relic => ({
      ...blueChoices[0],
      stableInstanceId: 'blue-filler-' + index,
      positiveEffects: [500 + index],
    }))
    const vessel = base.vessels[1]
    const input: SolveInput = {
      ...base,
      budgetMs: 200,
      mode: 'deep',
      relics: [...redFillers, ...blueChoices, ...blueFillers],
      vessels: [
        {
          ...vessel,
          normalSlots: vessel.normalSlots.map((slot) => ({ ...slot, colors: ['red'] })),
          deepSlots: vessel.deepSlots.map((slot, index) => ({
            ...slot,
            colors: [index === 2 ? 'blue' : 'red'],
          })),
        },
      ],
      banCurses: false,
      contextConditions: { night: true },
      targets: [101, 104].map((effectId) => ({
        selector: { effectId, polarity: 'positive' },
        basis: 'effective',
        min: 1,
      })),
    }
    let tick = 0
    const impossible = await solve(input, { now: () => tick++ })
    expect(impossible.status).toBe('no-solution')
    expect(impossible.results).toHaveLength(0)

    const both: Relic = {
      ...blueChoices[0],
      stableInstanceId: 'blue-both',
      positiveEffects: [101, 104],
    }
    tick = 0
    const found = await solve({ ...input, relics: [...input.relics, both] }, { now: () => tick++ })
    expect(found.status).toBe('exact')
    expect(found.results).toHaveLength(input.k)
    expect(
      found.results.every(({ build }) => build.orderedSlotAssignments[5] === 'blue-both'),
    ).toBe(true)
  })

  it.each([20261130, 1847, 0x37f9ab44, 0x7f00ff10])(
    'matches complete ranked equivalence classes for seed %i',
    async (seed) => {
      for (let trial = 0; trial < 16; trial++) {
        const base = generatedInput(seed + trial * 104729, trial)
        const input = {
          ...base,
          relics: base.relics.map((relic, index) => ({
            ...relic,
            positiveEffects:
              (trial + index) % 3 === 0 ? [...relic.positiveEffects, 106] : relic.positiveEffects,
            negativeEffects:
              (trial + index) % 2 === 0 ? [...relic.negativeEffects, 203] : relic.negativeEffects,
          })),
        }
        for (const matchStrategy of ['coverage', 'quantity'] satisfies MatchStrategy[]) {
          for (const stackingOverflowPolicy of overflowPolicies) {
            const overflowPenaltyWeight = [undefined, 3, 12, 100][trial % 4]
            await expectOrderedResults(
              { ...input, matchStrategy, stackingOverflowPolicy, overflowPenaltyWeight },
              trial,
            )
          }
        }
      }
    },
  )
})

async function expectOrderedResults(input: SolveInput, trial: number) {
  const expected = oracle(input)
  for (const candidate of [
    input,
    { ...input, relics: [...input.relics].reverse(), vessels: [...input.vessels].reverse() },
  ]) {
    const result = await solve(candidate, { now: () => 0 })
    expect(result.status, 'trial ' + trial).toBe(expected.length ? 'exact' : 'no-solution')
    expect(
      result.results.map(({ build, targets, dataVersion, slotIds, ...scoring }) => {
        expect(build.sourceSaveFingerprint).toBe(input.sourceSaveFingerprint)
        expect(build.slotId).toBe(input.slotId)
        expect(build.heroId).toBe(input.heroId)
        expect(dataVersion).toBe(input.dataVersion)
        expect(slotIds).toEqual(
          input.mode === 'deep'
            ? ['normal0', 'normal1', 'normal2', 'deep0', 'deep1', 'deep2']
            : ['normal0', 'normal1', 'normal2'],
        )
        return {
          vesselId: build.vesselId,
          ids: build.orderedSlotAssignments,
          targets: targets.map(({ target, ...counts }) => {
            expect(input.targets).toContain(target)
            return counts
          }),
          ...scoring,
        }
      }),
      `${input.matchStrategy}/${input.stackingOverflowPolicy} trial ${trial}`,
    ).toEqual(expected)
  }
}
