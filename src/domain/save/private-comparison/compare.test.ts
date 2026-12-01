import { describe, expect, it } from 'vitest'
import { compareSelectedFiles } from './browser'
import { makeObservedScenario } from './scenario.fixture'

function trial(
  mutate?: (manifest: ReturnType<typeof makeObservedScenario>['manifest']) => void,
  substituteB = false,
) {
  const { manifest, a, b, c } = makeObservedScenario()
  mutate?.(manifest)
  const privateName = 'never-print-this-private-name'
  const manifestFile = new File([JSON.stringify(manifest)], privateName)
  const backups = [a, b, substituteB ? b : c].map(
    (bytes) => new File([new Uint8Array(bytes)], privateName),
  )
  return compareSelectedFiles(manifestFile, backups)
}

describe('private observation checks', () => {
  it('replays ordinary/deep inventory, added and renamed preset across original and modified backups', async () => {
    const report = await trial()
    expect(report.result).toBe('match')
    if (!('checks' in report)) throw new Error('Missing comparison results')
    expect(report.checks).toHaveLength(10)
  })
  it('rejects wrong inventory counts, mismatched owned assignments and missing rename without returning game fields', async () => {
    const report = await trial((m) => {
      m.samples.B[0].normal = 99
      m.build.assignments[0]!.favorite = false
    }, true)
    expect(report.result).toBe('mismatch')
    if (!('checks' in report)) throw new Error('Missing comparison results')
    expect(report.checks.filter((c) => !c.pass).map((c) => c.check)).toEqual([
      'B.inventory-and-preset-counts',
      'B.expected-six-slots',
      'C.expected-six-slots',
      'B-C.rename-only-with-identical-instances',
    ])
    expect(JSON.stringify(report)).not.toMatch(/Observation|never-print|90123|synthetic-app|c08000/)
  })
  it('rejects incomplete manifests and typos', async () => {
    const result = await trial((m) => {
      Object.assign(m, { expectedPrize: 'private text' })
    })
    expect(result).toEqual({ result: 'invalid-expectations' })
  })
})
