import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { build, preview } from 'vite'
import { benchmarkContainer } from './fixture.mjs'

const MiB = 2 ** 20
const inventorySizes = [1000, 2000, 5000]
const filterWorkloads = ['localized-query', 'mixed-effect-filter', 'all-sorted']
const parseFixtures = [
  { count: 1000, padding: 0 },
  { count: 2000, padding: 0 },
  { count: 3065, padding: 0 },
  { count: 3065, padding: 8 * MiB },
]
const outDir = await mkdtemp(join(tmpdir(), 'nightreign-browser-bench-'))
const buildOptions = {
  outDir,
  emptyOutDir: true,
  rollupOptions: { input: fileURLToPath(new URL('./benchmark.html', import.meta.url)) },
}

function report(data) {
  console.log(JSON.stringify(data))
}

function durations(samples) {
  const ordered = [...samples].sort((a, b) => a - b)
  return {
    runs: samples.length,
    meanMs: samples.reduce((sum, sample) => sum + sample, 0) / samples.length,
    p95Ms: ordered[Math.ceil(samples.length * 0.95) - 1],
  }
}

function usageMiB({ usedSize, backingStorageSize }) {
  return {
    heapMiB: usedSize / MiB,
    backingMiB: backingStorageSize === undefined ? null : backingStorageSize / MiB,
  }
}

async function inspectWorkerHeap(cdp, run) {
  let workerSession
  const onTarget = ({ sessionId, targetInfo }) => {
    if (targetInfo.type === 'worker') workerSession = sessionId
  }
  cdp.on('Target.attachedToTarget', onTarget)
  try {
    await cdp.send('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: false,
    })
    await run()
    if (!workerSession) throw new Error('DevTools did not attach to the parser Worker')
    const response = new Promise((resolve, reject) => {
      function onMessage({ message, sessionId }) {
        if (sessionId !== workerSession) return
        const reply = JSON.parse(message)
        if (reply.id !== 1) return
        clearTimeout(timeout)
        cdp.off('Target.receivedMessageFromTarget', onMessage)
        if (reply.error) reject(new Error(reply.error.message))
        else resolve(reply.result)
      }
      const timeout = setTimeout(() => {
        cdp.off('Target.receivedMessageFromTarget', onMessage)
        reject(new Error('Worker heap query timed out'))
      }, 5000)
      cdp.on('Target.receivedMessageFromTarget', onMessage)
    })
    await cdp.send('Target.sendMessageToTarget', {
      sessionId: workerSession,
      message: JSON.stringify({ id: 1, method: 'Runtime.getHeapUsage' }),
    })
    return usageMiB(await response)
  } finally {
    cdp.off('Target.attachedToTarget', onTarget)
    await cdp.send('Target.setAutoAttach', {
      autoAttach: false,
      waitForDebuggerOnStart: false,
      flatten: false,
    })
  }
}

let server
let browser
try {
  await build({ build: buildOptions, publicDir: false, logLevel: 'warn' })
  for (const [index, { count, padding }] of parseFixtures.entries()) {
    await writeFile(join(outDir, 'synthetic-' + index + '.sl2'), benchmarkContainer(count, padding))
  }
  server = await preview({
    build: buildOptions,
    preview: { host: '127.0.0.1', port: 0 },
  })
  browser = await chromium.launch(process.env.BENCH_CHROME === '1' ? { channel: 'chrome' } : {})
  const page = await browser.newPage()
  const cdp = await page.context().newCDPSession(page)
  await page.goto(new URL('/tests/performance/benchmark.html', server.resolvedUrls.local[0]).href)
  await page.waitForFunction(() => Boolean(window.benchmark))
  const pageMemory = async (gc = true) => {
    if (gc) await cdp.send('HeapProfiler.collectGarbage')
    return usageMiB(await cdp.send('Runtime.getHeapUsage'))
  }
  report({
    environment: {
      platform: platform(),
      osKernel: release(),
      cpu: cpus()[0].model,
      logicalCores: cpus().length,
      ramGiB: totalmem() / 2 ** 30,
      browser: browser.version(),
      node: process.version,
    },
    beforeWorkload: await pageMemory(),
  })

  for (const size of inventorySizes) {
    await page.evaluate((count) => window.benchmark.prepareInventory(count), size)
    for (const workload of filterWorkloads) {
      const run = (runs) =>
        page.evaluate(({ workload, runs }) => window.benchmark.filterTrial(workload, runs), {
          workload,
          runs,
        })
      const warm = await run(10)
      const { samplesMs, ...selection } = await run(60)
      if (
        !selection.count ||
        selection.count !== warm.count ||
        selection.first !== warm.first ||
        selection.last !== warm.last
      ) {
        throw new Error('Filter workload selection changed or was empty')
      }
      report({
        type: 'filter',
        size,
        workload,
        ...selection,
        ...durations(samplesMs),
        page: await pageMemory(),
      })
    }
  }

  await page.evaluate(() => window.benchmark.prepareInventory(1))
  for (const [index, { count, padding }] of parseFixtures.entries()) {
    const bytes = await page.evaluate(
      ({ index, count }) => window.benchmark.prepareParser('/synthetic-' + index + '.sl2', count),
      { index, count },
    )
    for (let warmup = 0; warmup < 4; warmup++)
      await page.evaluate(() => window.benchmark.parseTrial())
    const samples = []
    for (let run = 0; run < 24; run++) {
      samples.push((await page.evaluate(() => window.benchmark.parseTrial())).ms)
    }
    let worker
    try {
      worker = await inspectWorkerHeap(cdp, () =>
        page.evaluate(() => window.benchmark.parseTrial(true)),
      )
    } finally {
      await page.evaluate(() => window.benchmark.finishHeapProbe())
    }
    report({
      type: 'parse',
      count,
      padding,
      bytes,
      ...durations(samples),
      worker,
      page: await pageMemory(),
    })
  }
  const bytes = 8 * MiB
  await page.evaluate((bytes) => window.benchmark.prepareComparator(bytes), bytes)
  for (const mismatch of ['none', 'last', 'first']) {
    for (const mode of ['js-byte', 'js-word', 'wasm']) {
      const run = (runs) =>
        page.evaluate(
          ({ mode, mismatch, runs }) => window.benchmark.compareTrial(mode, mismatch, runs),
          { mode, mismatch, runs },
        )
      await run(5)
      report({ type: 'comparator', bytes, mode, mismatch, ...durations(await run(30)) })
    }
  }
} finally {
  await browser?.close()
  await server?.close()
  await rm(outDir, { recursive: true, force: true })
}
