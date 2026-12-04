import { describe, expect, it } from 'vitest'
import { gameRules } from '../effect/catalog'
import type { EffectDefinition } from '../effect/types'
import type { Relic } from '../relic/types'
import type { Vessel, VesselSlot } from '../vessel/types'
import { solve } from './index'
import type { MatchStrategy, SolveInput, SolveResult } from './types'

const VERSION = 'synthetic-r1'

function relic(
  id: string,
  positiveEffects: number[] = [],
  negativeEffects: number[] = [],
  kind: Relic['kind'] = 'normal',
): Relic {
  return {
    stableInstanceId: id,
    itemId: 100,
    kind,
    color: 'red',
    quality: 'grand',
    positiveEffects,
    negativeEffects,
    rawReference: { slotId: 'save', handle: 0, stateIndex: 0, entryIndex: 0 },
  }
}

function vessel(vesselId: number, colors: VesselSlot['colors'] = 'any'): Vessel {
  return {
    vesselId,
    heroEligibility: [1],
    unlockState: 'unlocked',
    normalSlots: [0, 1, 2].map((index) => ({
      id: 'n' + index,
      kind: 'normal',
      unlockState: 'unlocked',
      colors,
    })),
    deepSlots: [0, 1, 2].map((index) => ({
      id: 'd' + index,
      kind: 'deep',
      unlockState: 'unlocked',
      colors,
    })),
  }
}

function effect(effectId: number, specifics: Partial<EffectDefinition> = {}): EffectDefinition {
  return {
    effectId,
    polarity: 'positive',
    stackRule: 'additive',
    confidence: 'verified',
    dataVersion: VERSION,
    evidence: ['synthetic'],
    applicableHeroes: 'any',
    localizations: {},
    conditions: [],
    ...specifics,
  }
}

function input(overrides: Partial<SolveInput> = {}): SolveInput {
  return {
    sourceSaveFingerprint: 'synthetic',
    slotId: 'save',
    heroId: 1,
    heroUnlockState: 'unlocked',
    mode: 'normal',
    relics: [],
    vessels: [vessel(1)],
    dataVersion: VERSION,
    definitions: [],
    requiredInstanceIds: [],
    locks: [],
    targets: [],
    banCurses: false,
    curseWeight: 0,
    wasteWeight: 0,
    k: 10,
    budgetMs: 3000,
    ...overrides,
  }
}

function exactAssignments({ status, results }: SolveResult) {
  expect(status).toBe('exact')
  return results.map(({ build }) => build.orderedSlotAssignments)
}

