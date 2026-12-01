import { md5 } from '@noble/hashes/legacy.js'
import { requireSave, SaveError } from './errors'

export const MAX_SAVE_BYTES = 64 * 1024 * 1024
export const ENTRY_COUNT = 14
const ENTRY_TABLE_END = 64 + 32 * ENTRY_COUNT

// Public format constant, shared by the two MIT readers. See docs/SAVE_FORMAT.md.
const FORMAT_KEY = new Uint8Array([
  24, 246, 50, 102, 5, 189, 23, 138, 85, 36, 82, 58, 192, 160, 198, 9,
])

/** Frame the normalized plaintext returned by openContainer as one encrypted entry.
 * Target selection and field authorization belong to the transaction profile. */
export async function encodeContainerEntry(content: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  // 16-byte IV, 16-byte digest, 12 bytes of WebCrypto padding.
  const entrySize = content.length + 44
  requireSave(
    entrySize >= 64 && entrySize <= MAX_SAVE_BYTES && entrySize % 16 === 0,
    'size',
    '规范化条目的长度与容器布局不符。',
  )
  requireSave(globalThis.crypto?.subtle, 'runtime', '本地加密需要 HTTPS 或 localhost 安全上下文。')
  const payload = new Uint8Array(content.length + 16)
  payload.set(content)
  payload.set(md5(payload.subarray(4, content.length)), content.length)
  const entry = new Uint8Array(entrySize)
  const iv = crypto.getRandomValues(entry.subarray(0, 16))
  const key = await crypto.subtle.importKey('raw', FORMAT_KEY, 'AES-CBC', false, ['encrypt'])
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, payload)
  entry.set(new Uint8Array(encrypted), 16)
  return entry
}

export async function openContainer(raw: Uint8Array<ArrayBuffer>) {
  requireSave(raw.length >= ENTRY_TABLE_END, 'container', '容器头或条目表不完整。')
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  requireSave(v.getUint32(0) === 0x424e4434, 'container', '缺少 PC Steam 存档的 BND4 签名。')
  requireSave(v.getUint32(12, true) === ENTRY_COUNT, 'unsupported', '此 BND4 条目数量尚未支持。')

  requireSave(raw[9] === 0, 'unsupported', '暂不支持大端字节序的容器。')
  requireSave(
    v.getBigUint64(16, true) === 64n && v.getBigUint64(32, true) === 32n,
    'unsupported',
    '容器目录布局或记录长度未识别。',
  )
  requireSave(raw[48] === 0 || raw[48] === 1, 'unsupported', '未识别的目录名称编码。')
  // Names1 is the BND4 schema with the observed 32-byte descriptor:
  // uint32 data offset, uint32 name offset, and the save-specific 8-byte tail.
  requireSave(
    (raw[10] === 0 && raw[49] === 4) || (raw[10] === 1 && raw[49] === 32),
    'unsupported',
    '未识别的 BND4 目录字段布局。',
  )
  const names: number[] = []
  const ranges: { start: number; end: number }[] = []
  for (let i = 0; i < ENTRY_COUNT; i++) {
    const p = 64 + 32 * i
    requireSave(
      v.getUint32(p, true) === 0x40 && v.getUint32(p + 4, true) === 0xffffffff,
      'container',
      '条目签名无效。',
    )
    // Binder sizes are signed 64-bit on disk. The resource limit admits only
    // a zero high word; ignoring it can reinterpret a corrupt large length.
    requireSave(v.getUint32(p + 12, true) === 0, 'container', '条目长度超过存档边界。')
    const size = v.getUint32(p + 8, true)
    const offset = v.getUint32(p + 16, true)
    const name = v.getUint32(p + 20, true)
    requireSave(name >= ENTRY_TABLE_END && name < raw.length, 'container', '条目名称偏移越界。')
    requireSave(
      offset >= ENTRY_TABLE_END && offset + size <= raw.length && size >= 64 && size % 16 === 0,
      'container',
      '条目范围或加密块长度无效。',
    )
    requireSave(
      ranges.every((r) => offset >= r.end || offset + size <= r.start),
      'container',
      '条目数据重叠。',
    )
    names.push(name)
    ranges.push({ start: offset, end: offset + size })
  }
  const directoryEnd = Math.min(...ranges.map((range) => range.start))
  const unicode = raw[48] === 1
  const width = unicode ? 2 : 1
  // Sources regenerate USERDATA names from indices. Validate directory
  // boundaries and termination without assuming those synthetic spellings.
  for (const name of names) {
    let cursor = name
    const limit = Math.min(name + 4096, directoryEnd)
    while (cursor + width <= limit && (unicode ? v.getUint16(cursor, true) : raw[cursor]) !== 0)
      cursor += width
    requireSave(
      cursor > name && cursor + width <= limit,
      'container',
      '目录名称为空、越界或缺少结束符。',
    )
  }
  requireSave(globalThis.crypto?.subtle, 'runtime', '本地解密需要 HTTPS 或 localhost 安全上下文。')
  const key = await crypto.subtle.importKey('raw', FORMAT_KEY, 'AES-CBC', false, ['decrypt'])
  return async (index: number) => {
    const range = ranges[index]!
    const iv = raw.subarray(range.start, range.start + 16)
    const payload = raw.subarray(range.start + 16, range.end)
    let plain: Uint8Array<ArrayBuffer>
    try {
      plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, payload))
    } catch {
      throw new SaveError('integrity', '条目解密失败，请检查备份是否完整。')
    }
    // WebCrypto has already checked and stripped PKCS#7 padding.
    requireSave(
      payload.length - plain.length === 12 && plain.length >= 20,
      'unsupported',
      '条目尾部布局不受支持。',
    )
    const digestStart = plain.length - 16
    const computed = md5(plain.subarray(4, digestStart))
    requireSave(
      computed.every((b, i) => plain[digestStart + i] === b),
      'integrity',
      '条目校验和不一致。',
    )
    return plain.subarray(0, digestStart)
  }
}
