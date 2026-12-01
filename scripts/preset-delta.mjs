// Local endpoint observations only. Row indices, names, timestamps, IDs and
// handles stay inside the comparison; only the fixed report below leaves it.
const unknown = 'unknown'
const same = (equal) => (equal ? 'same' : 'different')
const zero = (bytes) => bytes.every((b) => b === 0)
const empty = Buffer.alloc(80)
empty.fill(0xff, 44, 48)
const decoder = new TextDecoder('utf-16le', { fatal: true, ignoreBOM: true })

function readRow(bytes, index) {
  let end = 4
  while (end < 40 && bytes.readUInt16LE(end) !== 0) end += 2
  const name = decoder.decode(bytes.subarray(4, end))
  const tail = end === 40 ? 'unterminated' : zero(bytes.subarray(end, 40)) ? 'zero-tail' : 'residue'
  return { bytes, index, name, tail, rank: bytes[3], time: bytes.readBigUInt64LE(72) }
}

function snapshot(input) {
  const { table, content } = input
  if (!table) return null
  const rows = []
  try {
    for (const [i, bytes] of table.records.entries()) {
      if (!bytes[1]) continue
      if (bytes[0] !== 1) return null
      rows.push(readRow(bytes, i))
    }
  } catch {
    return null // Invalid UTF-16 cannot establish a name change.
  }
  const heroes = []
  const extra = table.heroStart + 1200
  for (let p = table.heroStart; p < extra; p += 120) {
    const id = content[p]
    const selected = content[p + 1]
    const vessel = content.readUInt32LE(p + 4)
    const matches = []
    function visit(at) {
      if (content.readUInt32LE(at) === vessel) matches.push(content.subarray(at + 4, at + 28))
    }
    if (vessel) {
      for (let at = p + 8; at < p + 120; at += 28) visit(at)
      for (let at = extra; at < table.base - 4; at += 28) visit(at)
    }
    heroes.push({
      id,
      selected,
      vessel,
      six: vessel === 0 ? null : matches.length === 1 ? matches[0] : undefined,
      valid:
        content.readUInt16LE(p + 2) === 0 &&
        (selected === 0xff || table.records[selected]?.[1] === id),
    })
  }
  return { ...input, rows, heroes }
}

// Compare framing and normalized plaintext, so a fresh IV never counts as an
// edit. The active vessel tables are checked separately from the selectors.
function context(a, b, slot) {
  if (
    a.table.base !== b.table.base ||
    a.content.length !== b.content.length ||
    !a.entries.every(
      (entry, i) => entry.start === b.entries[i].start && entry.end === b.entries[i].end,
    )
  )
    return 'different'
  const equalRange = (start, end) =>
    a.content.subarray(start, end).equals(b.content.subarray(start, end))
  const { heroStart, base } = a.table
  let cursor = 0
  for (const entry of [...a.entries].sort((x, y) => x.start - y.start)) {
    if (!a.raw.subarray(cursor, entry.start).equals(b.raw.subarray(cursor, entry.start)))
      return 'different'
    cursor = entry.end
  }
  return same(
    a.raw.subarray(cursor).equals(b.raw.subarray(cursor)) &&
      a.entries.every((entry, i) => i === slot || entry.content.equals(b.entries[i].content)) &&
      equalRange(0, heroStart) &&
      equalRange(base + 8000, a.content.length) &&
      equalRange(heroStart + 1200, base) &&
      a.heroes.every((_, i) => equalRange(heroStart + i * 120 + 2, heroStart + (i + 1) * 120)) &&
      a.table.records.every(
        (row, i) => row[1] || b.table.records[i][1] || row.equals(b.table.records[i]),
      ),
  )
}

const sameReferences = (a, b) => a.bytes.subarray(48, 72).equals(b.bytes.subarray(48, 72))
const sameVessel = (a, b) =>
  a.bytes[1] === b.bytes[1] && a.bytes.readUInt32LE(44) === b.bytes.readUInt32LE(44)
function sameVacancies(a, b) {
  if (a === null || b === null) return a === b
  for (let i = 0; i < 24; i += 4)
    if ((a.readUInt32LE(i) === 0) !== (b.readUInt32LE(i) === 0)) return false
  return true
}
const sameBuild = (a, b) => sameVessel(a, b) && sameReferences(a, b)
const sameOpaque = (a, b) =>
  a.bytes[2] === b.bytes[2] && a.bytes.subarray(40, 44).equals(b.bytes.subarray(40, 44))

