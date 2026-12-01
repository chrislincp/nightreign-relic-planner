import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { parseSave } from '../src/domain/save'
import {
  PRESET,
  PRESET_MARKER,
  HANDLE,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '../src/domain/save/format.fixture'
import { makePresetAddSlot } from '../src/domain/save/preset-add.fixture'
import { exportPresetTransaction } from '../src/domain/save/transaction'
import { auditBytes, auditReread } from '../src/domain/save/transaction/audit'
import { planPatches } from '../src/domain/save/transaction/plan'

const nameStart = PRESET + 4
const nameEnd = PRESET + 40
const name = 'Fixture Rename'
const permitted = new Map([[2, [{ start: nameStart, end: nameEnd }]]])

function originalFixture() {
  const raw = makeSyntheticContainer()
  return new Uint8Array(raw)
}

function renamedFixture(extraPlaintextEdit?: (slot: Buffer) => void) {
  const slot = makeSyntheticSlot()
  slot.fill(0, nameStart, nameEnd)
  slot.write(name, nameStart, 'utf16le')
  extraPlaintextEdit?.(slot)
  return new Uint8Array(makeSyntheticContainer(slot))
}

describe('independent synthetic preset audit', () => {
  beforeAll(async () => {
    const binary = await readFile(new URL('../src/domain/integrity/compare.wasm', import.meta.url))
    vi.stubGlobal('fetch', async (url: string) => {
      expect(url).toContain('compare.wasm')
      return new Response(new Uint8Array(binary), {
        headers: { 'content-type': 'application/wasm' },
      })
    })
  })

  afterAll(() => vi.unstubAllGlobals())

  it('allows a planned rename only after the resulting slot and preset are reread', async () => {
    const original = originalFixture()
    const hashBefore = createHash('sha256').update(original).digest('hex')
    const changed = renamedFixture()
    const before = await parseSave(original)
    const after = await parseSave(changed)
    const [slot] = before.slots
    const [expected] = slot.presets!
    const plan = planPatches(before, {
      sourceHash: before.sourceHash,
      patches: [
        {
          action: 'rename',
          sourceSaveFingerprint: before.sourceHash,
          slotId: slot.slotId,
          recordIndex: expected.recordIndex,
          expected,
          name,
        },
      ],
    })
    await expect(auditBytes(original, changed, permitted)).resolves.toBeUndefined()
    expect(() => auditReread(before, after, plan)).not.toThrow()
    expect(() => auditReread(before, before, plan)).toThrow()
    expect(createHash('sha256').update(original).digest('hex')).toBe(hashBefore)
  })

  it('rejects outside-range slot data, untouched non-target entries and ambiguous write ranges', async () => {
    const original = originalFixture()
    const changed = renamedFixture()
    const plaintextExtra = renamedFixture((slot) => {
      slot[nameEnd + 2] ^= 1
    })
    await expect(auditBytes(original, plaintextExtra, permitted)).rejects.toMatchObject({
      code: 'verification',
    })

    const badOtherEntry = new Uint8Array(changed)
    const otherEntryOffset = new DataView(original.buffer).getUint32(64 + 16, true)
    badOtherEntry[otherEntryOffset] ^= 1
    await expect(auditBytes(original, badOtherEntry, permitted)).rejects.toMatchObject({
      code: 'verification',
    })

    const overlapping = new Map([
      [
        2,
        [
          { start: nameStart, end: nameEnd },
          { start: nameEnd - 1, end: nameEnd + 1 },
        ],
      ],
    ])
    await expect(auditBytes(original, changed, new Map())).rejects.toMatchObject({
      code: 'verification',
    })
    await expect(auditBytes(original, changed, overlapping)).rejects.toMatchObject({
      code: 'verification',
    })
  })

  it('returns unchanged bytes for a valid no-op and refuses mutations without a verified profile', async () => {
    const original = originalFixture()
    const snapshot = new Uint8Array(original)
    const {
      sourceHash,
      slots: [slot],
    } = await parseSave(original)
    const [expected] = slot.presets!
    const noop = await exportPresetTransaction(original, { sourceHash, patches: [] })
    expect(noop).toEqual({
      kind: 'unchanged',
      sourceHash,
      verifiedHash: createHash('sha256').update(snapshot).digest('hex'),
      changes: 0,
      bytes: snapshot,
    })
    expect(noop.bytes.buffer).not.toBe(original.buffer)
    await expect(
      exportPresetTransaction(original, {
        sourceHash,
        patches: [
          {
            action: 'rename',
            sourceSaveFingerprint: sourceHash,
            slotId: slot.slotId,
            recordIndex: expected.recordIndex,
            expected,
            name,
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'profile' })
    expect(original).toEqual(snapshot)
  })
})

describe('independent E/F/G preset delta', () => {
  const heroes = PRESET_MARKER + 0x21a + 20
  const extras = heroes + 1200
  const rows = extras + 1960 + 4
  const middle = rows + 80
  const last = middle + 80
  const moduleUrl = new URL('../scripts/compare-backups.mjs', import.meta.url)

  function sequence() {
    const e = makePresetAddSlot(3)
    const f = Buffer.from(e)
    f.fill(0, middle + 4, middle + 40)
    f.write('X', middle + 4, 'utf16le')
    f.writeBigUInt64LE(f.readBigUInt64LE(middle + 72) + 10_000n, middle + 72)
    const g = Buffer.from(f)
    g.copy(g, middle, last, last + 80)
    g.copy(g, last, last + 80, last + 160) // Standard empty from the next row.
    g[rows + 3]--
    g[heroes + 121] = 0xff
    return [e, f, g]
  }

  async function compare(slots: Buffer<ArrayBuffer>[], slotIndex = 2) {
    const { comparePresetSequence } = await import(moduleUrl.href)
    return comparePresetSequence(
      slots.map((s) => makeSyntheticContainer(s)),
      slotIndex,
    )
  }

  it('compares independently located tables and identifies a deleted row with a retained name and rank', async () => {
    const [before, renamed] = sequence()
    const deleted = Buffer.from(renamed)
    renamed.copy(deleted, middle, last + 80, last + 160)
    renamed.copy(deleted, middle + 3, middle + 3, middle + 40)
    deleted[rows + 3]--
    deleted[heroes + 121] = 0xff
    const anchor = heroes - 20
    const shifted = Buffer.concat([
      before.subarray(0, anchor),
      Buffer.alloc(16),
      before.subarray(anchor),
    ])
    const report = await compare([shifted, renamed, deleted])
    expect(report.EF).toMatchObject({ rows: 'one-rename', otherBytes: 'different' })
    expect(report.FG).toMatchObject({ rows: 'one-delete', vacatedRow: 'retained-rank-and-name' })
    expect(report.deletedRenamedRow).toBe('same')
  })

  it('reports only fixed classes from the read-only CLI, and fails closed on damaged ciphertext', async () => {
    const files = sequence().map((s) => makeSyntheticContainer(s))
    const dir = await mkdtemp(join(tmpdir(), 'synthetic-preset-delta-'))
    const paths = ['private-E', 'private-F', 'private-G'].map((s) => join(dir, s))
    const run = () =>
      spawnSync(
        process.execPath,
        ['scripts/compare-backups.mjs', '--preset-delta', '3', ...paths],
        {
          encoding: 'utf8',
          timeout: 40_000,
        },
      )
    try {
      await Promise.all(paths.map((path, i) => writeFile(path, files[i])))
      const result = run()
      expect(result.status).toBe(0)
      expect(result.stderr).toBe('')
      expect(JSON.parse(result.stdout)).toEqual({
        scope: 'structural-observations',
        EF: {
          result: 'consistent',
          rows: 'one-rename',
          position: 'middle',
          selectedBefore: 'selected',
          nameLength: 'shorter',
          nameTail: 'zero-tail',
          targetTime: 'different',
          targetRank: 'same',
          vacatedRow: 'unknown',
          vacatedTime: 'unknown',
          survivorPositions: 'same',
          survivorTimes: 'same',
          survivorRanks: 'same',
          selectors: 'same',
          currentVessels: 'same',
          currentSixSlots: 'same',
          rawPresetReferences: 'same',
          otherBytes: 'same',
        },
        FG: {
          result: 'consistent',
          rows: 'one-delete',
          position: 'middle',
          selectedBefore: 'selected',
          nameLength: 'unknown',
          nameTail: 'unknown',
          targetTime: 'removed',
          targetRank: 'nonzero',
          vacatedRow: 'standard-empty',
          vacatedTime: 'zero',
          survivorPositions: 'compacted',
          survivorTimes: 'same',
          survivorRanks: 'closed-gap',
          selectors: 'cleared',
          currentVessels: 'same',
          currentSixSlots: 'same',
          rawPresetReferences: 'same',
          otherBytes: 'same',
        },
        deletedRenamedRow: 'same',
      })
      for (const [i, path] of paths.entries())
        expect((await readFile(path)).equals(files[i])).toBe(true)
      // Corrupt a non-target entry in the third file. No partial E/F evidence or private path on failure.
      files[2][files[2].readUInt32LE(64 + 13 * 32 + 16) + 4] ^= 1
      await writeFile(paths[2], files[2])
      const damaged = run()
      expect(damaged.status).toBe(1)
      expect(damaged.stdout).toBe('')
      expect(damaged.stderr.trim()).toBe('存档条目校验失败。')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }, 90_000)

  it('distinguishes multiple observable changes from unreadable slots and ambiguous survivor identity', async () => {
    const [e, f, g] = sequence()
    f.write('Y', rows + 4, 'utf16le')
    expect((await compare([e, f, g])).EF.result).toBe('multiple-changes')
    expect((await compare([e, f, g], 1)).EF.result).toBe('unknown')
    const ambiguous = Buffer.from(f)
    f.copy(ambiguous, last, rows, rows + 80)
    const deleted = Buffer.from(ambiguous)
    deleted.copy(deleted, last, last + 80, last + 160)
    expect((await compare([e, ambiguous, deleted])).FG).toMatchObject({
      result: 'unknown',
      rows: 'unknown',
    })
    const marker = e.subarray(heroes - 20, heroes)
    marker.copy(g, rows + 8000)
    expect((await compare([e, f, g])).FG.result).toBe('unknown')
  })

  it('compares the active sixth slot in both vessel sources and treats unresolved equipment as unknown', async () => {
    for (const local of [true, false]) {
      const slots = sequence()
      if (local) for (const s of slots) s.writeUInt32LE(19000, heroes + 4)
      const p = local ? heroes + 8 : extras
      slots[2].writeUInt32LE(slots[2].readUInt32LE(extras + 4), p + 24)
      expect((await compare(slots)).FG).toMatchObject({
        result: 'multiple-changes',
        rows: 'one-delete',
        currentVessels: 'same',
        currentSixSlots: 'different',
      })
    }
    const slots = sequence()
    slots[2].writeUInt32LE(0x12345678, heroes + 4)
    const fg = (await compare(slots)).FG
    expect(fg.currentSixSlots).toBe('unknown')
    // The independently readable active vessel ID itself changed.
    expect(fg.result).toBe('multiple-changes')
  })

  it('reports raw-reference churn as unknown across both steps, including a retry with only current references changed', async () => {
    const [e, f, g] = sequence()
    // Renumber the three owned handles consistently throughout each synthetic
    // snapshot, including inventory, equipped vessels and surviving presets.
    for (const [i, slot] of [f, g].entries()) {
      for (let n = 0; n < 3; n++) {
        const key = Buffer.alloc(4)
        key.writeUInt32LE(HANDLE + n)
        for (let p = slot.indexOf(key); p !== -1; p = slot.indexOf(key, p + 4))
          slot.writeUInt32LE(HANDLE + n + (i + 1) * 256, p)
      }
    }
    const churn = await compare([e, f, g])
    for (const step of [churn.EF, churn.FG])
      expect(step).toMatchObject({
        result: 'unknown',
        rows: 'unknown',
        rawPresetReferences: 'different',
        currentVessels: 'same',
        currentSixSlots: 'raw-references-different',
      })
    expect(churn.deletedRenamedRow).toBe('unknown')
    const currentOnly = sequence()
    currentOnly[2].writeUInt32LE(HANDLE + 1, extras + 4)
    expect((await compare(currentOnly)).FG).toMatchObject({
      result: 'unknown',
      rows: 'one-delete',
      rawPresetReferences: 'same',
      currentSixSlots: 'raw-references-different',
    })
  })

  it('reports residue, vacated row shape, rank and non-target differences without treating them as extra names', async () => {
    const [e, f] = sequence()
    f[middle + 30] = 0x45
    const g = Buffer.from(f)
    g.fill(0, last, last + 80)
    g[rows + 3]--
    g[middle + 3]--
    expect(await compare([e, f, g])).toMatchObject({
      EF: { result: 'consistent', nameTail: 'residue' },
      FG: {
        rows: 'one-delete',
        position: 'last',
        selectedBefore: 'unselected',
        survivorPositions: 'same',
        survivorRanks: 'all-minus-one',
        vacatedRow: 'all-zero',
      },
      deletedRenamedRow: 'different',
    })
    g[rows + 8000] ^= 1
    expect((await compare([e, f, g])).FG).toMatchObject({
      rows: 'one-delete',
      result: 'unknown',
      otherBytes: 'different',
    })
    expect((await compare([e, e, e])).EF.result).toBe('unchanged')
    const paddingOnly = Buffer.from(e)
    paddingOnly[rows + 38] = 1
    expect((await compare([e, paddingOnly, g])).EF).toMatchObject({
      rows: 'none',
      otherBytes: 'different',
      result: 'unknown',
    })
  })
})
