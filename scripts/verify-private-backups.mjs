// Read only local backups selected via Chromium's File API. The Node runner
// receives fixed pass/fail categories, never parsed documents or private values.
import { resolve, join } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { chromium } from '@playwright/test'
import { withLocalBackupFiles } from './local-backup-files.mjs'

let browser
try {
  if (process.env.SELENIUM_REMOTE_URL) throw new Error('local-browser-required')
  const args = process.argv.slice(2)
  if (args.some((arg) => /^[\\/]{2}/.test(arg))) throw new Error('local-files-required')
  const addTwice = args[0] === '--add-twice'
  let files
  if (addTwice && args.length === 5) {
    files = args.slice(1).map((file) => resolve(file))
  } else if (!addTwice && args.length === 1) {
    files = ['expected.json', 'A.sl2', 'B.sl2', 'C.sl2'].map((file) => resolve(args[0], file))
  } else {
    throw new Error()
  }
  const root = fileURLToPath(new URL('../', import.meta.url))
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
  const report = await withLocalBackupFiles(files, async (localFiles) => {
    for (const [i, id] of ['m', 's0', 's1', 's2'].entries())
      await tab.locator('#' + id).setInputFiles(localFiles[i])
    return tab.evaluate((twoAdds) => {
      const file = (id) => document.getElementById(id).files[0]
      const compare = twoAdds
        ? window.CheckLocalBackups.compareAddedFiles
        : window.CheckLocalBackups.compareSelectedFiles
      return compare(file('m'), ['s0', 's1', 's2'].map(file))
    }, addTwice)
  })
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  process.exitCode = report.result === 'match' ? 0 : 1
} catch (error) {
  process.stderr.write(
    error.message === 'local-browser-required'
      ? '本机对照需要本地 Chromium。请清除远程浏览器配置。\n'
      : '本机对照未完成。请核对 Chromium、依赖、命令参数和本地输入文件。\n',
  )
  process.exitCode = 2
} finally {
  if (browser) await browser.close()
}
