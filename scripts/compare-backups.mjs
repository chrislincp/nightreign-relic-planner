// Local, read-only research companion. Node's OpenSSL path is independent of
// the production WebCrypto and noble-hashes code. It never serializes save data.
import { open } from 'node:fs/promises'
import { createDecipheriv, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { withLocalBackupFiles } from './local-backup-files.mjs'
import { classifyPresetSequence } from './preset-delta.mjs'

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
    return { base, records, heroStart: anchor + LOADOUT_MARKER.length }
  }
  return null
}

function comparePresets(a, b) {
  const before = presetTable(a)
  const after = presetTable(b)
  if (!before || !after || before.base !== after.base || before.heroStart !== after.heroStart)
    return null
  const changes = {
    added: 0,
    removed: 0,
    namesChanged: 0,
    identityOrAssignmentsChanged: 0,
    otherRecordBytesChanged: 0,
  }
  // Physical rows and candidate field boundaries only. No save values or names in the report.
  const fields = {
    occupiedBoth: 0,
    occupiedBothCountersChanged: 0,
    occupiedBothCountersPlusOne: 0,
    addedWithZeroCounter: 0,
    headerByteChanged: 0,
    byte2Changed: 0,
    padding40To44Changed: 0,
    trailer72To80Changed: 0,
    namesWithZeroTail: 0,
    namesWithNonzeroTail: 0,
    namesWithoutTerminator: 0,
    heroPresetSelectorsChanged: 0,
    activeVesselsChanged: 0,
    heroVesselTablesChanged: 0,
  }
  for (let hero = 0; hero < 10; hero++) {
    const start = before.heroStart + hero * 120
    if (a[start] !== b[start]) return null // Physical hero headers no longer aligned.
    if (a[start + 1] !== b[start + 1]) fields.heroPresetSelectorsChanged++
    if (!a.subarray(start + 4, start + 8).equals(b.subarray(start + 4, start + 8)))
      fields.activeVesselsChanged++
    if (!a.subarray(start + 8, start + 120).equals(b.subarray(start + 8, start + 120)))
      fields.heroVesselTablesChanged++
  }
  for (let i = 0; i < before.records.length; i++) {
    const left = before.records[i]
    const right = after.records[i]
    if (!left[1] && right[1]) changes.added++
    if (left[1] && !right[1]) changes.removed++
    if (left[1] && right[1]) {
      fields.occupiedBoth++
      if (left[3] !== right[3]) fields.occupiedBothCountersChanged++
      if (right[3] === left[3] + 1) fields.occupiedBothCountersPlusOne++
    }
    if (!left[1] && right[1] && right[3] === 0) fields.addedWithZeroCounter++
    if (left[0] !== right[0]) fields.headerByteChanged++
    if (left[2] !== right[2]) fields.byte2Changed++
    if (!left.subarray(40, 44).equals(right.subarray(40, 44))) fields.padding40To44Changed++
    if (!left.subarray(72).equals(right.subarray(72))) fields.trailer72To80Changed++
    if (!left.subarray(4, 40).equals(right.subarray(4, 40))) {
      changes.namesChanged++
      if (right[1]) {
        const name = right.subarray(4, 40)
        let end = 0
        while (end < name.length && name.readUInt16LE(end) !== 0) end += 2
        if (end === name.length) fields.namesWithoutTerminator++
        else if (name.subarray(end).every((byte) => byte === 0)) fields.namesWithZeroTail++
        else fields.namesWithNonzeroTail++
      }
    }
    if (left[1] !== right[1] || !left.subarray(44, 72).equals(right.subarray(44, 72)))
      changes.identityOrAssignmentsChanged++
    if (
      [0, 2, 3, 40, 41, 42, 43].some((p) => left[p] !== right[p]) ||
      !left.subarray(72).equals(right.subarray(72))
    )
      changes.otherRecordBytesChanged++
  }
  const base = before.base
  const region = (start, end) => diff(a.subarray(start, end), b.subarray(start, end)).changedBytes
  const heroEnd = before.heroStart + 10 * 120
  const outside = {
    beforeHeroHeaders: region(0, before.heroStart),
    heroHeadersAndVessels: region(before.heroStart, heroEnd),
    extraVesselsAndTerminator: region(heroEnd, base),
    afterTable: region(base + 8000, a.length),
  }
  return {
    ...changes,
    fields,
    outside,
    bytesChangedOutsideCandidateTable: Object.values(outside).reduce(
      (sum, count) => sum + count,
      0,
    ),
  }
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

function occupiedSlot(entries, slotIndex) {
  const profile = entries[10].content
  const marker = profile.indexOf(Buffer.from([39, 0, 0, 70, 65, 67, 69]))
  if (marker < 65) return false
  const flags = profile.subarray(marker - 61, marker - 51)
  return flags.every((flag) => flag <= 1) && flags[slotIndex] === 1
}

// Compare two explicitly labelled backups locally. Equality alone cannot assign an App version.
function versionClasses(a, b, slotIndex) {
  const before = decode(a)
  const after = decode(b)
  function slotWord(entries) {
    if (!occupiedSlot(entries, slotIndex)) return null
    const slot = entries[slotIndex].content
    return slot.length >= 8 ? slot.readUInt32LE(4) : null
  }
  const left = slotWord(before)
  const right = slotWord(after)
  return {
    slotWordAt4:
      left === null || right === null ? 'unknown' : left === right ? 'same' : 'different',
    entry12Plaintext: before[12].content.equals(after[12].content) ? 'same' : 'different',
  }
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

// All three inputs are decrypted with the local OpenSSL reader. The delta
// reporter receives the normalized entries and emits only enumerated classes.
export function comparePresetSequence(files, slotIndex) {
  check(
    files.length === 3 && Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < 10,
    '无效的核对请求。',
  )
  return classifyPresetSequence(
    files.map((raw) => {
      const entries = decode(raw)
      const content = entries[slotIndex].content
      const supported =
        raw[9] === 0 &&
        raw.readBigUInt64LE(16) === 64n &&
        raw.readBigUInt64LE(32) === 32n &&
        ((raw[10] === 0 && raw[49] === 4) || (raw[10] === 1 && raw[49] === 32)) &&
        entries.every((_, i) => raw.readUInt32LE(64 + i * 32 + 12) === 0)
      return {
        raw,
        entries,
        content,
        table: supported && occupiedSlot(entries, slotIndex) ? presetTable(content) : null,
      }
    }),
    slotIndex,
  )
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const args = process.argv.slice(2)
    const versions = args[0] === '--version-classes'
    const delta = args[0] === '--preset-delta'
    check(
      versions || delta
        ? args.length === (delta ? 5 : 4) && /^(?:[1-9]|10)$/.test(args[1])
        : args.length === 2 && !args[0].startsWith('--'),
      '参数无效。单改名单删除核对用 --preset-delta 槽号 E F G。',
    )
    const files = versions || delta ? args.slice(2) : args
    const report = await withLocalBackupFiles(files, async (locked) => {
      if (delta) {
        const buffers = []
        for (const path of locked) buffers.push(await readBackup(path))
        return comparePresetSequence(buffers, Number(args[1]) - 1)
      }
      const left = await readBackup(locked[0])
      const right = await readBackup(locked[1])
      return versions
        ? versionClasses(left, right, Number(args[1]) - 1)
        : compareBackups(left, right)
    })
    process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  } catch (error) {
    process.stderr.write(
      (error instanceof ComparisonError ? error.message : '无法读取或验证备份。') + '\n',
    )
    process.exitCode = 1
  }
}
