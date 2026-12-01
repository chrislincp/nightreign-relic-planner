import type { ParsedRelic, SaveDocument, SaveSlot } from '..'
import type { NativePreset } from '../loadouts'

const stages = ['A', 'B', 'C'] as const
type Stage = (typeof stages)[number]
type Bag = Record<string, unknown>
interface Summary {
  slot: number
  normal: number
  deep: number
  unknown: number
  presets: number
}
interface RelicCue {
  kind: 'normal' | 'deep'
  color: string
  quality?: string
  favorite?: boolean
  positiveEffects?: number[]
  negativeEffects?: number[]
}
interface Manifest {
  version: 1
  appVersion: string
  regulationVersion: string
  targetSlot: number
  addedName: string
  renamedName: string
  samples: Record<Stage, Summary[]>
  build: { heroId: number; vesselId: number; assignments: (RelicCue | null)[] }
}

function fields(input: unknown, required: string[], optional: string[] = []): input is Bag {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const allowed = new Set([...required, ...optional])
  return (
    required.every((k) => Object.hasOwn(input, k)) &&
    Object.keys(input).every((k) => allowed.has(k))
  )
}
const integer = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const slotIndex = (v: unknown) => integer(v) && v >= 1 && v <= 10
const label = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length <= 256

function summary(input: unknown): input is Summary {
  return (
    fields(input, ['slot', 'normal', 'deep', 'unknown', 'presets']) &&
    slotIndex(input.slot) &&
    [input.normal, input.deep, input.unknown, input.presets].every(integer)
  )
}
function cue(input: unknown): input is RelicCue | null {
  if (input === null) return true
  return (
    fields(
      input,
      ['kind', 'color'],
      ['quality', 'favorite', 'positiveEffects', 'negativeEffects'],
    ) &&
    (input.kind === 'normal' || input.kind === 'deep') &&
    ['red', 'blue', 'yellow', 'green', 'unknown'].includes(String(input.color)) &&
    (input.quality === undefined ||
      ['delicate', 'polished', 'grand', 'unknown'].includes(String(input.quality))) &&
    (input.favorite === undefined || typeof input.favorite === 'boolean') &&
    [input.positiveEffects, input.negativeEffects].every(
      (list) =>
        list === undefined || (Array.isArray(list) && list.length <= 3 && list.every(integer)),
    )
  )
}
export function isManifest(v: unknown): v is Manifest {
  if (
    !fields(v, [
      'version',
      'appVersion',
      'regulationVersion',
      'targetSlot',
      'addedName',
      'renamedName',
      'samples',
      'build',
    ]) ||
    v.version !== 1 ||
    ![v.appVersion, v.regulationVersion, v.addedName, v.renamedName].every(label) ||
    v.addedName === v.renamedName ||
    !slotIndex(v.targetSlot) ||
    !fields(v.samples, [...stages]) ||
    !fields(v.build, ['heroId', 'vesselId', 'assignments'])
  )
    return false
  const samples = v.samples
  return (
    stages.every((stage) => {
      const rows = samples[stage]
      return (
        Array.isArray(rows) &&
        rows.length >= 1 &&
        rows.length <= 10 &&
        rows.every(summary) &&
        new Set(rows.map((r) => r.slot)).size === rows.length &&
        rows.some((r) => r.slot === v.targetSlot)
      )
    }) &&
    integer(v.build.heroId) &&
    integer(v.build.vesselId) &&
    Array.isArray(v.build.assignments) &&
    v.build.assignments.length === 6 &&
    v.build.assignments.every(cue) &&
    v.build.assignments.some(Boolean)
  )
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const physicalSlot = (doc: SaveDocument, slot: number) =>
  doc.slots.find((s) => s.slotId === 'USERDATA_' + String(slot - 1).padStart(2, '0'))
function matches(relic: ParsedRelic | undefined, expected: RelicCue) {
  return (
    !!relic &&
    relic.kind === expected.kind &&
    relic.color === expected.color &&
    (expected.quality === undefined || expected.quality === relic.quality) &&
    (expected.favorite === undefined || expected.favorite === relic.favorite) &&
    (expected.positiveEffects === undefined ||
      same(expected.positiveEffects, relic.positiveEffects)) &&
    (expected.negativeEffects === undefined ||
      same(expected.negativeEffects, relic.negativeEffects))
  )
}
function matchesBuild(
  slot: SaveSlot | undefined,
  row: NativePreset | undefined,
  build: Manifest['build'],
) {
  if (
    !slot ||
    !row ||
    row.heroId !== build.heroId ||
    row.vesselId !== build.vesselId ||
    row.orderedSlotAssignments.length !== 6
  )
    return false
  const owned = new Map(slot.relics.map((r) => [r.stableInstanceId, r]))
  return row.orderedSlotAssignments.every((id, i) => {
    const expected = build.assignments[i]
    return expected === null ? id === null : id !== null && matches(owned.get(id), expected)
  })
}
function unchangedSlots(
  doc: SaveDocument,
  next: SaveDocument,
  slotId: string,
  except: NativePreset | undefined,
) {
  if (doc.slots.length !== next.slots.length || !except) return false
  return doc.slots.every((before) => {
    const after = next.slots.find((s) => s.slotId === before.slotId)
    if (
      !after ||
      !before.presets ||
      !after.presets ||
      !before.activeLoadouts ||
      !after.activeLoadouts
    )
      return false
    if (before.slotId !== slotId) return same(before, after)
    return same(before, { ...after, presets: after.presets.filter((p) => p !== except) })
  })
}

export function compareObservations(docs: Record<Stage, SaveDocument>, expected: Manifest) {
  // All report labels are application constants. User-controlled values,
  // counts, file paths and parse diagnostics never enter this result.
  const checks: { check: string; pass: boolean }[] = []
  for (const stage of stages) {
    const doc = docs[stage]
    const summaries = expected.samples[stage]
    checks.push({
      check: stage + '.occupied-slots',
      pass:
        doc.slots.length === summaries.length &&
        summaries.every((s) => !!physicalSlot(doc, s.slot)),
    })
    checks.push({
      check: stage + '.inventory-and-preset-counts',
      pass: summaries.every((s) => {
        const slot = physicalSlot(doc, s.slot)
        if (!slot || !slot.presets || slot.presets.length !== s.presets) return false
        return (['normal', 'deep', 'unknown'] as const).every(
          (kind) => slot.relics.filter((r) => r.kind === kind).length === s[kind],
        )
      }),
    })
  }
  const a = physicalSlot(docs.A, expected.targetSlot)
  const b = physicalSlot(docs.B, expected.targetSlot)
  const c = physicalSlot(docs.C, expected.targetSlot)
  const added = b?.presets?.filter((p) => p.name === expected.addedName)
  const renamed = c?.presets?.filter((p) => p.name === expected.renamedName)
  const rowB = added?.length === 1 ? added[0] : undefined
  const rowC = renamed?.length === 1 ? renamed[0] : undefined
  checks.push({ check: 'B.expected-six-slots', pass: matchesBuild(b, rowB, expected.build) })
  checks.push({ check: 'C.expected-six-slots', pass: matchesBuild(c, rowC, expected.build) })
  checks.push({
    check: 'A-B.one-added-inventory-and-active-preserved',
    pass:
      !!a?.presets &&
      !a.presets.some((p) => p.name === expected.addedName) &&
      unchangedSlots(docs.A, docs.B, a.slotId, rowB),
  })
  // Restore only C's single name in a projection, then compare all original
  // slots including active loadouts, ownership and native record identities.
  const restoresB =
    !!b &&
    !!c &&
    !!rowB &&
    !!rowC &&
    docs.B.slots.length === docs.C.slots.length &&
    docs.C.slots.every((slot) => {
      const original = docs.B.slots.find((s) => s.slotId === slot.slotId)
      if (slot !== c) return !!original && same(original, slot)
      return same(original, {
        ...slot,
        presets: slot.presets?.map((p) => (p === rowC ? { ...p, name: rowB.name } : p)),
      })
    })
  checks.push({ check: 'B-C.rename-only-with-identical-instances', pass: restoresB })
  return {
    result: checks.every((c) => c.pass) ? ('match' as const) : ('mismatch' as const),
    checks,
  }
}
