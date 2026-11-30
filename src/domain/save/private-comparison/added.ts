import { MAX_SAVE_BYTES, parseSave, type ActiveLoadout, type ParsedRelic, type SaveSlot } from '..'

type Color = 'red' | 'blue' | 'green' | 'yellow'
interface Manifest {
  version: 2
  operation: 'add-twice'
  names: [string, string]
  heroId: number
  inventoryTotal: number
  filledSlots: 6
  colors: (Color | null)[]
}

function isManifest(value: unknown): value is Manifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const m = value as Record<string, unknown>
  const keys = [
    'version',
    'operation',
    'names',
    'heroId',
    'inventoryTotal',
    'filledSlots',
    'colors',
  ]
  return (
    Object.keys(m).length === keys.length &&
    keys.every((key) => Object.hasOwn(m, key)) &&
    m.version === 2 &&
    m.operation === 'add-twice' &&
    Array.isArray(m.names) &&
    m.names.length === 2 &&
    m.names.every((name) => typeof name === 'string' && name.trim().length > 0) &&
    m.names[0] !== m.names[1] &&
    typeof m.heroId === 'number' &&
    Number.isInteger(m.heroId) &&
    m.heroId >= 1 &&
    m.heroId <= 10 &&
    typeof m.inventoryTotal === 'number' &&
    Number.isSafeInteger(m.inventoryTotal) &&
    m.inventoryTotal >= 0 &&
    m.filledSlots === 6 &&
    Array.isArray(m.colors) &&
    m.colors.length === 6 &&
    m.colors.every((color) => [null, 'red', 'blue', 'green', 'yellow'].includes(color))
  )
}

type ReadableSlot = SaveSlot & {
  presets: NonNullable<SaveSlot['presets']>
  activeLoadouts: NonNullable<SaveSlot['activeLoadouts']>
}

function isReadable(slot: SaveSlot): slot is ReadableSlot {
  return slot.presets !== null && slot.activeLoadouts !== null
}

function named(slots: ReadableSlot[], name: string) {
  return slots.flatMap((slot) =>
    slot.presets.filter((row) => row.name === name).map((row) => ({ slot, row })),
  )
}

function properties(relic: ParsedRelic) {
  // Keep empty positions and the association between an effect and its curse.
  return JSON.stringify([relic.itemId, relic.effectSlots, relic.favorite, relic.acquisitionId])
}

