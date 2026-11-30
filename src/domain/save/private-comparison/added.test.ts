import { describe, expect, it } from 'vitest'
import {
  HANDLE,
  PRESET,
  STATE_START,
  TABLE_COUNT,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '../format.fixture'
import { compareAddedFiles } from './browser'

const firstName = 'QA一号-713'
const secondName = 'QA二号-825'
const filename = 'qa-file-marker-937.sl2'
const observation = {
  version: 2,
  operation: 'add-twice',
  names: [firstName, secondName],
  heroId: 1,
  inventoryTotal: 7,
  filledSlots: 6,
  colors: ['red', 'red', 'blue', 'red', 'red', 'blue'],
}

// The seventh owned relic is unequipped, so the inventory and filled-slot counts differ.
const extraStates = 3
const extraBytes = extraStates * (80 - 8)
const presetStart = PRESET + extraBytes
const recordSize = 80
function makeEquippedSlot(handleBase = HANDLE) {
  const base = makeSyntheticSlot()
  const firstState = STATE_START + 84 * 8
  const afterFourth = firstState + 4 * 80
  const slot = Buffer.concat([
    base.subarray(0, afterFourth),
    Buffer.alloc(extraStates * 80, 0xff),
    base.subarray(afterFourth + extraStates * 8),
  ])
  const inventory = TABLE_COUNT + extraBytes
  const active = presetStart - 10 * 120 - 4
  const items = [100, 100, 109, 30000, 30000, 30009, 118]
  slot.writeUInt32LE(items.length, inventory)
  for (let hero = 0; hero < 10; hero++) slot.writeUInt32LE(handleBase, active + hero * 120 + 12)
  for (const [i, itemId] of items.entries()) {
    const state = firstState + i * 80
    const entry = inventory + 4 + (50 + i) * 14
    slot.writeUInt32LE(handleBase + i, state)
    slot.writeUInt32LE(0x80000000 + itemId, state + 4)
    slot.writeUInt32LE(handleBase + i, entry)
    slot.writeUInt32LE(1, entry + 4)
    slot.writeUInt32LE(70000 + i, entry + 8)
    if (i < 6) {
      slot.writeUInt32LE(handleBase + i, active + 12 + 4 * i)
      slot.writeUInt32LE(handleBase + i, presetStart + 48 + 4 * i)
    }
  }
  return slot
}
const originalSlot = makeEquippedSlot()

function backup(
  names: string[],
  edit?: (record: Buffer, name: string) => void,
  base = originalSlot,
) {
  const slot = Buffer.from(base)
  const existing = slot.subarray(presetStart, presetStart + recordSize)
  for (const [i, name] of names.entries()) {
    const start = presetStart + (i + 1) * recordSize
    const record = slot.subarray(start, start + recordSize)
    existing.copy(record)
    record.fill(0, 4, 40)
    record.write(name, 4, 36, 'utf16le')
    edit?.(record, name)
  }
  return new File([new Uint8Array(makeSyntheticContainer(slot))], filename)
}

const baseline = backup([])
const firstAddition = backup([firstName])
const secondAddition = backup([firstName, secondName])

function compare(manifest: unknown, files: File[] = [baseline, firstAddition, secondAddition]) {
  return compareAddedFiles(new File([JSON.stringify(manifest)], filename), files)
}

describe('read-only comparison of two successive native additions', () => {
  it('matches two distinct additions, six observed slots and the observed inventory', async () => {
    const report = await compare(observation)
    // Exact keys and category values also check the successful report for disclosure.
    const preserved = {
      result: 'match',
      occupiedSlots: true,
      inventory: true,
      presets: true,
      active: true,
      rawReferences: 'same',
      projection: 'unique',
      referenceEvidence: 'raw-same',
    }
    expect(report).toEqual({
      result: 'match',
      ab: preserved,
      bc: preserved,
      additions: { bMatchesActive: 'match', cMatchesActive: 'match', sameBuildProperties: true },
      final: { hero: true, inventoryTotal: true, filledSlots: true, colors: true, kinds: true },
    })
  })

  it('rejects renaming the first addition in place in C', async () => {
    const renamed = backup([secondName])
    expect((await compare(observation, [baseline, firstAddition, renamed])).result).toBe('mismatch')
  })

  it('rejects renaming an existing preset in B even when C adds exactly one', async () => {
    const prior = backup(['QA原有-648'])
    expect((await compare(observation, [prior, firstAddition, secondAddition])).result).toBe(
      'mismatch',
    )
  })

  it.each(['B', 'C', 'B+C'] as const)(
    'withholds a match if the new row in %s differs from the current loadout by two same-color handles',
    async (stage) => {
      const swap = (record: Buffer, name: string) => {
        if (stage === 'B' && name !== firstName) return
        if (stage === 'C' && name !== secondName) return
        record.writeUInt32LE(HANDLE + 1, 48)
        record.writeUInt32LE(HANDLE, 52)
      }
      // Keep B's first record as-is in C, including any swap made when B was created.
      const report = await compare(observation, [
        baseline,
        backup([firstName], swap),
        backup([firstName, secondName], swap),
      ])
      expect(report).toMatchObject({
        result: 'mismatch',
        ab: { result: 'match' },
        bc: { result: 'match' },
        additions: {
          bMatchesActive: stage === 'C' ? 'match' : 'mismatch',
          cMatchesActive: stage === 'B' ? 'match' : 'mismatch',
          sameBuildProperties: stage === 'B+C',
        },
        final: { hero: true, inventoryTotal: true, filledSlots: true, colors: true, kinds: true },
      })
      expect(JSON.stringify(report)).not.toMatch(/QA一号|QA二号|qa-file-marker|USERDATA_|c0800011/i)
    },
  )

  it('rejects five filled slots even when the missing color is unobserved', async () => {
    const emptyLast = (record: Buffer) => record.writeUInt32LE(0, 68)
    const first = backup([firstName], emptyLast)
    const last = backup([firstName, secondName], emptyLast)
    const manifest = { ...observation, colors: ['red', 'red', 'blue', 'red', 'red', null] }
    expect((await compare(manifest, [baseline, first, last])).result).toBe('mismatch')
  })

  it('withholds a match when two records in C have the second observed name', async () => {
    const report = await compare(observation, [
      backup([secondName]),
      backup([secondName, firstName]),
      backup([secondName, firstName, secondName]),
    ])
    expect(report).toEqual({ result: 'mismatch', check: 'unique-additions' })
  })

  it('treats null as an unobserved color while still requiring six filled assignments', async () => {
    const colors = ['red', null, 'blue', 'red', 'red', null]
    expect((await compare({ ...observation, colors })).result).toBe('match')
  })

  it('distinguishes an unambiguous property match from unchanged raw references', async () => {
    const renumbered = makeEquippedSlot(HANDLE + 64)
    const report = await compare(observation, [
      baseline,
      backup([firstName], undefined, renumbered),
      backup([firstName, secondName], undefined, renumbered),
    ])
    expect(report).toMatchObject({
      result: 'match',
      ab: { rawReferences: 'different', referenceEvidence: 'properties-only' },
      bc: { rawReferences: 'same', referenceEvidence: 'raw-same' },
    })
  })

  it('distinguishes a moved inventory table entry from an unchanged raw reference', async () => {
    const moved = Buffer.from(originalSlot)
    const first = TABLE_COUNT + extraBytes + 4 + 50 * 14
    const saved = Buffer.from(moved.subarray(first, first + 14))
    moved.copy(moved, first, first + 14, first + 28)
    saved.copy(moved, first + 14)
    const report = await compare(observation, [
      baseline,
      firstAddition,
      backup([firstName, secondName], undefined, moved),
    ])
    expect(report).toMatchObject({
      result: 'match',
      bc: { rawReferences: 'different', referenceEvidence: 'properties-only' },
    })
  })

  it('reports unknown when two owned instances have indistinguishable visible properties', async () => {
    const twinItems = Buffer.from(originalSlot)
    const firstEntry = TABLE_COUNT + extraBytes + 4 + 50 * 14
    // The two ordinary red items already share an ID and rolls. Copy acquisition ID and favorite.
    twinItems.copy(twinItems, firstEntry + 14 + 8, firstEntry + 8, firstEntry + 13)
    const report = await compare(observation, [
      backup([], undefined, twinItems),
      backup([firstName], undefined, twinItems),
      backup([firstName, secondName], undefined, twinItems),
    ])
    expect(report).toMatchObject({
      result: 'unknown',
      ab: { projection: 'ambiguous', referenceEvidence: 'unknown' },
      bc: { projection: 'ambiguous', referenceEvidence: 'unknown' },
    })
  })

  it('reports only a fixed category and stage when C has a dangling preset handle', async () => {
    const c = backup([firstName, secondName], (record, name) => {
      if (name === secondName) record.writeUInt32LE(HANDLE + 99, 48)
    })
    expect(await compare(observation, [baseline, firstAddition, c])).toEqual({
      result: 'unknown',
      check: 'unreadable-slot',
      stage: 'C',
    })
  })

  it('redacts a malformed backup and rejects an incomplete series', async () => {
    const corrupt = new File([filename], filename)
    expect(await compare(observation, [baseline, corrupt, secondAddition])).toEqual({
      result: 'parse-failed',
      stage: 'B',
    })
    expect(await compare(observation, [baseline, firstAddition])).toEqual({
      result: 'invalid-input',
    })
  })

  it.each([
    ['total', { inventoryTotal: 6 }],
    ['hero', { heroId: 2 }],
    ['ordered colors', { colors: ['red', 'blue', 'red', 'red', 'red', 'blue'] }],
  ] as const)('rejects incorrect C observation for %s', async (_label, change) => {
    expect((await compare({ ...observation, ...change })).result).toBe('mismatch')
  })

  it.each([
    ['version', { version: 1 }],
    ['operation', { operation: 'rename' }],
    ['duplicate names', { names: [firstName, firstName] }],
    ['name count', { names: [firstName] }],
    ['filled slots', { filledSlots: 5 }],
    ['color count', { colors: Array(5).fill(null) }],
    ['unsupported color', { colors: ['purple', null, null, null, null, null] }],
    ['unknown field', { note: filename }],
  ] as const)('rejects an invalid manifest (%s) before comparison', async (_label, change) => {
    expect(await compare({ ...observation, ...change })).toEqual({ result: 'invalid-expectations' })
  })
})
