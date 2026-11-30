import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { execFileSync, readFileSync, writeFileSync } = vi.hoisted(() => ({
  execFileSync: vi.fn(),
  readFileSync: vi.fn(),
  writeFileSync: vi.fn(),
}))
vi.mock('node:child_process', () => ({ execFileSync }))
vi.mock('node:fs', () => ({ readFileSync, writeFileSync }))

const root = { name: 'notices-fixture', version: '1.0.0', path: process.cwd() }
const manifest = { ...root, dependencies: { alpha: '1.0.0', beta: '1.0.0', gamma: '1.0.0' } }
const packageNames = ['alpha', 'beta', 'gamma', 'transitive']
const packagePath = (name: string) => join(root.path, 'synthetic-packages', name)
const alpha = { path: packagePath('alpha') }
const beta = { path: packagePath('beta') }
const gamma = {
  path: packagePath('gamma'),
  dependencies: { alpha, transitive: { path: packagePath('transitive') } },
}
const listedRoot = { ...root, dependencies: { gamma, beta, alpha } }
const listArgs = ['list', '--prod', '--depth', 'Infinity', '--json']
const pnpmScript = 'C:\\synthetic\\pnpm.cjs'
const pnpmExecutable = 'C:\\synthetic\\pnpm.exe'

describe('release notices', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.resetAllMocks()
    vi.stubEnv('npm_execpath', pnpmScript)

    const files = new Map([
      ['package.json', JSON.stringify(manifest)],
      ['docs/THIRD_PARTY.md', 'Synthetic source notes'],
      ['src/domain/save/UPSTREAM-LICENSES.txt', 'Synthetic upstream notes'],
    ])
    for (const name of packageNames) {
      files.set(
        join(packagePath(name), 'package.json'),
        JSON.stringify({ name, version: '1.0.0', license: 'MIT' }),
      )
      files.set(join(packagePath(name), 'LICENSE'), 'Permission is hereby granted')
    }
    readFileSync.mockImplementation((path: string) => {
      const contents = files.get(path)
      if (contents === undefined) throw new Error(`Unexpected fixture read: ${path}`)
      return contents
    })
  })

  afterEach(() => vi.unstubAllEnvs())

  it.each([
    { description: 'an empty listing', listing: [] },
    { description: 'an empty root entry', listing: [{}] },
    { description: 'a different root name', listing: [{ ...listedRoot, name: 'other' }] },
    { description: 'a different root version', listing: [{ ...listedRoot, version: '2.0.0' }] },
    {
      description: 'a different root path',
      listing: [{ ...listedRoot, path: join(root.path, 'other') }],
    },
  ])('rejects $description before writing notices', async ({ listing }) => {
    execFileSync.mockReturnValue(JSON.stringify(listing))
    await expect(vi.importActual('../scripts/release-notices.mjs')).rejects.toThrow(
      'Expected pnpm list to report the project root notices-fixture@1.0.0',
    )
    expect(writeFileSync).not.toHaveBeenCalled()
  })

  it.each([
    { description: 'no dependency map', listing: [root], missing: 'alpha, beta, gamma' },
    {
      description: 'a direct dependency listed only transitively',
      listing: [{ ...root, dependencies: { beta, gamma } }],
      missing: 'alpha',
    },
  ])('rejects $description before writing notices', async ({ listing, missing }) => {
    execFileSync.mockReturnValue(JSON.stringify(listing))
    await expect(vi.importActual('../scripts/release-notices.mjs')).rejects.toThrow(
      `pnpm list is missing direct production dependencies: ${missing}`,
    )
    expect(writeFileSync).not.toHaveBeenCalled()
  })

  it('rejects direct dependency keys pointing to a different installed package', async () => {
    const dependencies = { alpha, beta: alpha, gamma: alpha }
    execFileSync.mockReturnValue(JSON.stringify([{ ...root, dependencies }]))
    await expect(vi.importActual('../scripts/release-notices.mjs')).rejects.toThrow(
      'Installed package metadata does not match the pnpm listing for beta',
    )
    expect(writeFileSync).not.toHaveBeenCalled()
  })

  it.each([
    { pnpm: pnpmScript, command: process.execPath, args: [pnpmScript, ...listArgs] },
    { pnpm: pnpmExecutable, command: pnpmExecutable, args: listArgs },
  ])('collects four distinct notices when using $pnpm', async ({ pnpm, command, args }) => {
    vi.stubEnv('npm_execpath', pnpm)
    execFileSync.mockReturnValue(JSON.stringify([listedRoot]))
    await vi.importActual('../scripts/release-notices.mjs')

    expect(execFileSync).toHaveBeenCalledWith(command, args, { encoding: 'utf8' })
    const notices = packageNames.map((name) => `${name}@1.0.0\n\nPermission is hereby granted`)
    expect(writeFileSync).toHaveBeenCalledExactlyOnceWith(
      'dist/third-party-notices.txt',
      ['Synthetic source notes', 'Synthetic upstream notes', ...notices].join('\n\n') + '\n',
    )
  })
})
