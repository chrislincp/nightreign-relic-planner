import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// pnpm run exposes its CLI entry point. On Windows the PATH command may be
// a .cmd shim, which cannot be started directly with execFileSync.
const pnpm = process.env.npm_execpath ?? 'pnpm'
const args = ['list', '--prod', '--depth', 'Infinity', '--json']
const isScript = /\.[cm]?js$/i.test(pnpm)
const productionPackages = JSON.parse(
  execFileSync(isScript ? process.execPath : pnpm, isScript ? [pnpm, ...args] : args, {
    encoding: 'utf8',
  }),
)
const notices = new Map()

function collect(dependencies = {}) {
  for (const { path, dependencies: children } of Object.values(dependencies)) {
    const { name, version, license } = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'))
    const identity = `${name}@${version}`
    if (notices.has(identity)) continue

    if (license !== 'MIT') {
      throw new Error(`${identity} declares ${license ?? 'no license'}. Review its redistribution terms.`)
    }
    const notice = readFileSync(join(path, 'LICENSE'), 'utf8').trim()
    if (!notice.includes('Permission is hereby granted')) {
      throw new Error(`${identity} has an unexpected MIT notice`)
    }

    notices.set(identity, notice)
    collect(children)
  }
}

for (const entry of productionPackages) collect(entry.dependencies)
const libraryNotices = [...notices.keys()]
  .sort()
  .map((identity) => `${identity}\n\n${notices.get(identity)}`)
const sourceNotices = ['docs/THIRD_PARTY.md', 'src/domain/save/UPSTREAM-LICENSES.txt']
  .map((file) => readFileSync(file, 'utf8').trim())
  .join('\n\n')
writeFileSync('dist/third-party-notices.txt', [sourceNotices, ...libraryNotices].join('\n\n') + '\n')
console.log(`Included third-party source notes and ${notices.size} npm license notices`)
