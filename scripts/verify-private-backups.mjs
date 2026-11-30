// Read only local backups selected via Chromium's File API. The Node runner
// receives fixed pass/fail categories, never parsed documents or private values.
import { resolve, join } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { chromium } from '@playwright/test'

let browser
try {
  if (process.argv.length !== 3) throw new Error()
  const root = fileURLToPath(new URL('../', import.meta.url))
  const directory = resolve(process.argv[2])
  const result = await build({
    configFile: false,
    envFile: false,
    root,
    logLevel: 'silent',
    build: {
      write: false,
      lib: {
        entry: join(root, 'src/domain/save/private-comparison/browser.ts'),
        formats: ['iife'],
        name: 'CheckLocalBackups',
      },
      minify: true,
    },
  })
  const output = Array.isArray(result) ? result[0].output : result.output
  const script = output.find((x) => x.type === 'chunk').code.replace(/<\/script/gi, '<\\/script')
  const digest = createHash('sha256').update(script).digest('base64')
  const html = `<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}'; connect-src 'none'; form-action 'none'"><input type=file id=m><input type=file id=s0><input type=file id=s1><input type=file id=s2><script>${script}</script>`
  browser = await chromium.launch({ args: ['--disable-background-networking'] })
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const url = 'https://private-comparison.invalid/'
  await context.route('**/*', (route) =>
    route.request().url() === url && route.request().resourceType() === 'document'
      ? route.fulfill({ status: 200, contentType: 'text/html', body: html })
      : route.abort(),
  )
  const tab = await context.newPage()
  await tab.goto(url)
  await context.setOffline(true)
  await tab.locator('#m').setInputFiles(join(directory, 'expected.json'))
  for (const [i, stage] of ['A', 'B', 'C'].entries())
    await tab.locator('#s' + i).setInputFiles(join(directory, stage + '.sl2'))
  const report = await tab.evaluate(() => {
    const files = (id) => document.getElementById(id).files[0]
    return window.CheckLocalBackups.compareSelectedFiles(files('m'), ['s0', 's1', 's2'].map(files))
  })
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  process.exitCode = report.result === 'match' ? 0 : 1
} catch {
  process.stderr.write(
    '本机对照未完成。请核对 Chromium、依赖、备份目录、expected.json 和 A/B/C 三份文件。\n',
  )
  process.exitCode = 2
} finally {
  if (browser) await browser.close()
}
