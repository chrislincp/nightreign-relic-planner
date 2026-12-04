import type { EffectDefinition } from '../src/domain/effect/types'
import type { Relic } from '../src/domain/relic/types'
import type { SolveInput, SolverResponse, StackingOverflowPolicy } from '../src/domain/solver/types'
import type { VesselSlot } from '../src/domain/vessel/types'

const worker = new Worker(new URL('../src/workers/solver.worker.ts', import.meta.url), {
  type: 'module',
})
const colors = ['red', 'blue', 'yellow', 'green'] as const
const revision = 'synthetic-bench-r1'
let requestNumber = 0

function inventory(size: number): Relic[] {
  let state = 20261130
  const draw = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  return Array.from({ length: size }, (_, index) => ({
    stableInstanceId: 'synthetic-' + index.toString().padStart(5, '0'),
    itemId: 100,
    kind: index % 2 === 0 ? 'normal' : 'deep',
    color: colors[Math.floor(draw() * colors.length)],
    quality: 'grand',
    positiveEffects: [1, 2, 3].filter(() => draw() < 0.35),
    negativeEffects: index % 2 === 1 && draw() < 0.4 ? [4] : [],
    rawReference: { slotId: 'synthetic', handle: index, stateIndex: index, entryIndex: index },
  }))
}

function slots(kind: 'normal' | 'deep'): VesselSlot[] {
  const layout: VesselSlot['colors'][] = [['red', 'blue'], ['yellow', 'green'], 'any']
  return layout.map((colors, i) => ({
    id: kind + '-' + i,
    kind,
    colors,
    unlockState: 'unlocked',
  }))
}

function options(size: number, stress: boolean): SolveInput {
  const definitions: EffectDefinition[] = [1, 2, 3].map((effectId) => ({
    effectId,
    stackRule: effectId === 3 ? 'capped' : 'additive',
    cap: effectId === 3 ? 1 : undefined,
    confidence: 'verified',
    applicableHeroes: 'any',
    dataVersion: revision,
    polarity: 'positive',
    localizations: {},
    conditions: [],
    evidence: ['synthetic'],
  }))
  return {
    sourceSaveFingerprint: 'synthetic',
    slotId: 'synthetic',
    heroId: 1,
    heroUnlockState: 'unlocked',
    mode: 'deep',
    relics: inventory(size),
    vessels: [
      {
        vesselId: 1,
        heroEligibility: [1],
        unlockState: 'unlocked',
        normalSlots: slots('normal'),
        deepSlots: slots('deep'),
      },
    ],
    dataVersion: revision,
    definitions,
    locks: [],
    requiredInstanceIds: [],
    targets: [
      {
        selector: { effectId: 1, polarity: 'positive' },
        basis: 'effective',
        min: 3,
        preferWeight: 7,
      },
      {
        selector: { effectId: stress ? 3 : 2, polarity: 'positive' },
        basis: 'effective',
        preferWeight: 4,
      },
    ],
    banCurses: false,
    curseWeight: 3,
    wasteWeight: stress ? 1 : 0,
    k: 20,
    budgetMs: stress ? 1000 : 3000,
  }
}

export function runTrial(
  size: number,
  stress: boolean,
  cancel = false,
  stackingOverflowPolicy?: StackingOverflowPolicy,
) {
  const input = { ...options(size, stress), stackingOverflowPolicy }
  const requestId = 'bench-' + requestNumber++
  const startedAt = performance.now()
  let progressEvents = 0
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('Solver worker did not complete the benchmark.')),
      10_000,
    )
    worker.onmessage = ({ data }: MessageEvent<SolverResponse>) => {
      if (data.requestId !== requestId) return
      if (data.type === 'progress') {
        progressEvents++
        return
      }
      clearTimeout(timeout)
      const { status, statistics, results } = data.result
      resolve({
        ...statistics,
        status,
        count: results.length,
        maxOverflowCount: Math.max(0, ...results.map(({ overflowCount }) => overflowCount)),
        maxOverflowPenalty: Math.max(0, ...results.map(({ overflowPenalty }) => overflowPenalty)),
        progressEvents,
        roundTripMs: performance.now() - startedAt,
      })
    }
    worker.onerror = (error) => {
      clearTimeout(timeout)
      reject(new Error(error.message))
    }
    worker.postMessage({ type: 'solve', requestId, input })
    if (cancel) setTimeout(() => worker.postMessage({ type: 'cancel', requestId }), 150)
  })
}

Object.assign(window, { runTrial })
