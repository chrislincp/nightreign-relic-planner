import { spawnSync } from 'node:child_process'
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

it('rejects UNC and device paths before calling the action', () => {
  const source = `
    import { withLocalBackupFiles } from './scripts/local-backup-files.mjs'
    for (const input of process.argv.slice(1)) {
      try { await withLocalBackupFiles([input], () => process.exit(1)); process.exit(1) }
      catch (error) { if (error.message !== 'local-files-required') process.exit(2) }
    }
  `
  const result = spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    source,
    String.raw`\\example.invalid\share\sample`,
    String.raw`\\?\UNC\example.invalid\share\sample`,
    '//example.invalid/share/sample',
    String.raw`\\.\NUL`,
  ])
  expect(result.status).toBe(0)
})

it.runIf(process.platform === 'win32')(
  'holds synthetic backups for read-only access and releases them on completion or error',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nrp-win-d2-'))
    const first = join(dir, 'first 合成.txt')
    const second = join(dir, 'second 合成.txt')
    const missing = join(dir, 'missing.txt')
    const source = String.raw`
      import assert from 'node:assert/strict'
      import { open, readFile } from 'node:fs/promises'
      import { withLocalBackupFiles } from './scripts/local-backup-files.mjs'

      const [first, second, missing] = process.argv.slice(1)
      const openForWrite = async (path) => (await open(path, 'r+')).close()
      let stage = 'read-and-hold'
      try {
        const result = await withLocalBackupFiles([first, second], async ([left, right]) => {
          assert.equal(await readFile(left, 'utf8'), 'first-fixture')
          assert.equal(await readFile(right, 'utf8'), 'second-fixture')
          await assert.rejects(openForWrite(left), { code: 'EBUSY' })
          return 'complete'
        })
        assert.equal(result, 'complete')
        stage = 'release-after-success'
        await openForWrite(first)

        stage = 'release-after-action-error'
        const failed = new Error('fixture-action-failed')
        await assert.rejects(
          withLocalBackupFiles([first], async () => { throw failed }),
          (error) => error === failed,
        )
        await openForWrite(first)

        stage = 'release-after-acquisition-error'
        await assert.rejects(
          withLocalBackupFiles([first, missing], () => assert.fail()),
          { message: 'local-files-required' },
        )
        await openForWrite(first)
      } catch {
        process.stderr.write(stage + '\n')
        process.exitCode = 1
      }
    `
    try {
      await writeFile(first, 'first-fixture')
      await writeFile(second, 'second-fixture')
      const result = spawnSync(
        process.execPath,
        ['--input-type=module', '--eval', source, first, second, missing],
        { encoding: 'utf8', timeout: 40_000 },
      )
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toBe('')
      expect(result.stderr).toBe('')
    } finally {
      await Promise.allSettled([unlink(first), unlink(second)])
      await rmdir(dir)
    }
  },
  45_000,
)
