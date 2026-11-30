import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'

it('refuses a configured remote browser before checking backup files', () => {
  const result = spawnSync(process.execPath, ['scripts/verify-private-backups.mjs', 'absent'], {
    env: { ...process.env, SELENIUM_REMOTE_URL: 'unused-test-endpoint' },
    encoding: 'utf8',
  })
  expect(result.status).toBe(2)
  expect(result.stderr).toContain('请清除远程浏览器配置')
  expect(result.stderr).not.toContain('unused-test-endpoint')
})

it('rejects both forms of UNC path before a filesystem lookup', () => {
  const source = `
    import { requireLocalBackupFiles } from './scripts/local-backup-files.mjs'
    for (const input of process.argv.slice(1)) {
      try { requireLocalBackupFiles([input]); process.exit(1) }
      catch (error) { if (error.message !== 'local-files-required') process.exit(2) }
    }
  `
  const result = spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    source,
    String.raw`\\example.invalid\share\sample`,
    String.raw`\\?\UNC\example.invalid\share\sample`,
  ])
  expect(result.status).toBe(0)
})
