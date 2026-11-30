import type { EffectDefinition } from '../../src/domain/effect/types'
import { firstDifference } from '../../src/domain/integrity/first-difference'
import {
  emptyFilter,
  filterInventory,
  type InventoryFilter,
} from '../../src/domain/inventory/filter'
import type { Relic } from '../../src/domain/relic/types'
import type { SaveDocument } from '../../src/domain/save'
import { importSave } from '../../src/services/import-save'

const SLOT_ID = 'benchmark'
const COLORS = ['red', 'blue', 'yellow', 'green'] as const
const TIERS = ['delicate', 'polished', 'grand'] as const
const SEED = 20261130

function makeInventory(count: number) {
  let seed = SEED
  function choose(upper: number) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) % upper
  }
  const referenced = new Set<string>()
  const relics = Array.from({ length: count }, (_, index): Relic => {
    const kind = choose(5) < 3 ? 'normal' : 'deep'
    const stableInstanceId = SLOT_ID + '/' + index
    if (choose(7) === 0) referenced.add(stableInstanceId)
    return {
      stableInstanceId,
      itemId: (kind === 'normal' ? 100 : 30000) + choose(36),
      kind,
      color: COLORS[choose(COLORS.length)],
      quality: TIERS[choose(TIERS.length)],
      favorite: choose(10) === 0,
      positiveEffects: [12000 + choose(16), 12100 + choose(16), 12200 + choose(16)],
      negativeEffects: kind === 'deep' && choose(10) < 6 ? [13000 + choose(8)] : [],
      acquisitionId: (index * 131071) % count,
      rawReference: { slotId: SLOT_ID, handle: index, stateIndex: index, entryIndex: index },
    }
  })
  return { relics, referenced }
}

const effects = new Map<number, EffectDefinition>()
for (const prefix of [12000, 12100, 12200, 13000]) {
  for (let index = 0; index < (prefix === 13000 ? 8 : 16); index++) {
    const effectId = prefix + index
    effects.set(effectId, {
      effectId,
      tier: (index % 3) + 1,
      localizations: { 'zh-CN': '合成属性 ' + index, en: 'Simulated effect ' + index },
      polarity: prefix === 13000 ? 'negative' : 'positive',
      conditions: [],
      evidence: ['Synthetic inventory benchmark'],
      confidence: 'verified',
      dataVersion: 'benchmark',
      stackRule: 'additive',
      applicableHeroes: index % 2 === 0 ? 'any' : [1],
    })
  }
}

const filters: Record<string, InventoryFilter> = {
  'localized-query': { ...emptyFilter(), query: 'simulated effect 7' },
  'mixed-effect-filter': {
    ...emptyFilter(),
    kind: 'deep',
    positive: { include: [12003, 12107, 12202], exclude: [12213], match: 'any', minTier: 2 },
    negative: { include: [], exclude: [13003, 13005], match: 'all' },
  },
  'all-sorted': { ...emptyFilter(), order: 'acquired' },
}

let inventory = makeInventory(1)
let lastFiltered: readonly Relic[] = []
let fixture: File
let expectedCount = 0
let lastParsed: SaveDocument | undefined
let terminateProbedWorker: (() => void) | undefined
let comparisonBuffers: [Uint8Array, Uint8Array]

function prepareInventory(count: number) {
  inventory = makeInventory(count)
  lastFiltered = []
}

function filterTrial(name: string, runs: number) {
  const filter = filters[name]
  if (!filter) throw new Error('Unknown filter workload')
  const context = { definitions: effects, referenced: inventory.referenced }
  const samplesMs = []
  for (let index = 0; index < runs; index++) {
    const start = performance.now()
    const result = filterInventory(inventory.relics, filter, context)
    samplesMs.push(performance.now() - start)
    lastFiltered = result
  }
  return {
    samplesMs,
    count: lastFiltered.length,
    first: lastFiltered[0]?.stableInstanceId,
    last: lastFiltered.at(-1)?.stableInstanceId,
  }
}

async function prepareParser(path: string, count: number) {
  const response = await fetch(path)
  if (!response.ok) throw new Error('Synthetic benchmark fixture unavailable')
  fixture = new File([await response.blob()], 'synthetic-performance.sl2')
  expectedCount = count
  lastParsed = undefined
  return fixture.size
}

async function parseTrial(retainWorker = false) {
  const NativeWorker = window.Worker
  if (retainWorker) {
    window.Worker = class extends NativeWorker {
      terminate() {
        // Capture a separate out-of-band post-response heap sample.
        terminateProbedWorker = () => super.terminate()
      }
    }
  }
  let observed = 0
  try {
    const start = performance.now()
    const result = await importSave(fixture, {
      signal: new AbortController().signal,
      onProgress(completed) {
        observed = completed
      },
    })
    const ms = performance.now() - start
    const count = result.slots[0]?.relics.length
    if (
      count !== expectedCount ||
      result.slots.length !== 1 ||
      observed !== 14 ||
      result.slots[0].presets?.length !== 1
    )
      throw new Error('Parsed benchmark fixture differs from expected structure')
    lastParsed = result
    return { ms, count: lastParsed.slots[0].relics.length }
  } finally {
    window.Worker = NativeWorker
  }
}

function finishHeapProbe() {
  terminateProbedWorker?.()
  terminateProbedWorker = undefined
}

function prepareComparator(bytes: number) {
  const left = new Uint8Array(bytes)
  for (let index = 0; index < bytes; index++) left[index] = index % 251
  comparisonBuffers = [left, Uint8Array.from(left)]
}

function compareJs(left: Uint8Array, right: Uint8Array) {
  const length = Math.min(left.length, right.length)
  for (let index = 0; index < length; index++) if (left[index] !== right[index]) return index
  return left.length === right.length ? -1 : length
}

function compareJsWords(left: Uint8Array, right: Uint8Array) {
  const width = Uint32Array.BYTES_PER_ELEMENT
  const length = Math.min(left.length, right.length)
  const wholeWords = Math.floor(length / width)
  const a = new Uint32Array(left.buffer, left.byteOffset, wholeWords)
  const b = new Uint32Array(right.buffer, right.byteOffset, wholeWords)
  let word = 0
  while (word < wholeWords && a[word] === b[word]) word++
  for (let index = word * width; index < length; index++) {
    if (left[index] !== right[index]) return index
  }
  return left.length === right.length ? -1 : length
}

async function compareTrial(
  mode: 'js-byte' | 'js-word' | 'wasm',
  mismatch: 'none' | 'last' | 'first',
  runs: number,
) {
  const [left, right] = comparisonBuffers
  const expected = mismatch === 'none' ? -1 : mismatch === 'first' ? 0 : left.length - 1
  if (expected >= 0) right[expected] ^= 1
  const samplesMs = []
  try {
    for (let index = 0; index < runs; index++) {
      const start = performance.now()
      const result =
        mode === 'wasm'
          ? await firstDifference(left, right)
          : mode === 'js-word'
            ? compareJsWords(left, right)
            : compareJs(left, right)
      samplesMs.push(performance.now() - start)
      if (result !== expected) throw new Error('Byte comparator returned an unexpected offset')
    }
    return samplesMs
  } finally {
    if (expected >= 0) right[expected] ^= 1
  }
}

Object.assign(window, {
  benchmark: {
    filterTrial,
    prepareInventory,
    prepareParser,
    parseTrial,
    finishHeapProbe,
    prepareComparator,
    compareTrial,
  },
})
