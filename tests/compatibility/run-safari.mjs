import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { benchmarkContainer } from '../performance/fixture.mjs'

const outDir = await mkdtemp(join(tmpdir(), 'nightreign-native-safari-'))
const html = 'tests/compatibility/safari.html'
const fixture = benchmarkContainer(6)
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "img-src 'self' data:",
].join('; ')
const mime = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.html': 'text/html; charset=utf-8',
}
let ready = false
const attempts = []
let settle
const result = new Promise((resolve) => {
  settle = resolve
})
const server = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1')
  res.setHeader('Content-Security-Policy', CSP)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'GET') {
    res.writeHead(405).end()
    return
  }
  if (pathname === '/report') {
    const browser = req.headers['user-agent'] ?? ''
    res.writeHead(204).end()
    settle({
      browser,
      restrictionsActive: ready,
      attemptsAfterReady: attempts,
      status: searchParams.get('result'),
      checkCount: Number(searchParams.get('count')),
      failedStep: searchParams.get('message'),
    })
    return
  }
  if (ready) {
    attempts.push(pathname)
    res.writeHead(503).end()
    return
  }
  if (pathname === '/ready') {
    ready = true
    res.writeHead(204).end()
    return
  }
  if (pathname === '/synthetic.sl2') {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(fixture)
    return
  }
  const relativePath = pathname === '/' ? html : pathname.slice(1)
  if (relativePath !== html && !/^assets\/[\w.-]+\.(js|wasm)$/.test(relativePath)) {
    res.writeHead(404).end()
    return
  }
  try {
    const body = await readFile(join(outDir, relativePath))
    res.writeHead(200, { 'Content-Type': mime[extname(relativePath)] }).end(body)
  } catch {
    res.writeHead(404).end()
  }
})

let watchdog
try {
  await build({
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: { input: fileURLToPath(new URL('./safari.html', import.meta.url)) },
    },
    publicDir: false,
    logLevel: 'warn',
  })
  await new Promise((resolve, reject) => {
    server.on('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  console.log('Loopback Safari harness http://127.0.0.1:' + server.address().port + '/')
  const summary = await Promise.race([
    result,
    new Promise((_, reject) => {
      watchdog = setTimeout(() => reject(new Error('No browser report received')), 180_000)
    }),
  ])
  console.log(JSON.stringify(summary))
  if (
    summary.status !== 'pass' ||
    summary.attemptsAfterReady.length ||
    !summary.restrictionsActive
  ) {
    process.exitCode = 1
  }
} finally {
  clearTimeout(watchdog)
  server.close()
  await rm(outDir, { recursive: true, force: true })
}
