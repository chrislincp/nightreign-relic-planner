import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { makeSyntheticContainer, makeSyntheticSlot, PRESET } from './format.fixture'

it('compares encrypted inputs with an independent implementation and only reports ranges and counts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nightreign-synthetic-'))
  try {
    const a = join(dir, 'before')
    const b = join(dir, 'after')
    const slot = makeSyntheticSlot()
    writeFileSync(a, makeSyntheticContainer(slot))
    slot.write('Name', PRESET + 4, 'utf16le')
    writeFileSync(b, makeSyntheticContainer(slot))
    const text = execFileSync(process.execPath, ['scripts/compare-backups.mjs', a, b], {
      encoding: 'utf8',
      timeout: 40_000,
    })
    expect(text).not.toContain('Name')
    expect(text).not.toContain(dir)
    const report = JSON.parse(text)
    expect(report.checkedEntries).toBe(14)
    expect(report.envelopeChangedBytes).toBe(0)
    expect(report.changedEntries).toHaveLength(1)
    expect(report.changedEntries[0]).toMatchObject({
      index: 2,
      changedBytes: 4,
      presetChanges: { namesChanged: 1, bytesChangedOutsideCandidateTable: 0 },
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 45_000)