function step(a, b, slot, expected) {
  const report = {
    result: unknown,
    rows: unknown,
    position: unknown,
    selectedBefore: unknown,
    nameLength: unknown,
    nameTail: unknown,
    targetTime: unknown,
    targetRank: unknown,
    vacatedRow: unknown,
    vacatedTime: unknown,
    survivorPositions: unknown,
    survivorTimes: unknown,
    survivorRanks: unknown,
    selectors: unknown,
    currentVessels: unknown,
    currentSixSlots: unknown,
    rawPresetReferences: unknown,
    otherBytes: unknown,
  }
  const answer = { report, target: null }
  if (
    !a ||
    !b ||
    a.table.base - a.table.heroStart !== b.table.base - b.table.heroStart ||
    !a.heroes.every((h, i) => h.id === b.heroes[i].id)
  )
    return answer
  report.otherBytes = context(a, b, slot)
  report.currentVessels = same(a.heroes.every((h, i) => h.vessel === b.heroes[i].vessel))
  if ([...a.heroes, ...b.heroes].every((h) => h.six !== undefined)) {
    report.currentSixSlots = same(
      a.heroes.every((h, i) => {
        const next = b.heroes[i].six
        return h.six === null || next === null ? h.six === next : h.six.equals(next)
      }),
    )
    if (
      report.currentSixSlots === 'different' &&
      a.heroes.every((h, i) => sameVacancies(h.six, b.heroes[i].six))
    )
      report.currentSixSlots = 'raw-references-different'
  }
  if ([...a.heroes, ...b.heroes].every((h) => h.valid)) {
    const changed = new Set(
      a.heroes.flatMap((h, i) => {
        const next = b.heroes[i].selected
        if (h.selected === next) return []
        return [next === 0xff ? 'cleared' : h.selected === 0xff ? 'set' : 'repointed']
      }),
    )
    report.selectors = changed.size === 0 ? 'same' : changed.size === 1 ? [...changed][0] : 'mixed'
  }

  const pairs = []
  let target, renamed
  const delta = b.rows.length - a.rows.length
  if (delta === 0 && a.rows.every((r, i) => r.index === b.rows[i].index)) {
    report.rawPresetReferences = same(a.rows.every((r, i) => sameReferences(r, b.rows[i])))
    // A normal save can reassign all handles. A nonzero-to-nonzero change
    // alone provides no evidence that the player changed any assignment.
    const changed = a.rows.filter((r, i) => {
      const right = b.rows[i]
      return (
        r.name !== right.name ||
        !sameVessel(r, right) ||
        !sameVacancies(r.bytes.subarray(48, 72), right.bytes.subarray(48, 72))
      )
    })
    if (report.rawPresetReferences === 'different' && changed.length < 2) return answer
    if (!changed.length) report.rows = 'none'
    else if (changed.length > 1) report.rows = 'multiple-changes'
    else {
      target = changed[0]
      renamed = b.rows.find((r) => r.index === target.index)
      report.rows = sameBuild(target, renamed) ? 'one-rename' : 'other-change'
    }
    for (const [i, r] of a.rows.entries()) if (r !== target) pairs.push([r, b.rows[i]])
  } else if (delta === -1) {
    // Compaction and swaps can move survivors. Never break ties by name,
    // physical order, rank or timestamp: those are the observations under test.
    const options = b.rows.map((right) => {
      const comparable = a.rows.filter(
        (left) => left.name === right.name && sameVessel(left, right),
      )
      return { right, comparable, exact: comparable.filter((left) => sameReferences(left, right)) }
    })
    if (options.some(({ comparable, exact }) => comparable.length && !exact.length)) {
      report.rawPresetReferences = 'different'
      return answer
    }
    if (options.some(({ exact }) => exact.length > 1)) return answer
    if (options.some(({ exact }) => !exact.length)) {
      if (report.currentSixSlots !== 'raw-references-different')
        report.rows = report.result = 'multiple-changes'
      return answer
    }
    const matched = new Set(options.map(({ exact }) => exact[0]))
    if (matched.size !== options.length) return answer
    for (const { exact, right } of options) pairs.push([exact[0], right])
    target = a.rows.find((r) => !matched.has(r))
    report.rawPresetReferences = pairs.length ? 'same' : 'none'
    report.rows = 'one-delete'
    const vacated = a.rows.filter((r) => !b.table.records[r.index][1])
    if (vacated.length === 1) {
      const after = b.table.records[vacated[0].index]
      const residual = Buffer.from(empty)
      vacated[0].bytes.copy(residual, 3, 3, 40)
      report.vacatedRow = after.equals(empty)
        ? 'standard-empty'
        : after.equals(residual)
          ? 'retained-rank-and-name'
          : zero(after)
            ? 'all-zero'
            : 'other'
      report.vacatedTime =
        after.readBigUInt64LE(72) === 0n
          ? 'zero'
          : same(after.readBigUInt64LE(72) === vacated[0].time)
    }
  } else if (Math.abs(delta) > 1) report.rows = 'multiple-changes'
  else report.rows = 'other-change'

  if (target && (report.rows === 'one-rename' || report.rows === 'one-delete')) {
    answer.target = target.index
    report.position = target === a.rows.at(-1) ? 'last' : target === a.rows[0] ? 'first' : 'middle'
    report.targetRank = renamed
      ? same(target.rank === renamed.rank)
      : target.rank === 0
        ? 'zero'
        : 'nonzero'
    if (a.heroes.every((h) => h.valid))
      report.selectedBefore = a.heroes.some((h) => h.selected === target.index)
        ? 'selected'
        : 'unselected'
    if (renamed) {
      report.nameLength =
        target.name.length === renamed.name.length
          ? 'same'
          : renamed.name.length < target.name.length
            ? 'shorter'
            : 'longer'
      report.nameTail = renamed.tail
      report.targetTime = same(target.time === renamed.time)
      if (!sameOpaque(target, renamed)) report.otherBytes = 'different'
    } else report.targetTime = 'removed'
  }
  if (
    pairs.length ||
    report.rows === 'one-delete' ||
    report.rows === 'one-rename' ||
    report.rows === 'none'
  ) {
    report.survivorPositions = !pairs.length
      ? 'none'
      : pairs.every(([l, r]) => l.index === r.index)
        ? 'same'
        : report.rows === 'one-delete' &&
            pairs.every(([l, r]) => r.index === l.index - Number(l.index > target.index))
          ? 'compacted'
          : report.rows === 'one-delete' &&
              pairs.every(([l, r]) => r.index === (l === a.rows.at(-1) ? target.index : l.index))
            ? 'last-filled-hole'
            : 'other'
    report.survivorTimes = pairs.length ? same(pairs.every(([l, r]) => l.time === r.time)) : 'none'
    report.survivorRanks = !pairs.length
      ? 'none'
      : pairs.every(([l, r]) => l.rank === r.rank)
        ? 'same'
        : pairs.every(([l, r]) => l.rank - 1 === r.rank)
          ? 'all-minus-one'
          : report.rows === 'one-delete' &&
              pairs.every(([l, r]) => r.rank === l.rank - Number(l.rank > target.rank))
            ? 'closed-gap'
            : 'other'
    if (
      pairs.some(
        ([l, r]) => !sameOpaque(l, r) || !l.bytes.subarray(4, 40).equals(r.bytes.subarray(4, 40)),
      )
    )
      report.otherBytes = 'different'
  }
  if (
    report.rows === 'multiple-changes' ||
    (answer.target !== null &&
      [report.currentSixSlots, report.currentVessels].includes('different'))
  )
    report.result = 'multiple-changes'
  else if (
    report.otherBytes === 'same' &&
    report.selectors !== unknown &&
    report.currentSixSlots !== unknown &&
    report.currentSixSlots !== 'raw-references-different'
  ) {
    if (report.rows === expected) report.result = 'consistent'
    else if (a.content.equals(b.content)) report.result = 'unchanged'
    else report.result = 'other-change'
  }
  return answer
}

export function classifyPresetSequence(inputs, slot) {
  const [e, f, g] = inputs.map(snapshot)
  const ef = step(e, f, slot, 'one-rename')
  const fg = step(f, g, slot, 'one-delete')
  return {
    scope: 'structural-observations',
    EF: ef.report,
    FG: fg.report,
    deletedRenamedRow:
      ef.report.rows === 'one-rename' && fg.report.rows === 'one-delete'
        ? same(ef.target === fg.target)
        : unknown,
  }
}
