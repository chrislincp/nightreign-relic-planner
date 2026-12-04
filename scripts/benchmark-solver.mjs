import { mkdtemp, rm } from 'node:fs/promises'
import { cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { build, preview } from 'vite'

const overflowPolicy = process.env.BENCH_OVERFLOW_POLICY
if (overflowPolicy !== undefined && !['warn', 'penalize', 'forbid'].includes(overflowPolicy)) {
  throw new Error('Expected BENCH_OVERFLOW_POLICY to be warn, penalize, or forbid.')
}

const outDir = await mkdtemp(join(tmpdir(), 'nightreign-solver-bench-'))
const buildOptions = {
  outDir,
  emptyOutDir: true,
  rollupOptions: { input: fileURLToPath(new URL('./benchmark-solver.html', import.meta.url)) },
}
let browser
let server
try {
  await build({ build: buildOptions, publicDir: false, logLevel: 'warn' })
  server = await preview({ build: buildOptions, preview: { host: '127.0.0.1', port: 0 } })
  const origin = server.resolvedUrls.local[0]
  browser = await chromium.launch(process.env.BENCH_CHROME === '1' ? { channel: 'chrome' } : {})
  const page = await browser.newPage()
  const cdp = await page.context().newCDPSession(page)
  let workerSession
  let nextMessageId = 0
  cdp.on('Target.attachedToTarget', ({ sessionId, targetInfo }) => {
    if (targetInfo.type === 'worker') workerSession = sessionId
  })
  await cdp.send('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: false,
  })

  async function heapMiB() {
    if (!workerSession) throw new Error('Solver worker was not detected by DevTools.')
    const id = ++nextMessageId
    const usage = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cdp.off('Target.receivedMessageFromTarget', handler)
        reject(new Error('Worker heap measurement timed out.'))
      }, 5000)
      const handler = ({ message, sessionId }) => {
        const reply = JSON.parse(message)
        if (sessionId !== workerSession || reply.id !== id) return
        clearTimeout(timeout)
        cdp.off('Target.receivedMessageFromTarget', handler)
        if (reply.error) reject(new Error(reply.error.message))
        else resolve(reply.result.usedSize / 2 ** 20)
      }
      cdp.on('Target.receivedMessageFromTarget', handler)
    })
    await cdp.send('Target.sendMessageToTarget', {
      sessionId: workerSession,
      message: JSON.stringify({ id, method: 'Runtime.getHeapUsage' }),
    })
    return usage
  }

  await page.goto(new URL('/scripts/benchmark-solver.html', origin).href)
  await page.waitForFunction(() => typeof window.runTrial === 'function')
  const trial = (size, stress, cancel) =>
    page.evaluate(
      ({ size, stress, cancel, overflowPolicy }) =>
        window.runTrial(size, stress, cancel, overflowPolicy),
      { size, stress, cancel, overflowPolicy },
    )

  console.log(
    JSON.stringify({
      platform: platform(),
      release: release(),
      cpu: cpus()[0].model,
      logicalCores: cpus().length,
      ramGiB: totalmem() / 2 ** 30,
      browser: browser.version(),
      node: process.version,
      overflowPolicy: overflowPolicy ?? 'default',
    }),
  )
  for (const size of [1000, 2000, 5000]) {
    await trial(size, false, false)
    const samples = []
    const heaps = []
    for (let run = 0; run < 12; run++) {
      samples.push(await trial(size, false, false))
      heaps.push(await heapMiB())
    }
    const times = samples.map((sample) => sample.elapsedMs).sort((a, b) => a - b)
    const roundTrips = samples.map((sample) => sample.roundTripMs).sort((a, b) => a - b)
    const p95 = (values) => values[Math.ceil(0.95 * values.length) - 1]
    console.log(
      JSON.stringify({
        size,
        runs: samples.length,
        averageMs: times.reduce((sum, time) => sum + time, 0) / times.length,
        p95Ms: p95(times),
        p95RoundTripMs: p95(roundTrips),
        maxWorkerHeapMiB: Math.max(...heaps),
        statuses: [...new Set(samples.map((sample) => sample.status))],
        resultCounts: [...new Set(samples.map((sample) => sample.count))],
        maxOverflowCount: Math.max(...samples.map((sample) => sample.maxOverflowCount)),
        maxOverflowPenalty: Math.max(...samples.map((sample) => sample.maxOverflowPenalty)),
        nodes: samples[0].nodes,
        leaves: samples[0].leaves,
        pruned: samples[0].pruned,
      }),
    )
  }
  console.log(JSON.stringify({ stress: await trial(1000, true, false), heapMiB: await heapMiB() }))
  console.log(JSON.stringify({ cancel: await trial(1000, true, true), heapMiB: await heapMiB() }))
} finally {
  await browser?.close()
  await server?.close()
  await rm(outDir, { recursive: true, force: true })
}
