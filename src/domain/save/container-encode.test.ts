import { createDecipheriv, createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { parseSave } from '.'
import { encodeContainerEntry, openContainer } from './container'
import { makeSyntheticContainer, makeSyntheticSlot, PRESET } from './format.fixture'
import { planRenameFields } from './transaction/profile/rename'
import { exportPresetTransaction } from './transaction'

it('round-trips a single encrypted entry with exact name-field changes in synthetic data', async () => {
  const slot = makeSyntheticSlot()
  slot[PRESET] = 1
  slot.fill(0xa7, PRESET + 40, PRESET + 44)
  const original = makeSyntheticContainer(slot)
  const entryHeader = 64 + 2 * 32
  const start = original.readUInt32LE(entryHeader + 16)
  const size = original.readUInt32LE(entryHeader + 8)
  original[start] ^= 0x51 // The four leading plaintext bytes are opaque.
  const candidate = Buffer.from(original)
  const content = await (await openContainer(original))(2)
  const expected = Buffer.from(content)
  const newName = 'A2345678901234567Z'
  const doc = await parseSave(original)
  const target = doc.slots[0]
  const row = target.presets![0]
  const request = {
    action: 'rename' as const,
    slotId: target.slotId,
    sourceSaveFingerprint: doc.sourceHash,
    recordIndex: row.recordIndex,
    expected: row,
    name: newName,
  }
  const renamed = planRenameFields(content, target, [request])
  expect(renamed.fields).toEqual([{ start: PRESET + 4, end: PRESET + 40 }])
  const encoded = await encodeContainerEntry(renamed.content)
  expect(encoded.length).toBe(size)
  candidate.set(encoded, start)
  expect(candidate.subarray(0, start).equals(original.subarray(0, start))).toBe(true)
  expect(candidate.subarray(start + size).equals(original.subarray(start + size))).toBe(true)

  // Independent framing, digest, padding and field checks using Node/OpenSSL.
  const decipher = createDecipheriv(
    'aes-128-cbc',
    Buffer.from('18f6326605bd178a5524523ac0a0c609', 'hex'),
    candidate.subarray(start, start + 16),
  )
  decipher.setAutoPadding(false)
  const plain = Buffer.concat([
    decipher.update(candidate.subarray(start + 16, start + size)),
    decipher.final(),
  ])
  const data = plain.subarray(0, -28)
  expect(plain.subarray(-12).equals(Buffer.alloc(12, 12))).toBe(true)
  expect(plain.subarray(-28, -12).equals(createHash('md5').update(data.subarray(4)).digest())).toBe(
    true,
  )
  expect(data.subarray(0, PRESET + 4).equals(expected.subarray(0, PRESET + 4))).toBe(true)
  expect(data.subarray(PRESET + 40).equals(expected.subarray(PRESET + 40))).toBe(true)
  expect(data.toString('utf16le', PRESET + 4, PRESET + 40)).toBe(newName)
  const reread = await parseSave(candidate)
  expect(reread.slots[0].presets?.[0].name).toBe(newName)
  expect(reread.sourceHash).toBe(createHash('sha256').update(candidate).digest('hex'))
  expect(reread.sourceHash).not.toBe(doc.sourceHash)
  expect((await parseSave(original)).slots[0].presets?.[0].name).toBe('Test')
  expect(expected.equals(content)).toBe(true)
  const bad = Buffer.from(original)
  bad[original.readUInt32LE(64 + 13 * 32 + 16) + 7] ^= 1
  await expect(
    exportPresetTransaction(bad, { sourceHash: doc.sourceHash, patches: [request] }),
  ).rejects.toMatchObject({ code: 'integrity' })
})

it('declines ambiguous records and preserves the source through an ordered rename batch', async () => {
  const data = makeSyntheticSlot()
  data[PRESET] = 1
  const doc = await parseSave(makeSyntheticContainer(data))
  const slot = doc.slots[0]
  const row = slot.presets![0]
  const request = {
    action: 'rename' as const,
    slotId: slot.slotId,
    sourceSaveFingerprint: doc.sourceHash,
    recordIndex: row.recordIndex,
    expected: row,
    name: 'A'.repeat(18),
  }
  const restore = { ...request, expected: { ...row, name: request.name }, name: row.name }
  const batch = planRenameFields(data, slot, [request, restore])
  expect(Buffer.from(batch.content).equals(data)).toBe(true)
  expect(batch.fields).toEqual([])
  expect(() => planRenameFields(data, slot, [request, request])).toThrow('当前记录')
  expect(() => planRenameFields(Buffer.concat([data, data]), slot, [request])).toThrow('不唯一')
  for (const offset of [0, 1, 44, 48, 38]) {
    const bad = Buffer.from(data)
    bad[PRESET + offset] ^= 1
    expect(() => planRenameFields(bad, slot, [request])).toThrow()
  }
  expect(() => planRenameFields(data.subarray(0, PRESET + 7999), slot, [request])).toThrow('截断')
})

it('rejects normalized lengths that cannot have the observed entry framing', async () => {
  for (const length of [0, 4, 19, 21, 32]) {
    await expect(encodeContainerEntry(new Uint8Array(length))).rejects.toMatchObject({
      code: 'size',
    })
  }
})
