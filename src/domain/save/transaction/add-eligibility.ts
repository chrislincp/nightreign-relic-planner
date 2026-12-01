import { planningAccess } from '../../../features/manual-builder/access'
import type { SaveDocument } from '..'
import { gameRules } from '../../effect/catalog'
import { checkSlotEligibility, resolveVessel, vesselSlots } from '../../vessel/eligibility'
import { check, planPatches, TransactionError, type TransactionRequest } from './plan'
import { PRESET_ADD_LAYOUT_ID } from './profile/add-layout'

export function requirePresetAdd(document: SaveDocument, request: TransactionRequest) {
  check(
    Array.isArray(request?.patches) && request.patches.length === 1,
    'profile',
    '每次导出仅支持新增一条预设。',
  )
  const patch = request.patches[0]
  check(patch?.action === 'add', 'profile', '此布局仅支持新增原生预设。')
  const plan = planPatches(document, request)
  const build = patch.build
  const slot = document.slots.find((s) => s.slotId === build.slotId)!
  check(
    document.writeCapability === 'preset-add' &&
      slot.nativePresetExport === 'add' &&
      slot.nativePresetLayout?.id === PRESET_ADD_LAYOUT_ID,
    'profile',
    '目标槽未匹配可新增的原生布局。',
  )
  const table = slot.nativePresetLayout.vessels
  const inHero = table.byHero[build.heroId]?.includes(build.vesselId) ?? false
  const inExtra = table.extra.includes(build.vesselId)
  check(inHero !== inExtra, 'profile', '目标容器未在该角色的存档布局中唯一确认。')

  const access = planningAccess(slot)
  const definition = gameRules.vessels.get(build.vesselId)
  const unlockState = access.vesselState(build.heroId, build.vesselId)
  check(
    definition &&
      access.heroState(build.heroId) === 'unlocked' &&
      unlockState !== 'locked' &&
      definition.heroEligibility.includes(build.heroId),
    'profile',
    '目标角色或容器不满足已知资格。',
  )
  const vessel = resolveVessel(definition, {
    heroId: build.heroId,
    vesselUnlockState: unlockState,
    deepUnlockState: access.deepState,
  })
  const positions = vesselSlots(vessel, 'deep')
  check(positions.length === 6, 'profile', '容器的六个槽位尚未确认。')
  const exactEquipped = slot.activeLoadouts?.some(
    (row) =>
      row.heroId === build.heroId &&
      row.vesselId === build.vesselId &&
      row.orderedSlotAssignments.length === 6 &&
      row.orderedSlotAssignments.every((id, i) => id === build.orderedSlotAssignments[i]),
  )
  check(
    vessel.unlockState === 'unlocked' || exactEquipped,
    'profile',
    '此容器的解锁依据不足，仅可原样复制当前装备。',
  )
  const owned = new Map(slot.relics.map((r) => [r.stableInstanceId, r]))
  const used = new Set<string>()
  for (const [i, id] of build.orderedSlotAssignments.entries()) {
    if (id === null) continue
    const relic = owned.get(id)!
    const result = checkSlotEligibility(relic, positions[i], slot.slotId, used)
    check(
      result === 'eligible' || (exactEquipped && result === 'slot-unlock-unknown'),
      'reference',
      '遗物与目标槽的颜色、类型或解锁状态不符。',
    )
    used.add(id)
  }
  return { patch, slot, plan }
}

/** UI preview. The Worker independently derives the document again from the source bytes. */
export function presetAddError(document: SaveDocument, request: TransactionRequest): string | null {
  try {
    requirePresetAdd(document, request)
    return null
  } catch (error) {
    if (error instanceof TransactionError) return error.message
    throw error
  }
}
