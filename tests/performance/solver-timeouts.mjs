import { cpus, platform, totalmem } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createServer } from 'vite'

const iterations = Number(process.env.SOLVER_BENCH_RUNS ?? 30)
const warmups = Number(process.env.SOLVER_BENCH_WARMUPS ?? Math.min(5, iterations))
const budgetMs = Number(process.env.SOLVER_BENCH_BUDGET_MS ?? 500)
const MiB = 2 ** 20
const [countArg, workloadArg] = process.argv.slice(2)
const entry = process.env.SOLVER_BENCH_ENTRY
const server = entry ? undefined : await createServer({ logLevel: 'error' })
const { solve } = entry
  ? await import(pathToFileURL(resolve(entry)).href)
  : await server.ssrLoadModule('/src/domain/solver/index.ts')

function inventory(size, conflict) {
  const countPerGroup = Math.floor(size / 3)
  return Array.from({ length: size }, (_, index) => {
    const group = Math.min(2, Math.floor(index / countPerGroup))
    const color = group === 2 ? 'blue' : 'red'
    const kind = group === 0 ? 'normal' : 'deep'
    let positiveEffects = [10000 + index]
    if (conflict) {
      if (index === 0) positiveEffects = [3, 4]
      if (index === 2 * countPerGroup) positiveEffects = [1]
      if (index === 2 * countPerGroup + 1) positiveEffects = [2]
    } else {
      if (index % 5 === 0) positiveEffects = [1, 2, 10000 + index]
      if (index % 5 === 1) positiveEffects = [3, 4, 10000 + index]
    }
    return {
      stableInstanceId: 'r' + index.toString().padStart(4, '0'),
      itemId: 100,
      kind,
      color,
      quality: 'grand',
      positiveEffects,
      negativeEffects: [],
      rawReference: { slotId: 'save', handle: index, stateIndex: index, entryIndex: index },
    }
  })
}

function request(size, conflict) {
  const slots = (kind, colors) =>
    colors.map((color, index) => ({
      id: kind + '-' + index,
      kind,
      unlockState: 'unlocked',
      colors: [color],
    }))
  return {
    sourceSaveFingerprint: 'synthetic',
    slotId: 'save',
    heroId: 1,
    heroUnlockState: 'unlocked',
    mode: 'deep',
    relics: inventory(size, conflict),
    vessels: [
      {
        vesselId: 1,
        heroEligibility: [1],
        unlockState: 'unlocked',
        normalSlots: slots('normal', ['red', 'red', 'red']),
        deepSlots: slots('deep', ['red', 'red', 'blue']),
      },
    ],
    dataVersion: 'synthetic',
    definitions: [],
    requiredInstanceIds: [],
    locks: [],
    targets: [1, 2, 3, 4].map((effectId) => ({
      selector: { polarity: 'positive', effectId },
      basis: 'raw',
      min: 1,
      max: 1,
    })),
    curseWeight: 1,
    wasteWeight: 0,
    banCurses: false,
    k: 20,
    budgetMs,
  }
}

const controls = { yieldToMessages: () => new Promise((yielded) => setTimeout(yielded, 0)) }

try {
  console.log(
    JSON.stringify({
      cpu: cpus()[0].model,
      platform: platform(),
      ramMiB: totalmem() / MiB,
      node: process.version,
      budgetMs,
    }),
  )
  for (const size of countArg ? [Number(countArg)] : [1000, 2000, 5000]) {
    for (const conflict of [true, false]) {
      const workload = conflict ? 'shared-target-slot' : 'equivalent-fillers'
      if (workloadArg && workloadArg !== workload) continue
      const input = request(size, conflict)
      const samples = []
      const outcomes = new Set()
      let peakHeap = 0
      let result
      for (let trial = -warmups; trial < iterations; trial++) {
        result = await solve(input, controls)
        if (trial < 0) continue
        outcomes.add(result.status)
        samples.push(result.statistics.elapsedMs)
        peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed / MiB)
      }
      samples.sort((a, b) => a - b)
      console.log(
        JSON.stringify({
          size,
          workload,
          runs: samples.length,
          p95Ms: samples[Math.ceil(samples.length * 0.95) - 1],
          outcomes: [...outcomes],
          nodes: result.statistics.nodes,
          leaves: result.statistics.leaves,
          first: result.results[0]?.build.orderedSlotAssignments,
          solutions: result.results.length,
          peakSampledHeapMiB: peakHeap,
        }),
      )
    }
  }
} finally {
  await server?.close()
}