describe('solve', () => {
  it('keeps warning-mode scores and diagnoses overflow-pruned searches only on exhaustion', async () => {
    const request = input({
      relics: [relic('a', [1, 1]), relic('b'), relic('c')],
      definitions: [effect(1, { stackRule: 'capped', cap: 1 })],
    })
    const baseline = await solve(request)
    expect(baseline.status).toBe('exact')
    expect(baseline.results).toMatchObject([
      { score: 0, wastedCount: 0, overflowCount: 1, overflowPenalty: 0 },
    ])
    const warn = await solve({ ...request, stackingOverflowPolicy: 'warn' })
    expect(warn.results).toEqual(baseline.results)
    const penalize = await solve({ ...request, stackingOverflowPolicy: 'penalize' })
    expect(penalize.results).toMatchObject([{ score: -12, overflowCount: 1, overflowPenalty: 12 }])

    const forbid = await solve({ ...request, stackingOverflowPolicy: 'forbid' })
    expect(forbid.status).toBe('no-solution')
    expect(forbid.statistics.leaves).toBe(0)
    expect(forbid.diagnostics.map(({ code }) => code)).toContain('stacking-overflow')
    let clock = 0
    const timedOut = await solve(
      { ...request, stackingOverflowPolicy: 'forbid', budgetMs: 1 },
      { now: () => clock++ },
    )
    expect(timedOut.status).toBe('timeout')
    expect(timedOut.diagnostics.map(({ code }) => code)).not.toContain('stacking-overflow')
  })

  it('rejects invalid overflow weights and an unsafe score range', async () => {
    const request = input({
      relics: [relic('a', [1]), relic('b', [1]), relic('c')],
      definitions: [effect(1, { stackRule: 'capped', cap: 1 })],
      stackingOverflowPolicy: 'penalize',
    })
    for (const overflowPenaltyWeight of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER]) {
      const result = await solve({ ...request, overflowPenaltyWeight })
      expect(result.status).toBe('invalid')
    }
    const free = await solve({ ...request, overflowPenaltyWeight: 0 })
    expect(free.status).toBe('exact')
    expect(free.results).toMatchObject([{ score: 0, overflowCount: 1, overflowPenalty: 0 }])
  })

  it('agrees with an exhaustive independent oracle across fixed-seed inventories, locks, and objectives', async () => {
    let seed = 20261130
    function draw(upper: number) {
      seed = (1664525 * seed + 1013904223) >>> 0
      return (seed >>> 12) % upper
    }
    for (let trial = 0; trial < 72; trial++) {
      const mode = trial % 3 === 0 ? 'deep' : 'normal'
      const items = Array.from({ length: mode === 'deep' ? 8 : 6 }, (_, i) => ({
        ...relic(
          'r' + i,
          (trial % 4 === 0 ? [1, 1, 2, 3, 4] : [1, 2, 3, 4]).filter(() => draw(3) === 0),
          draw(3) === 0 ? [5] : [],
          i >= 4 && mode === 'deep' ? 'deep' : 'normal',
        ),
        color: draw(4) ? ('red' as const) : ('green' as const),
      }))
      const vessels = [vessel(10, ['red']), vessel(2)]
      const locks = trial % 7 === 0 ? [{ vesselId: 2, slotId: 'n1', stableInstanceId: 'r1' }] : []
      const requiredInstanceIds = trial % 4 === 0 ? ['r2'] : []
      const min = draw(3)
      const max = draw(3) + 1
      const rawMax = trial % 3 === 1 ? Math.max(min, max) : undefined
      const banCurses = trial % 5 === 0
      const k = ([10, 20, 50, 100] as const)[trial % 4]
      const definitions = [
        effect(1),
        effect(2, { stackRule: 'capped', cap: 1 }),
        effect(3, { stackRule: 'strongest', stackGroup: 'tier', tier: 1 }),
        effect(4, { stackRule: 'strongest', stackGroup: 'tier', tier: 2 }),
      ]
      const forbidden = trial % 6 === 0
      const request = input({
        relics: items,
        mode,
        vessels,
        locks,
        requiredInstanceIds,
        banCurses,
        k,
        definitions,
        curseWeight: 1,
        wasteWeight: 1,
        targets: [
          {
            selector: { effectId: 1, polarity: 'positive' },
            basis: 'raw',
            min,
            max: rawMax,
            preferWeight: 4,
          },
          {
            selector: { effectId: 2, polarity: 'positive' },
            basis: 'effective',
            preferWeight: 2,
          },
          {
            selector: { effectId: 3, polarity: 'positive' },
            basis: 'effective',
            max: max === 1 ? 0 : 1,
            avoidWeight: 2,
          },
          {
            selector: { effectId: 4, polarity: 'positive' },
            basis: 'raw',
            excludeRaw: forbidden,
          },
        ],
      })

      const expected: Array<{
        vesselId: number
        ids: string[]
        score: number
        slotTargetHits: number[]
        coveredTargetCount: number
        targetOccurrenceCount: number
      }> = []
      for (const { vesselId } of vessels) {
        if (locks.length && vesselId !== 2) continue
        const current: Relic[] = []
        function enumerate(depth: number) {
          if (depth === (mode === 'deep' ? 6 : 3)) {
            if (
              requiredInstanceIds.length &&
              !current.some((item) => item.stableInstanceId === 'r2')
            )
              return
            const effects = current.flatMap((item) => item.positiveEffects)
            const additive = effects.filter((id) => id === 1).length
            const cap = Number(effects.includes(2))
            const high = effects.filter((id) => id === 4).length
            const low = effects.filter((id) => id === 3).length
            const lowEffective = Number(!high && low > 0)
            if (
              additive < min ||
              additive > (rawMax ?? Infinity) ||
              (max === 1 && lowEffective) ||
              (forbidden && high)
            )
              return
            const curses = current.filter((item) => item.negativeEffects.length).length
            if (banCurses && curses) return
            // With tied capped/strongest occurrences, the evaluator does not blame an individual duplicate.
            const wasted = high > 0 ? low : 0
            expected.push({
              vesselId,
              ids: current.map((item) => item.stableInstanceId),
              score: 4 * additive + 2 * cap - 2 * lowEffective - curses - wasted,
              coveredTargetCount: Number(additive > 0) + cap,
              targetOccurrenceCount: effects.filter((id) => id === 1 || id === 2).length,
              slotTargetHits: current.map(
                ({ positiveEffects }) =>
                  Number(positiveEffects.includes(1)) + Number(positiveEffects.includes(2)),
              ),
            })
            return
          }
          for (const item of items) {
            if (item.kind !== (depth < 3 ? 'normal' : 'deep') || current.includes(item)) continue
            if (vesselId === 10 && item.color !== 'red') continue
            if (depth === 1 && locks.length && item.stableInstanceId !== 'r1') continue
            current.push(item)
            enumerate(depth + 1)
            current.pop()
          }
        }
        enumerate(0)
      }
      const rank = ({ results }: SolveResult) =>
        results.map(
          ({ build, score, slotTargetHits, coveredTargetCount, targetOccurrenceCount }) => ({
            vesselId: build.vesselId,
            ids: build.orderedSlotAssignments,
            score,
            slotTargetHits,
            coveredTargetCount,
            targetOccurrenceCount,
          }),
        )
      for (const matchStrategy of ['coverage', 'quantity'] as const) {
        expected.sort((a, b) => {
          if (matchStrategy === 'quantity' && a.targetOccurrenceCount !== b.targetOccurrenceCount)
            return b.targetOccurrenceCount - a.targetOccurrenceCount
          if (a.coveredTargetCount !== b.coveredTargetCount)
            return b.coveredTargetCount - a.coveredTargetCount
          const aHits = [...a.slotTargetHits].sort((left, right) => right - left)
          const bHits = [...b.slotTargetHits].sort((left, right) => right - left)
          for (let index = 0; index < aHits.length; index++) {
            if (aHits[index] !== bHits[index]) return bHits[index] - aHits[index]
          }
          return (
            b.score - a.score ||
            a.vesselId - b.vesselId ||
            (a.ids.join('') < b.ids.join('') ? -1 : a.ids.join('') > b.ids.join('') ? 1 : 0)
          )
        })
        const seen = new Set<string>()
        const distinct = expected.filter(({ vesselId, ids }) => {
          const identity = JSON.stringify([vesselId, [...ids].sort()])
          if (seen.has(identity)) return false
          seen.add(identity)
          return true
        })
        const solution = await solve({ ...request, matchStrategy }, { now: () => 0 })
        const scenario = matchStrategy + ' trial ' + trial
        expect(solution.status, scenario).toBe(distinct.length ? 'exact' : 'no-solution')
        expect(rank(solution), scenario).toEqual(distinct.slice(0, k))
      }
    }
  })

  it('ranks five distinct deep goals before eight occurrences by default and reverses that for quantity', async () => {
    const request = input({
      mode: 'deep',
      relics: [
        relic('n1'),
        relic('n2'),
        relic('n3'),
        relic('d1', [1, 2, 3], [], 'deep'),
        relic('d2', [2, 4], [], 'deep'),
        relic('d-quantity', [1, 2, 4], [], 'deep'),
        relic('d-coverage', [3, 5], [], 'deep'),
      ],
      locks: ['n1', 'n2', 'n3', 'd1', 'd2'].map((stableInstanceId, index) => ({
        vesselId: 1,
        slotId: index < 3 ? 'n' + index : 'd' + (index - 3),
        stableInstanceId,
      })),
      targets: [1, 2, 3, 4, 5].map((effectId) => ({
        selector: { effectId, polarity: 'positive' as const },
        basis: 'raw' as const,
        preferWeight: 1,
      })),
    })
    const coverage = await solve(request)
    const quantity = await solve({ ...request, matchStrategy: 'quantity' })
    const coveragePlan = {
      coveredTargetCount: 5,
      desiredTargetCount: 5,
      targetOccurrenceCount: 7,
      slotTargetHits: [0, 0, 0, 3, 2, 2],
    }
    const quantityPlan = {
      coveredTargetCount: 4,
      desiredTargetCount: 5,
      targetOccurrenceCount: 8,
      slotTargetHits: [0, 0, 0, 3, 2, 3],
    }
    expect(coverage.results).toMatchObject([coveragePlan, quantityPlan])
    expect(quantity.results).toMatchObject([quantityPlan, coveragePlan])

    for (const [targetIndex, bound] of [
      [4, { min: 1 }],
      [1, { max: 2 }],
    ] as const) {
      const targets = request.targets.map((target, index) =>
        index === targetIndex ? { ...target, ...bound } : target,
      )
      for (const matchStrategy of ['coverage', 'quantity'] as const) {
        expect((await solve({ ...request, matchStrategy, targets })).results).toMatchObject([
          coveragePlan,
        ])
      }
    }
  })

  it('counts every occurrence within alternative IDs and ignores excluded or limit-only targets in quantity ranking', async () => {
    const result = await solve(
      input({
        matchStrategy: 'quantity',
        relics: [relic('a', [1, 2, 1, 3]), relic('b', [1]), relic('c'), relic('d', [4])],
        targets: [
          {
            selector: { effectIds: [1, 2, 1], polarity: 'positive' },
            basis: 'raw',
            min: 1,
          },
          { selector: { effectId: 3, polarity: 'positive' }, basis: 'raw', max: 1 },
          { selector: { effectId: 4, polarity: 'positive' }, basis: 'raw', excludeRaw: true },
        ],
      }),
    )
    expect(result.status).toBe('exact')
    expect(result.results[0]).toMatchObject({
      coveredTargetCount: 1,
      desiredTargetCount: 1,
      targetOccurrenceCount: 4,
      slotTargetHits: [1, 1, 0],
      build: { orderedSlotAssignments: ['a', 'b', 'c'] },
    })
    expect(
      (await solve(input({ matchStrategy: 'unknown' as MatchStrategy }))).diagnostics,
    ).toContainEqual({ code: 'invalid-input', message: '匹配策略无效。' })
  })

  it('preserves the native order for first-occurrence effects even when it visits a locked slot first', async () => {
    const result = await solve(
      input({
        relics: [relic('a', [1]), relic('b', [2]), relic('c')],
        locks: [{ vesselId: 1, slotId: 'n2', stableInstanceId: 'b' }],
        definitions: [
          effect(1, { stackRule: 'first', stackGroup: 'g' }),
          effect(2, { stackRule: 'first', stackGroup: 'g' }),
        ],
        targets: [{ selector: { polarity: 'positive', effectId: 1 }, basis: 'effective', min: 1 }],
      }),
    )
    expect(exactAssignments(result)).toEqual([['a', 'c', 'b']])
  })

  it('chooses the smallest legal native assignment across overlapping slot colors and locks', async () => {
    const unrestricted = vessel(1)
    const constrained = {
      ...unrestricted,
      normalSlots: unrestricted.normalSlots.map((slot, index) =>
        index === 1 ? { ...slot, colors: ['red', 'green'] as const } : slot,
      ),
    }
    const relics: Relic[] = [
      relic('a'),
      { ...relic('b'), color: 'green' },
      { ...relic('c'), color: 'blue' },
    ]
    const request = input({ relics, vessels: [constrained] })
    expect(exactAssignments(await solve(request))).toEqual([['a', 'b', 'c']])
    expect(
      exactAssignments(
        await solve({
          ...request,
          relics: [...relics].reverse(),
          locks: [{ vesselId: 1, slotId: 'n0', stableInstanceId: 'c' }],
        }),
      ),
    ).toEqual([['c', 'a', 'b']])
  })

  it.each(['positive', 'negative'] as const)(
    'keeps different first-occurrence %s winners and merges duplicate winning IDs',
    async (polarity) => {
      const request = input({
        relics: [1, 2, 1].map((id, index) =>
          relic(
            ['a', 'b', 'c'][index],
            polarity === 'positive' ? [id] : [],
            polarity === 'negative' ? [id] : [],
          ),
        ),
        definitions: [1, 2].map((id) =>
          effect(id, { polarity, stackRule: 'first', stackGroup: 'g' }),
        ),
      })
      const winnerOne = ['a', 'b', 'c']
      const winnerTwo = ['b', 'a', 'c']
      expect(exactAssignments(await solve(request))).toEqual([winnerOne, winnerTwo])

      const target = {
        selector: { polarity, effectId: 2 },
        basis: 'effective',
        preferWeight: 1,
      } as const
      for (const matchStrategy of ['coverage', 'quantity'] as const) {
        const scored = await solve({ ...request, matchStrategy, targets: [target] })
        expect(exactAssignments(scored)).toEqual([winnerTwo, winnerOne])
        expect(scored.results.map(({ score }) => score)).toEqual([1, 0])
        const required = await solve({
          ...request,
          matchStrategy,
          targets: [{ ...target, min: 1 }],
        })
        expect(exactAssignments(required)).toEqual([winnerTwo])
      }
    },
  )

  it('preserves precedence between unresolved first-occurrence effects until context resolves', async () => {
    const request = input({
      relics: [relic('a', [1]), relic('b', [2]), relic('c', [3])],
      definitions: [
        effect(1, { stackRule: 'first', stackGroup: 'g', conditions: ['night'] }),
        effect(2, { stackRule: 'first', stackGroup: 'g', conditions: ['wounded'] }),
        effect(3, { stackRule: 'first', stackGroup: 'g' }),
      ],
    })
    expect(exactAssignments(await solve(request))).toEqual([
      ['a', 'b', 'c'],
      ['a', 'c', 'b'],
      ['b', 'a', 'c'],
      ['b', 'c', 'a'],
      ['c', 'a', 'b'],
    ])
    expect(
      exactAssignments(
        await solve({ ...request, contextConditions: { night: false, wounded: false } }),
      ),
    ).toEqual([['a', 'b', 'c']])
  })

  it('preserves provisional starting infusions when strict scoring ties', async () => {
    const firstId = 7_120_000
    const secondId = 7_120_100
    for (const id of [firstId, secondId]) {
      expect(gameRules.effects.get(id)).toMatchObject({
        confidence: 'provisional',
        stackGroup: 'starting-elemental-infusion',
        stackRule: 'first',
      })
    }
    const result = await solve(
      input({
        relics: [relic('a', [firstId]), relic('b', [secondId]), relic('c')],
        dataVersion: gameRules.dataVersion,
        definitions: [...gameRules.effects.values()],
        targets: [
          {
            selector: { polarity: 'positive', effectId: secondId },
            basis: 'effective',
            preferWeight: 1,
          },
        ],
      }),
    )
    expect(exactAssignments(result)).toEqual([
      ['a', 'b', 'c'],
      ['b', 'a', 'c'],
    ])
    for (const { score, targets } of result.results) {
      expect(score).toBe(0)
      expect(targets[0]).toMatchObject({ raw: 1, effective: 0, possibleEffective: 1 })
    }
  })

  it('preserves declared first choices when a group also contains an additive rule', async () => {
    const result = await solve(
      input({
        relics: [relic('a', [1]), relic('b', [2]), relic('c', [3])],
        definitions: [
          effect(1, { stackRule: 'first', stackGroup: 'g' }),
          effect(2, { stackRule: 'first', stackGroup: 'g' }),
          effect(3, { stackGroup: 'g' }),
        ],
        targets: [
          { selector: { polarity: 'positive', effectId: 1 }, basis: 'effective', preferWeight: 1 },
        ],
      }),
    )
    expect(exactAssignments(result)).toEqual([
      ['a', 'b', 'c'],
      ['b', 'a', 'c'],
    ])
    for (const { score, targets } of result.results) {
      expect(score).toBe(0)
      expect(targets[0]).toMatchObject({ raw: 1, effective: 0, possibleEffective: 1 })
    }
  })

  it('uses conservative effective intervals, and allows explicitly selected raw counting', async () => {
    const request = input({ relics: [relic('a', [99]), relic('b'), relic('c')] })
    const selector = { effectId: 99, polarity: 'positive' } as const
    for (const range of [{ min: 1 }, { max: 0 }]) {
      const result = await solve({
        ...request,
        targets: [{ selector, basis: 'effective', ...range }],
      })
      expect(result.status).toBe('no-solution')
      expect(result.diagnostics.some((item) => item.code === 'insufficient-evidence')).toBe(true)
    }
    const raw = await solve({
      ...request,
      targets: [{ selector, basis: 'raw', min: 1, preferWeight: 2 }],
    })
    expect(raw.status).toBe('exact')
    expect(raw.results[0].targets[0]).toMatchObject({
      raw: 1,
      effective: 0,
      possibleEffective: 1,
      preferenceScore: 2,
    })
  })

  it('accepts either alternative and applies grouped bounds and weights to all occurrences', async () => {
    const request = input({
      relics: [relic('a', [3]), relic('b', [4]), relic('c'), relic('d'), relic('e')],
      definitions: [
        effect(3, { tier: 3, stackGroup: 'attack', stackRule: 'strongest' }),
        effect(4, { tier: 4, stackGroup: 'attack', stackRule: 'strongest' }),
      ],
    })
    const selector = { effectIds: [3, 4], polarity: 'positive' } as const
    const target = { selector, min: 1, max: 1, preferWeight: 3, avoidWeight: 1 }
    const raw = await solve({ ...request, targets: [{ ...target, basis: 'raw' }] })
    expect(raw.status).toBe('exact')
    expect(raw.results.every(({ targets }) => targets[0].raw === 1)).toBe(true)
    for (const id of ['a', 'b']) {
      expect(raw.results.some(({ build }) => build.orderedSlotAssignments.includes(id))).toBe(true)
    }
    const effective = await solve({ ...request, targets: [{ ...target, basis: 'effective' }] })
    expect(effective.status).toBe('exact')
    expect(effective.results[0].targets[0]).toMatchObject({
      raw: 2,
      effective: 1,
      possibleEffective: 1,
      preferenceScore: 3,
      avoidancePenalty: 1,
    })
    expect(effective.results[0].score).toBe(2)
    const excluded = await solve({
      ...request,
      targets: [{ selector, basis: 'raw', excludeRaw: true }],
    })
    expect(excluded.status).toBe('exact')
    expect(excluded.results).toHaveLength(1)
    expect(excluded.results[0].build.orderedSlotAssignments).toEqual(['c', 'd', 'e'])
  })

  it('rejects empty or invalid alternative ID lists', async () => {
    for (const effectIds of [[], [1, -1]]) {
      const result = await solve(
        input({ targets: [{ selector: { effectIds, polarity: 'positive' }, basis: 'raw' }] }),
      )
      expect(result.status).toBe('invalid')
    }
  })

  it('keeps a wide target hit count in native slot order and prioritizes it over the score', async () => {
    const result = await solve(
      input({
        relics: [relic('a', [2]), relic('b'), relic('c'), relic('z', [1, 3], [4])],
        locks: [{ vesselId: 1, slotId: 'n0', stableInstanceId: 'b' }],
        targets: Array.from({ length: 300 }, () => ({
          selector: { effectIds: [1, 2, 3], polarity: 'positive' as const },
          basis: 'raw' as const,
          min: 1,
        })),
        curseWeight: 1,
      }),
    )
    expect(result.status).toBe('exact')
    expect(result.results[0]).toMatchObject({
      build: { orderedSlotAssignments: ['b', 'a', 'z'] },
      slotTargetHits: [0, 300, 300],
      score: -1,
    })
    expect(result.results[1]).toMatchObject({
      build: { orderedSlotAssignments: ['b', 'a', 'c'] },
      slotTargetHits: [0, 300, 0],
      score: 0,
    })
  })

  it('rejects unverified group coverage and mixed rule versions', async () => {
    const request = input({
      relics: [relic('a', [1]), relic('b', [2]), relic('c')],
      definitions: [
        effect(1, { stackGroup: 'g', tier: 1 }),
        effect(2, { stackGroup: 'g', tier: 2 }),
      ],
      targets: [
        {
          selector: { stackGroup: 'g', tiers: [2], polarity: 'positive' },
          basis: 'effective',
          min: 1,
        },
      ],
    })
    expect((await solve(request)).status).toBe('invalid')
    const verified = {
      ...request,
      verifiedStackGroups: [{ stackGroup: 'g', polarity: 'positive' }] as const,
    }
    expect((await solve(verified)).status).toBe('exact')
    expect((await solve({ ...verified, dataVersion: 'another' })).status).toBe('invalid')
  })

  it('does not allow cross-slot, wrong-color, or unknown-unlock assignments', async () => {
    const red = vessel(1, ['red'])
    const other = relic('other')
    const result = await solve(
      input({
        relics: [
          relic('a'),
          relic('b'),
          { ...relic('green'), color: 'green' },
          { ...other, rawReference: { ...other.rawReference, slotId: 'other' } },
        ],
        vessels: [red, { ...vessel(2), unlockState: 'unknown' }],
      }),
    )
    expect(result.status).toBe('no-solution')
    expect(result.diagnostics.some((item) => item.code === 'missing-unlock')).toBe(true)
  })

  it('reports budget expiration and cancellation through distinct statuses', async () => {
    const request = input({ relics: [relic('a'), relic('b'), relic('c')], budgetMs: 1 })
    let tick = 0
    expect((await solve(request, { now: () => tick++ })).status).toBe('timeout')
    expect((await solve(request, { now: () => 0, isCancelled: () => true })).status).toBe(
      'cancelled',
    )
  })

  it.each(['timeout', 'cancelled'] as const)(
    'publishes unique partial plans on %s',
    async (stop) => {
      const request = input({
        relics: [relic('c'), relic('b'), relic('a')],
        vessels: [vessel(2), vessel(1)],
      })
      let time = 0
      let shown: SolveResult['results'] = []
      const result = await solve(request, {
        now: () => (stop === 'timeout' && shown.length ? request.budgetMs + time : (time += 100)),
        isCancelled: () => stop === 'cancelled' && shown.length > 0,
        onProgress: ({ results }) => {
          shown = results
        },
      })
      expect(result.status).toBe(stop)
      expect(shown.map(({ build }) => [build.vesselId, build.orderedSlotAssignments])).toEqual([
        [1, ['a', 'b', 'c']],
      ])
      expect(result.results).toEqual(shown)
    },
  )

  it('proves two required effects that compete for one feasible slot cannot both fit', async () => {
    const normal = vessel(1, ['red'])
    const mixed = {
      ...normal,
      deepSlots: normal.deepSlots.map((slot, index) =>
        index === 2 ? { ...slot, colors: ['blue'] as const } : slot,
      ),
    }
    const result = await solve(
      input({
        mode: 'deep',
        relics: Array.from({ length: 32 }, (_, index) => [
          relic('normal-' + index, [100 + index]),
          relic('deep-' + index, [200 + index], [], 'deep'),
          {
            ...relic('blue-' + index, [index % 2 ? 1 : 2], [], 'deep'),
            color: 'blue' as const,
          },
        ]).flat(),
        vessels: [mixed],
        targets: [1, 2].map((effectId) => ({
          selector: { effectId, polarity: 'positive' as const },
          basis: 'raw' as const,
          min: 1,
        })),
      }),
      { now: () => 0 },
    )
    expect(result.status).toBe('no-solution')
    expect(result.statistics.nodes).toBe(0)
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'insufficient-target', vesselId: 1 }),
    )
  })

  it('bounds coverage when two preferred targets can only use the same slot', async () => {
    const red = vessel(1, ['red'])
    const mixed = {
      ...red,
      deepSlots: red.deepSlots.map((slot, index) =>
        index === 2 ? { ...slot, colors: ['blue'] as const } : slot,
      ),
    }
    const request = input({
      mode: 'deep',
      relics: Array.from({ length: 32 }, (_, index) => [
        relic('normal-' + index, [100 + index]),
        relic('deep-' + index, [200 + index], [], 'deep'),
        {
          ...relic('blue-' + index, [index % 2 ? 1 : 2], [], 'deep'),
          color: 'blue' as const,
        },
      ]).flat(),
      vessels: [mixed],
      targets: [1, 2].map((effectId) => ({
        selector: { effectId, polarity: 'positive' as const },
        basis: 'raw' as const,
        preferWeight: 1,
      })),
      budgetMs: 30,
    })
    for (const matchStrategy of ['coverage', 'quantity'] as const) {
      let tick = 0
      const result = await solve({ ...request, matchStrategy }, { now: () => tick++ })
      expect(result.status, matchStrategy).toBe('exact')
      expect(result.results).toHaveLength(request.k)
      expect(result.results.every(({ coveredTargetCount }) => coveredTargetCount === 1)).toBe(true)
    }
  })

  it('bounds the joint rank when the highest hits cannot also reach optimal coverage', async () => {
    const deepEffects = [
      [1, 2, 3],
      [1, 2, 4],
      [2, 4],
      [3, 5],
    ]
    const request = input({
      mode: 'deep',
      relics: Array.from({ length: 1000 }, (_, i) =>
        i < 500 ? relic('normal-' + i) : relic('deep-' + i, deepEffects[i % 4], [], 'deep'),
      ),
      targets: [1, 2, 3, 4, 5].map((effectId) => ({
        selector: { effectId, polarity: 'positive' as const },
        basis: 'raw' as const,
        preferWeight: 1,
      })),
      budgetMs: 100,
      k: 20,
    })
    for (const [matchStrategy, coveredTargetCount, targetOccurrenceCount] of [
      ['coverage', 5, 8],
      ['quantity', 4, 9],
    ] as const) {
      let tick = 0
      const result = await solve({ ...request, matchStrategy }, { now: () => tick++ })
      expect(result.status, matchStrategy).toBe('exact')
      expect(result.results).toHaveLength(request.k)
      expect(result.results[0]).toMatchObject({ coveredTargetCount, targetOccurrenceCount })
    }
  })

  it('proves the exact top set with many equivalent fillers under tightly capped targets', async () => {
    const items = Array.from({ length: 180 }, (_, index) => {
      const kind = index < 90 ? 'normal' : 'deep'
      const hit = index % 3
      const filler = 100 + index
      return relic(
        String(index).padStart(3, '0'),
        hit === 0 ? [1, 2, filler] : hit === 1 ? [3, 4, filler] : [filler],
        [],
        kind,
      )
    })
    let tick = 0
    const result = await solve(
      input({
        mode: 'deep',
        relics: items.reverse(),
        targets: [1, 2, 3, 4].map((effectId) => ({
          selector: { effectId, polarity: 'positive' as const },
          basis: 'raw' as const,
          min: 1,
          max: 1,
        })),
        budgetMs: 30,
      }),
      { now: () => tick++ },
    )
    expect(result.status).toBe('exact')
    expect(result.results.map(({ build }) => build.orderedSlotAssignments)).toEqual(
      Array.from({ length: 10 }, (_, index) => [
        '000',
        '001',
        '002',
        '092',
        '095',
        String(98 + 3 * index).padStart(3, '0'),
      ]),
    )
  })

  it('returns a stable sorted top set for ties and rejects unsafe score ranges', async () => {
    const request = input({
      relics: [relic('zz', [1]), relic('a', [1]), relic('b', [1]), relic('aa', [1])],
      vessels: [vessel(11), vessel(2)],
    })
    const first = await solve(request)
    const reversed = await solve({ ...request, relics: [...request.relics].reverse() })
    expect(first.results).toEqual(reversed.results)
    const assignments = [
      ['a', 'aa', 'b'],
      ['a', 'aa', 'zz'],
      ['a', 'b', 'zz'],
      ['aa', 'b', 'zz'],
    ]
    expect(
      first.results.map(({ build }) => [build.vesselId, build.orderedSlotAssignments]),
    ).toEqual([2, 11].flatMap((vesselId) => assignments.map((ids) => [vesselId, ids])))
    expect((await solve({ ...request, curseWeight: Number.MAX_SAFE_INTEGER })).status).toBe(
      'invalid',
    )
  })

  it('prunes conflicting required relics competing for one wildcard slot before search', async () => {
    const conflictingVessel: Vessel = {
      ...vessel(1002),
      normalSlots: [
        { id: 'n0', kind: 'normal', unlockState: 'unlocked', colors: ['red'] },
        { id: 'n1', kind: 'normal', unlockState: 'unlocked', colors: ['yellow'] },
        { id: 'n2', kind: 'normal', unlockState: 'unlocked', colors: 'any' },
      ],
      deepSlots: [
        { id: 'd0', kind: 'deep', unlockState: 'unlocked', colors: ['red'] },
        { id: 'd1', kind: 'deep', unlockState: 'unlocked', colors: ['blue'] },
        { id: 'd2', kind: 'deep', unlockState: 'unlocked', colors: ['green'] },
      ],
    }
    const relics: Relic[] = [
      { ...relic('req-blue', []), color: 'blue' },
      { ...relic('req-green', []), color: 'green' },
      { ...relic('target-red', [1]), color: 'red' },
      ...Array.from({ length: 18 }, (_, i) => ({
        ...relic(`pad-n-${i}`, [10 + i]),
        color: (['red', 'yellow', 'blue', 'green'] as const)[i % 4],
      })),
      ...Array.from({ length: 24 }, (_, i) => ({
        ...relic(`pad-d-${i}`, [100 + i], [], 'deep'),
        color: (['red', 'blue', 'green'] as const)[i % 3],
      })),
    ]
    const result = await solve(
      input({
        mode: 'deep',
        vessels: [conflictingVessel],
        relics,
        requiredInstanceIds: ['req-blue', 'req-green'],
        targets: [{ selector: { polarity: 'positive', effectId: 1 }, basis: 'effective', min: 1 }],
      }),
    )
    expect(result.status).toBe('no-solution')
    expect(result.statistics.nodes).toBe(0)
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'required-instance', vesselId: 1002 }),
    )
  })

  it('rejects symmetric Hall conflicts for required relics and propagates forced slots', async () => {
    const hallVessel: Vessel = {
      ...vessel(2001),
      normalSlots: [
        { id: 'n0', kind: 'normal', unlockState: 'unlocked', colors: ['red'] },
        { id: 'n1', kind: 'normal', unlockState: 'unlocked', colors: 'any' },
        { id: 'n2', kind: 'normal', unlockState: 'unlocked', colors: 'any' },
      ],
    }
    const hallResult = await solve(
      input({
        vessels: [hallVessel],
        relics: [
          { ...relic('r-b1', [1]), color: 'blue' },
          { ...relic('r-b2', []), color: 'blue' },
          { ...relic('r-g1', []), color: 'green' },
          { ...relic('r-r1', []), color: 'red' },
        ],
        requiredInstanceIds: ['r-b1', 'r-b2', 'r-g1'],
        targets: [{ selector: { polarity: 'positive', effectId: 1 }, basis: 'effective', min: 1 }],
      }),
    )
    expect(hallResult.status).toBe('no-solution')
    expect(hallResult.statistics.nodes).toBe(0)
    expect(hallResult.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'required-instance', vesselId: 2001 }),
    )

    // Forced-slot propagation: req-blue must take the only blue slot, so target-blue is unreachable.
    const forcedVessel: Vessel = {
      ...vessel(2002),
      normalSlots: [
        { id: 'n0', kind: 'normal', unlockState: 'unlocked', colors: ['blue'] },
        { id: 'n1', kind: 'normal', unlockState: 'unlocked', colors: ['green'] },
        { id: 'n2', kind: 'normal', unlockState: 'unlocked', colors: ['yellow'] },
      ],
    }
    const forcedResult = await solve(
      input({
        vessels: [forcedVessel],
        relics: [
          { ...relic('req-blue', []), color: 'blue' },
          { ...relic('target-blue', [1]), color: 'blue' },
          { ...relic('req-green', []), color: 'green' },
          { ...relic('filler-yellow', []), color: 'yellow' },
        ],
        requiredInstanceIds: ['req-blue', 'req-green'],
        targets: [{ selector: { polarity: 'positive', effectId: 1 }, basis: 'effective', min: 1 }],
      }),
    )
    expect(forcedResult.status).toBe('no-solution')
    expect(forcedResult.statistics.nodes).toBe(0)
    expect(forcedResult.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'insufficient-target', vesselId: 2002 }),
    )
  })
})
