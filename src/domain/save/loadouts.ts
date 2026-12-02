import { vessels } from '../../../data/nightreign-1.03.5.json'
import { locate, requireSave, SaveError } from './errors'
import { instanceKey, readText } from './inventory'

const MARKER = [0xc2, 0, 3, 0, 0, 0x2c, 0, 0, 3, 0, 10, 0, 4, 0, 0x46, 0, 0x64, 0, 0, 0]

export interface ActiveLoadout {
  heroId: number
  vesselId: number
  orderedSlotAssignments: (string | null)[]
}

export interface NativePreset extends ActiveLoadout {
  recordIndex: number
  name: string
  selected?: boolean
  /** Opaque bytes in these fields preclude editing the field that would erase them. */
  opaqueNameTail?: true
  opaqueDeletePadding?: true
}

type VesselRows = Map<number, (string | null)[]>

/** The four local rows belong to their hero. The global table carries no hero
 * field, so only catalogued single-owner vessels can supply that association. */
function readPlanningLoadouts(byHero: Map<number, VesselRows>, extras: VesselRows) {
  const records: ActiveLoadout[] = []
  const localIds = new Set([...byHero.values()].flatMap((rows) => [...rows.keys()]))
  for (const { vesselId, heroEligibility } of vessels) {
    if (heroEligibility.length === 1) {
      const extra = extras.get(vesselId)
      if (extra?.some((id) => id !== null) && !localIds.has(vesselId))
        records.push({ heroId: heroEligibility[0]!, vesselId, orderedSlotAssignments: extra })
      continue
    }
    if (extras.has(vesselId)) continue
    for (const heroId of heroEligibility) {
      const assignments = byHero.get(heroId)?.get(vesselId)
      if (assignments?.some((id) => id !== null))
        records.push({ heroId, vesselId, orderedSlotAssignments: assignments })
    }
  }
  return records
}

export function readLoadouts(
  bytes: Uint8Array,
  slotId: string,
  tableEnd: number,
  owned: Set<string>,
) {
  const start = locate(bytes, MARKER, tableEnd)
  requireSave(
    start >= 0 && locate(bytes, MARKER, start + 1) < 0,
    'presets',
    '无法唯一定位原生配装区。',
  )
  let cursor = start + MARKER.length
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const active = new Map<number, number>()
  const byHero = new Map<number, VesselRows>()
  const extras = new Map<number, (string | null)[]>()
  function readVessel() {
    requireSave(cursor + 28 <= bytes.length, 'presets', '容器记录截断。')
    const vesselId = v.getUint32(cursor, true)
    const assignments = Array.from({ length: 6 }, (_, i) => {
      const handle = v.getUint32(cursor + 4 + i * 4, true)
      if (handle === 0) return null
      const id = instanceKey(slotId, handle)
      requireSave(owned.has(id), 'presets', '配装引用了当前槽位未持有的遗物。')
      return id
    })
    const filled = assignments.filter((a) => a !== null)
    requireSave(new Set(filled).size === filled.length, 'presets', '同一容器内有重复的实例引用。')
    cursor += 28
    return { vesselId, assignments }
  }
  for (let n = 0; n < 10; n++) {
    requireSave(cursor + 8 <= bytes.length, 'presets', '角色配置截断。')
    const heroId = bytes[cursor]!
    requireSave(
      heroId >= 1 && heroId <= 10 && !active.has(heroId),
      'presets',
      '角色编号无效或重复。',
    )
    active.set(heroId, v.getUint32(cursor + 4, true))
    cursor += 8
    const vessels = new Map<number, (string | null)[]>()
    for (let i = 0; i < 4; i++) {
      const vessel = readVessel()
      if (vessel.vesselId !== 0) {
        requireSave(!vessels.has(vessel.vesselId), 'presets', '角色容器编号重复。')
        vessels.set(vessel.vesselId, vessel.assignments)
      }
    }
    byHero.set(heroId, vessels)
  }
  while (true) {
    requireSave(
      cursor + 4 <= bytes.length && extras.size <= 512,
      'presets',
      '附加容器表缺少终止项。',
    )
    if (v.getUint32(cursor, true) === 0) {
      cursor += 4
      break
    }
    const vessel = readVessel()
    requireSave(!extras.has(vessel.vesselId), 'presets', '附加容器编号重复。')
    extras.set(vessel.vesselId, vessel.assignments)
  }
  const activeLoadouts: ActiveLoadout[] = []
  let ambiguousActiveVessel = false
  for (const [heroId, vesselId] of active) {
    if (vesselId === 0) continue
    const local = byHero.get(heroId)?.get(vesselId)
    const extra = extras.get(vesselId)
    if (local && extra) {
      ambiguousActiveVessel = true
      continue
    }
    const assignments = local ?? extra
    requireSave(assignments, 'presets', '无法识别当前装备的容器。')
    activeLoadouts.push({ heroId, vesselId, orderedSlotAssignments: assignments })
  }
  const presets: NativePreset[] = []
  for (let recordIndex = 0; recordIndex < 100; recordIndex++) {
    const p = cursor
    requireSave(p + 80 <= bytes.length, 'presets', '预设表截断。')
    const heroId = bytes[p + 1]!
    if (heroId === 0) {
      cursor += 80
      continue
    }
    requireSave(active.has(heroId), 'presets', '预设角色编号无效。')
    let name: string
    try {
      name = readText(bytes, p + 4, 36)
    } catch {
      throw new SaveError('presets', '预设名称编码无效。')
    }
    cursor += 44
    const { vesselId, assignments } = readVessel()
    requireSave(
      byHero.get(heroId)?.has(vesselId) || extras.has(vesselId),
      'presets',
      '无法识别预设中的容器。',
    )
    cursor += 8
    presets.push({ recordIndex, name, heroId, vesselId, orderedSlotAssignments: assignments })
  }
  const vesselTable = {
    byHero: Object.fromEntries(
      [...byHero].map(([heroId, vessels]) => [heroId, [...vessels.keys()]]),
    ),
    extra: [...extras.keys()],
  }
  return {
    presets,
    activeLoadouts: ambiguousActiveVessel ? null : activeLoadouts,
    planningLoadouts: readPlanningLoadouts(byHero, extras),
    vesselTable,
  }
}
