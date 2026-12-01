import { createCipheriv, createHash } from 'node:crypto'

// Build entirely artificial buffers with the independent Node/OpenSSL primitives.
// No game files are opened; none of these buffers are suitable for use in-game.
const SLOT = 2
export const HANDLE = 0xc0800011
export const STATE_START = 20
export const TABLE_COUNT = STATE_START + 5120 * 8 + 4 * 72 + 0x94 + 0x5b8
export const PRESET_MARKER = TABLE_COUNT + 4 + 3065 * 14
const HERO = PRESET_MARKER + 20
export const PRESET = HERO + 10 * 120 + 4

export function makeSyntheticSlot() {
  const slot = Buffer.alloc(PRESET + 8000 + 32)
  let pos = STATE_START
  for (let i = 0; i < 5120; i++) {
    if (i >= 84 && i < 88) {
      slot.fill(0xff, pos, pos + 80)
      slot.writeUInt32LE(HANDLE + i - 84, pos)
      slot.writeUInt32LE(0x80000000 + (i === 86 ? 30000 : 100), pos + 4)
      slot.writeUInt32LE(90123, pos + 20)
      slot.writeUInt32LE(90124, pos + 60)
      pos += 80
    } else {
      slot.writeUInt32LE(0xffffffff, pos + 4)
      pos += 8
    }
  }
  slot.write('测试', pos + 0x94, 'utf16le')
  slot.writeUInt32LE(3, TABLE_COUNT)
  for (let i = 0; i < 3; i++) {
    const p = TABLE_COUNT + 4 + (50 + i) * 14
    slot.writeUInt32LE(HANDLE + i, p)
    slot.writeUInt32LE(1, p + 4)
    slot.writeUInt32LE(70000 + i, p + 8)
    slot[p + 12] = i % 2
  }
  Buffer.from('c2000300002c000003000a000400460064000000', 'hex').copy(slot, PRESET_MARKER)
  for (let i = 0; i < 10; i++) {
    const p = HERO + 120 * i
    slot[p] = i + 1
    slot.writeUInt32LE(11 + i, p + 4)
    slot.writeUInt32LE(11 + i, p + 8)
    slot.writeUInt32LE(HANDLE, p + 12)
  }
  slot[PRESET + 1] = 1
  slot.write('Test', PRESET + 4, 'utf16le')
  slot.writeUInt32LE(11, PRESET + 44)
  slot.writeUInt32LE(HANDLE + 1, PRESET + 48)
  slot.writeUInt32LE(HANDLE + 2, PRESET + 60)
  return slot
}

function encryptContent(content: Buffer) {
  const hashInput = Buffer.alloc(Math.ceil(content.length / 16) * 16)
  content.copy(hashInput, 0, 4)
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32LE(hashInput.length)
  const hash = createHash('md5').update(hashInput).digest()
  const iv = Buffer.alloc(16)
  const key = Buffer.from('18f6326605bd178a5524523ac0a0c609', 'hex')
  const cipher = createCipheriv('aes-128-cbc', key, iv)
  return Buffer.concat([
    iv,
    cipher.update(Buffer.concat([prefix, hashInput, hash])),
    cipher.final(),
  ])
}

export function makeSyntheticContainer(slot = makeSyntheticSlot(), secondSlot?: Buffer) {
  const contents = new Map<number, Buffer>([[SLOT, slot]])
  if (secondSlot) contents.set(7, secondSlot)
  const profile = Buffer.alloc(200)
  for (const index of contents.keys()) profile[16 + index] = 1
  contents.set(10, profile)
  Buffer.from([39, 0, 0, 70, 65, 67, 69]).copy(profile, 16 + 61)
  const header = Buffer.alloc(64 + 32 * 14 + 32 * 14)
  header.write('BND4')
  header.writeUInt32LE(14, 12)
  header.writeBigUInt64LE(64n, 16)
  header.writeBigUInt64LE(32n, 32)
  header.writeBigUInt64LE(BigInt(header.length), 40)
  header[48] = 1
  header[49] = 4
  let position = header.length
  const sections = [header]
  for (let i = 0; i < 14; i++) {
    const entry = encryptContent(contents.get(i) ?? Buffer.alloc(32))
    const p = 64 + 32 * i
    const nameOffset = 64 + 32 * 14 + 32 * i
    header.write('USERDATA_' + String(i).padStart(2, '0'), nameOffset, 'utf16le')
    header[p] = 0x40
    header.writeUInt32LE(0xffffffff, p + 4)
    header.writeUInt32LE(entry.length, p + 8)
    header.writeUInt32LE(position, p + 16)
    header.writeUInt32LE(nameOffset, p + 20)
    position += entry.length
    sections.push(entry)
  }
  return Buffer.concat(sections)
}
