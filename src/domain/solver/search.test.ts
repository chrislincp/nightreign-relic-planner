import { describe, expect, it } from 'vitest'
import type { EffectDefinition } from '../effect/types'
import type { Relic } from '../relic/types'
import type { Vessel, VesselSlot } from '../vessel/types'
import { solve } from './index'
import type { SolveInput, SolveResult } from './types'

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

describe('solve', () => {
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
          [1, 2, 3, 4].filter(() => draw(3) === 0),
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
      const banCurses = trial % 5 === 0
      const k = ([10, 20, 50, 100] as const)[trial % 4]
      const definitions = [
        effect(1),
        effect(2, { stackRule: 'capped', cap: 1 }),
        effect(3, { stackRule: 'strongest', stackGroup: 'tier', tier: 1 }),
        effect(4, { stackRule: 'strongest', stackGroup: 'tier', tier: 2 }),
      ]
      const forbidden = trial % 6 === 0
      const solution = await solve(
        input({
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
            { selector: { effectId: 1, polarity: 'positive' }, basis: 'raw', min, preferWeight: 4 },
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
        }),
        { now: () => 0 },
      )

      const expected: Array<{
        vesselId: number
        ids: string[]
        score: number
        slotTargetHits: number[]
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
            if (additive < min || (max === 1 && lowEffective) || (forbidden && high)) return
            const curses = current.filter((item) => item.negativeEffects.length).length
            if (banCurses && curses) return
            // With tied capped/strongest occurrences, the evaluator does not blame an individual duplicate.
            const wasted = high > 0 ? low : 0
            expected.push({
              vesselId,
              ids: current.map((item) => item.stableInstanceId),
              score: 4 * additive + 2 * cap - 2 * lowEffective - curses - wasted,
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
      expected.sort((a, b) => {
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
      const rank = ({ results }: SolveResult) =>
        results.map(({ build, score, slotTargetHits }) => ({
          vesselId: build.vesselId,
          ids: build.orderedSlotAssignments,
          score,
          slotTargetHits,
        }))
      expect(solution.status, 'trial ' + trial).toBe(expected.length ? 'exact' : 'no-solution')
      expect(rank(solution), 'trial ' + trial).toEqual(expected.slice(0, k))
    }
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
    expect(result.status).toBe('exact')
    expect(result.results.map((item) => item.build.orderedSlotAssignments)).toEqual([
      ['a', 'c', 'b'],
      ['c', 'a', 'b'],
    ])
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
    expect(excluded.results).toHaveLength(6)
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
    expect(result.results[2]).toMatchObject({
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
    expect(first.results[0].build).toMatchObject({
      vesselId: 2,
      orderedSlotAssignments: ['a', 'aa', 'b'],
    })
    expect((await solve({ ...request, curseWeight: Number.MAX_SAFE_INTEGER })).status).toBe(
      'invalid',
    )
  })
})
