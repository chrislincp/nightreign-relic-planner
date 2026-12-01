import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { makeSyntheticContainer, makeSyntheticSlot, PRESET, PRESET_MARKER } from './format.fixture'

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
      presetChanges: {
        namesChanged: 1,
        bytesChangedOutsideCandidateTable: 0,
        fields: {
          namesWithZeroTail: 1,
          heroPresetSelectorsChanged: 0,
          occupiedBothCountersChanged: 0,
        },
      },
    })
    slot[PRESET + 3]++
    const second = PRESET + 80
    slot.copy(slot, second, PRESET, second)
    slot[second] = 1
    slot[second + 3] = 0
    slot[second + 72] = 1
    slot[PRESET_MARKER + 20 + 1] = 1
    slot[PRESET + 8000] = 1
    writeFileSync(b, makeSyntheticContainer(slot))
    const added = JSON.parse(
      execFileSync(process.execPath, ['scripts/compare-backups.mjs', a, b], {
        encoding: 'utf8',
        timeout: 40_000,
      }),
    )
    expect(added.changedEntries[0].presetChanges).toMatchObject({
      added: 1,
      fields: {
        occupiedBoth: 1,
        occupiedBothCountersPlusOne: 1,
        addedWithZeroCounter: 1,
        trailer72To80Changed: 1,
        heroPresetSelectorsChanged: 1,
        activeVesselsChanged: 0,
        heroVesselTablesChanged: 0,
        byte2Changed: 0,
        padding40To44Changed: 0,
      },
      outside: {
        beforeHeroHeaders: 0,
        heroHeadersAndVessels: 1,
        extraVesselsAndTerminator: 0,
        afterTable: 1,
      },
      bytesChangedOutsideCandidateTable: 2,
    })
    function versionClasses(slotNumber: number) {
      return JSON.parse(
        execFileSync(
          process.execPath,
          ['scripts/compare-backups.mjs', '--version-classes', String(slotNumber), a, b],
          { encoding: 'utf8', timeout: 40_000 },
        ),
      )
    }
    expect(versionClasses(3)).toEqual({ slotWordAt4: 'same', entry12Plaintext: 'same' })
    slot.writeUInt32LE(42, 4)
    writeFileSync(b, makeSyntheticContainer(slot))
    expect(versionClasses(3)).toEqual({ slotWordAt4: 'different', entry12Plaintext: 'same' })
    expect(versionClasses(1)).toEqual({ slotWordAt4: 'unknown', entry12Plaintext: 'same' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 45_000)
