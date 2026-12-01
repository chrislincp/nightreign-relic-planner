import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { parseSave } from '../src/domain/save'
import {
  PRESET,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '../src/domain/save/format.fixture'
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
