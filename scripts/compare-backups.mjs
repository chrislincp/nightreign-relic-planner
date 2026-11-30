// Local, read-only research companion. Node's OpenSSL path is independent of
// the production WebCrypto and noble-hashes code. It never serializes save data.
import { open } from 'node:fs/promises'
import { createDecipheriv, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { withLocalBackupFiles } from './local-backup-files.mjs'

const FORMAT_KEY = Buffer.from('18f6326605bd178a5524523ac0a0c609', 'hex')
const LOADOUT_MARKER = Buffer.from('c2000300002c000003000a000400460064000000', 'hex')
const MAX_BYTES = 64 * 1024 * 1024

class ComparisonError extends Error {}
function check(value, message) {
  if (!value) throw new ComparisonError(message)
}

function decode(raw) {
  check(raw.length >= 512 && raw.length <= MAX_BYTES, '备份大小不在读取范围。')
  check(raw.toString('ascii', 0, 4) === 'BND4' && raw.readUInt32LE(12) === 14, '无法识别容器格式。')
  const entries = []
  for (let i = 0; i < 14; i++) {
    const p = 64 + 32 * i
    check(raw.readUInt32LE(p) === 64 && raw.readUInt32LE(p + 4) === 0xffffffff, '条目标签错误。')
    const start = raw.readUInt32LE(p + 16)
    const size = raw.readUInt32LE(p + 8)
    const end = start + size
    check(start >= 512 && size >= 64 && size % 16 === 0 && end <= raw.length, '条目范围无效。')
    check(
      entries.every((entry) => start >= entry.end || end <= entry.start),
      '条目数据重叠。',
    )
    const decipher = createDecipheriv('aes-128-cbc', FORMAT_KEY, raw.subarray(start, start + 16))
    decipher.setAutoPadding(false)
    const plain = Buffer.concat([decipher.update(raw.subarray(start + 16, end)), decipher.final()])
    const md5At = plain.length - 28
    check(
      plain.subarray(-12).every((byte) => byte === 12),
      '未识别的密文填充。',
    )
    const digest = createHash('md5').update(plain.subarray(4, md5At)).digest()
    check(digest.equals(plain.subarray(md5At, md5At + 16)), '存档条目校验失败。')
    entries.push({ start, end, content: plain.subarray(0, md5At) })
  }
  return entries
}

function diff(a, b) {
  check(a.length === b.length, '数据长度发生变化，请独立核查布局。')
  const ranges = []
  let bytes = 0
  let rangeCount = 0
  let start = -1
  for (let i = 0; i <= a.length; i++) {
    if (i < a.length && a[i] !== b[i]) {
      bytes++
      if (start < 0) start = i
    } else if (start >= 0) {
      // Bound output and memory on heavily changed input.
      if (ranges.length < 12) ranges.push([start, i])
      rangeCount++
      start = -1
    }
  }
  return { changedBytes: bytes, rangeCount, firstRanges: ranges }
}

// An independent structural walk from the marker to the 100 candidate records.
// This locates byte-field evidence. It does not grant a writable allow-list.
function presetTable(content) {
  const anchor = content.indexOf(LOADOUT_MARKER)
  if (anchor < 0 || content.indexOf(LOADOUT_MARKER, anchor + 1) >= 0) return null
  let p = anchor + LOADOUT_MARKER.length
  const heroes = new Set()
  for (let i = 0; i < 10; i++, p += 120) {
    if (p + 120 > content.length || content[p] < 1 || content[p] > 10 || heroes.has(content[p]))
      return null
    heroes.add(content[p])
  }
  for (let n = 0; n <= 512 && p + 4 <= content.length; n++, p += 28) {
    if (content.readUInt32LE(p) !== 0) continue
    const base = p + 4
    if (base + 8000 > content.length) return null
    const records = []
    for (let i = 0; i < 100; i++) {
      const record = content.subarray(base + 80 * i, base + 80 * (i + 1))
      if (record[1] !== 0 && !heroes.has(record[1])) return null
      records.push(record)
    }
    return { base, records }
  }
  return null
}

function comparePresets(a, b) {
  const before = presetTable(a)
  const after = presetTable(b)
  if (!before || !after || before.base !== after.base) return null
  const changes = {
    added: 0,
    removed: 0,
    namesChanged: 0,
    identityOrAssignmentsChanged: 0,
    otherRecordBytesChanged: 0,
  }
  for (let i = 0; i < before.records.length; i++) {
    const left = before.records[i]
    const right = after.records[i]
    if (!left[1] && right[1]) changes.added++
    if (left[1] && !right[1]) changes.removed++
    if (!left.subarray(4, 40).equals(right.subarray(4, 40))) changes.namesChanged++
    if (left[1] !== right[1] || !left.subarray(44, 72).equals(right.subarray(44, 72)))
      changes.identityOrAssignmentsChanged++
    if (
      [0, 2, 3, 40, 41, 42, 43].some((p) => left[p] !== right[p]) ||
      !left.subarray(72).equals(right.subarray(72))
    )
      changes.otherRecordBytesChanged++
  }
  const base = before.base
  const outside =
    diff(a.subarray(0, base), b.subarray(0, base)).changedBytes +
    diff(a.subarray(base + 8000), b.subarray(base + 8000)).changedBytes
  return { ...changes, bytesChangedOutsideCandidateTable: outside }
}

export function compareBackups(a, b) {
  const before = decode(a)
  const after = decode(b)
  check(
    a.length === b.length &&
      before.every((entry, i) => entry.start === after[i].start && entry.end === after[i].end),
    '容器布局不同，无法按相同偏移比较。',
  )
  let envelopeChangedBytes = 0
  let previous = 0
  for (const entry of [...before].sort((x, y) => x.start - y.start)) {
    envelopeChangedBytes += diff(
      a.subarray(previous, entry.start),
      b.subarray(previous, entry.start),
    ).changedBytes
    previous = entry.end
  }
  envelopeChangedBytes += diff(a.subarray(previous), b.subarray(previous)).changedBytes
  const changedEntries = before.flatMap(({ content }, index) => {
    const next = after[index].content
    const report = diff(content, next)
    if (!report.changedBytes) return []
    return [{ index, ...report, presetChanges: index < 10 ? comparePresets(content, next) : null }]
  })
  return { checkedEntries: before.length, envelopeChangedBytes, changedEntries }
}

async function readBackup(filename) {
  const file = await open(filename, 'r')
  try {
    const stat = await file.stat()
    check(
      stat.isFile() && stat.size >= 512 && stat.size <= MAX_BYTES,
      '备份必须是大小受限的普通文件。',
    )
    const buffer = Buffer.alloc(stat.size)
    let position = 0
    while (position < buffer.length) {
      const { bytesRead } = await file.read(buffer, position, buffer.length - position, position)
      check(bytesRead > 0, '读取期间文件发生变化。')
      position += bytesRead
    }
    const final = await file.stat()
    check(final.size === stat.size && final.mtimeMs === stat.mtimeMs, '读取期间文件发生变化。')
    return buffer
  } finally {
    await file.close()
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    check(
      process.argv.length === 4,
      '用法：node scripts/compare-backups.mjs <第一份备份> <第二份备份>',
    )
    const report = await withLocalBackupFiles(process.argv.slice(2), async ([first, second]) => {
      const left = await readBackup(first)
      const right = await readBackup(second)
      return compareBackups(left, right)
    })
    process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  } catch (error) {
    process.stderr.write(
      (error instanceof ComparisonError ? error.message : '无法读取或验证备份。') + '\n',
    )
    process.exitCode = 1
  }
}
