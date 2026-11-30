import { md5 } from '@noble/hashes/legacy.js'
import { requireSave, SaveError } from './errors'

export const MAX_SAVE_BYTES = 64 * 1024 * 1024
export const ENTRY_COUNT = 14
const ENTRY_TABLE_END = 64 + 32 * ENTRY_COUNT

// Public format constant, shared by the two MIT readers. See docs/SAVE_FORMAT.md.
const FORMAT_KEY = new Uint8Array([
  24, 246, 50, 102, 5, 189, 23, 138, 85, 36, 82, 58, 192, 160, 198, 9,
])

export async function openContainer(raw: Uint8Array<ArrayBuffer>) {
  requireSave(raw.length >= ENTRY_TABLE_END, 'container', '容器头或条目表不完整。')
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  requireSave(v.getUint32(0) === 0x424e4434, 'container', '缺少 PC Steam 存档的 BND4 签名。')
  requireSave(v.getUint32(12, true) === ENTRY_COUNT, 'unsupported', '此 BND4 条目数量尚未支持。')

  const ranges: { start: number; end: number }[] = []
  for (let i = 0; i < ENTRY_COUNT; i++) {
    const p = 64 + 32 * i
    requireSave(
      v.getUint32(p, true) === 0x40 && v.getUint32(p + 4, true) === 0xffffffff,
      'container',
      '条目签名无效。',
    )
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
    ranges.push({ start: offset, end: offset + size })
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