function project(slot: ReadableSlot, omitted?: ReadableSlot['presets'][number]) {
  const owned = new Map(slot.relics.map((r) => [r.stableInstanceId, properties(r)]))
  const handles = [...owned.keys()].sort()
  const inventory = [...owned.values()].sort()
  const presets = slot.presets.filter((row) => row !== omitted)
  const active = [...slot.activeLoadouts].sort((a, b) => a.heroId - b.heroId)
  function assignments(row: ActiveLoadout) {
    return row.orderedSlotAssignments.map((id) => {
      if (id === null) return null
      const item = owned.get(id)
      if (item === undefined) throw new Error('Unresolved reference')
      return item
    })
  }
  return {
    inventory,
    collision: new Set(inventory).size !== inventory.length,
    presets: presets.map((r) => [r.recordIndex, r.name, r.heroId, r.vesselId, assignments(r)]),
    active: active.map((r) => [r.heroId, r.vesselId, assignments(r)]),
    propertiesByHandle: handles.map((id) => owned.get(id)),
    raw: [
      slot.relics.map((r) => r.rawReference).sort((a, b) => a.handle - b.handle),
      presets.map((r) => [r.recordIndex, r.orderedSlotAssignments]),
      active.map((r) => [r.heroId, r.orderedSlotAssignments]),
    ],
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
type Located = ReturnType<typeof named>[number]

function compareStep(before: ReadableSlot[], after: ReadableSlot[], added: Located) {
  const occupiedSlots = same(
    before.map((s) => s.slotId),
    after.map((s) => s.slotId),
  )
  const checks = {
    occupiedSlots,
    inventory: occupiedSlots,
    presets: occupiedSlots,
    active: occupiedSlots,
  }
  let rawSame = occupiedSlots
  let sameBindings = occupiedSlots
  let collision = false
  for (const slot of before) {
    const next = after.find((s) => s.slotId === slot.slotId)
    if (!next) continue
    const left = project(slot)
    const right = project(next, next === added.slot ? added.row : undefined)
    checks.inventory &&= same(left.inventory, right.inventory)
    checks.presets &&= same(left.presets, right.presets)
    checks.active &&= same(left.active, right.active)
    rawSame &&= same(left.raw, right.raw)
    sameBindings &&= same(left.propertiesByHandle, right.propertiesByHandle)
    collision ||= left.collision || right.collision
  }
  const preserved = Object.values(checks).every(Boolean)
  let referenceEvidence: 'unknown' | 'raw-same' | 'properties-only' = 'unknown'
  if (preserved && !collision)
    referenceEvidence = rawSame && sameBindings ? 'raw-same' : 'properties-only'
  return {
    ...checks,
    result: !preserved ? 'mismatch' : collision ? 'unknown' : 'match',
    rawReferences: rawSame ? 'same' : 'different',
    projection: collision ? 'ambiguous' : occupiedSlots ? 'unique' : 'unknown',
    referenceEvidence,
  } as const
}

function assignedItems({ slot, row }: Located) {
  const owned = new Map(slot.relics.map((r) => [r.stableInstanceId, r]))
  return row.orderedSlotAssignments.map((id) => (id === null ? undefined : owned.get(id)))
}

function matchesActive({ slot, row }: Located) {
  const active = slot.activeLoadouts.find((r) => r.heroId === row.heroId)
  if (!active) return 'unknown'
  return row.vesselId === active.vesselId &&
    same(row.orderedSlotAssignments, active.orderedSlotAssignments)
    ? 'match'
    : 'mismatch'
}

function buildProperties(preset: Located) {
  return [
    preset.row.heroId,
    preset.row.vesselId,
    assignedItems(preset).map((item) => (item ? properties(item) : null)),
  ]
}

function finalObservation(preset: Located, m: Manifest) {
  const { slot, row } = preset
  const items = assignedItems(preset)
  return {
    hero: row.heroId === m.heroId,
    inventoryTotal: slot.relics.length === m.inventoryTotal,
    filledSlots: items.length === m.filledSlots && items.every(Boolean),
    kinds: items.every((r, i) => r?.kind === (i < 3 ? 'normal' : 'deep')),
    colors: m.colors.every((color, i) => color === null || items[i]?.color === color),
  }
}

function compare(a: ReadableSlot[], b: ReadableSlot[], c: ReadableSlot[], m: Manifest) {
  const [first, second] = m.names
  const addedB = named(b, first)
  const keptC = named(c, first)
  const addedC = named(c, second)
  if (
    named(a, first).length ||
    named(a, second).length ||
    named(b, second).length ||
    addedB.length !== 1 ||
    keptC.length !== 1 ||
    addedC.length !== 1
  )
    return { result: 'mismatch', check: 'unique-additions' } as const
  const [one] = addedB
  const [kept] = keptC
  const [two] = addedC
  if (
    one.slot.slotId !== kept.slot.slotId ||
    kept.slot !== two.slot ||
    one.row.recordIndex !== kept.row.recordIndex
  )
    return { result: 'mismatch', check: 'physical-location' } as const

  const ab = compareStep(a, b, one)
  const bc = compareStep(b, c, two)
  const additions = {
    bMatchesActive: matchesActive(one),
    cMatchesActive: matchesActive(two),
    sameBuildProperties: same(buildProperties(one), buildProperties(two)),
  }
  const final = finalObservation(two, m)
  const outcomes = [ab.result, bc.result, additions.bMatchesActive, additions.cMatchesActive]
  const result =
    outcomes.includes('mismatch') ||
    !additions.sameBuildProperties ||
    !Object.values(final).every(Boolean)
      ? 'mismatch'
      : outcomes.includes('unknown')
        ? 'unknown'
        : 'match'
  return { result, ab, bc, additions, final } as const
}

export async function compareAddedFiles(manifestFile: File, backups: readonly File[]) {
  const stages = ['A', 'B', 'C'] as const
  try {
    if (
      !manifestFile ||
      manifestFile.size <= 0 ||
      manifestFile.size > 65536 ||
      backups.length !== 3
    )
      return { result: 'invalid-input' } as const
    const files = [...backups]
    for (const [i, file] of files.entries()) {
      if (!file || file.size <= 0 || file.size > MAX_SAVE_BYTES)
        return { result: 'invalid-backup', stage: stages[i] } as const
    }
    const manifest: unknown = JSON.parse(await manifestFile.text())
    if (!isManifest(manifest)) return { result: 'invalid-expectations' } as const
    const snapshots: ReadableSlot[][] = []
    for (const [i, file] of files.entries()) {
      try {
        const { slots } = await parseSave(new Uint8Array(await file.arrayBuffer()))
        if (!slots.every(isReadable))
          return { result: 'unknown', check: 'unreadable-slot', stage: stages[i] } as const
        snapshots.push(slots)
      } catch {
        return { result: 'parse-failed', stage: stages[i] } as const
      }
    }
    return compare(snapshots[0], snapshots[1], snapshots[2], manifest)
  } catch {
    return { result: 'invalid-input' } as const
  }
}
