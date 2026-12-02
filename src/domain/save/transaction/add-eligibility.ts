import { nativePresetAccess } from '../../../features/manual-builder/access'
import { heroLabel, vesselLabel } from '../../../i18n/labels'
import type { SaveDocument, SaveSlot } from '..'
import type { Build } from '../../build/types'
import { gameRules } from '../../effect/catalog'
import { checkSlotEligibility, resolveVessel, vesselSlots } from '../../vessel/eligibility'
import {
  check,
  checkNativeBatch,
  planPatches,
  TransactionError,
  type TransactionRequest,
} from './plan'
import { firstAddRow, PRESET_ADD_LAYOUT_ID } from './profile/add-layout'

function requireBuildEligibility(slot: SaveSlot, build: Build) {
  const heroName = heroLabel(build.heroId)
  const vesselName = vesselLabel(build.vesselId)
  const definition = gameRules.vessels.get(build.vesselId)
  check(definition, 'profile', `尚未识别「${vesselName}」的槽位配置。`)
  check(
    definition.heroEligibility.includes(build.heroId),
    'profile',
    `${heroName}无法使用「${vesselName}」。`,
  )
  const table = slot.nativePresetLayout!.vessels
  const inHero = table.byHero[build.heroId]?.includes(build.vesselId) ?? false
  const inExtra = table.extra.includes(build.vesselId)
  check(inHero !== inExtra, 'profile', `存档中无法为${heroName}唯一定位「${vesselName}」。`)

  const access = nativePresetAccess(slot)
  const heroState = access.heroState(build.heroId)
  check(heroState !== 'locked', 'profile', `存档显示${heroName}尚未解锁，缺少写入游戏预设的资格。`)
  check(
    heroState === 'unlocked',
    'profile',
    `这份存档尚不能确认${heroName}的游戏预设写入资格。可在游戏中为该角色装备一件遗物，保存后重新导入。`,
  )
  const unlockState = access.vesselState(build.heroId, build.vesselId)
  check(
    unlockState !== 'locked',
    'profile',
    `当前存档或导出规则不允许${heroName}使用「${vesselName}」写入预设。`,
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
    `「${vesselName}」的解锁状态待确认，目前仅可原样复制该容器的当前装备。要调整槽位，可在游戏中用此容器装备一件遗物，保存后重新导入。`,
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
}

export function requirePresetExport(document: SaveDocument, request: TransactionRequest) {
  checkNativeBatch(request?.patches)
  const plan = planPatches(document, request)
  if (!request.patches.length) return plan
  check(plan.size === 1, 'request', '每批导出只能编辑一个存档槽。')
  const slot = document.slots.find((s) => plan.has(s.slotId))!
  check(
    document.writeCapability === 'preset-edit' &&
      slot.nativePresetExport === 'edit' &&
      slot.nativePresetLayout?.id === PRESET_ADD_LAYOUT_ID &&
      Array.isArray(slot.nativePresetLayout.rows) &&
      slot.nativePresetLayout.rows.length === 100,
    'profile',
    '目标槽未匹配可编辑的原生布局。',
  )
  const rows = slot.nativePresetLayout.rows.slice()
  for (const patch of request.patches) {
    if (patch.action === 'add') {
      requireBuildEligibility(slot, patch.build)
      const free = firstAddRow(rows)
      rows.forEach((rank, i) => {
        if (typeof rank === 'number') rows[i] = rank + 1
      })
      rows[free] = 0
      continue
    }
    check(
      patch.action === 'rename' || patch.action === 'delete',
      'profile',
      '仅支持新增、改名和删除原生预设。',
    )
    const row = slot.presets!.find((preset) => preset.recordIndex === patch.recordIndex)!
    if (patch.action === 'delete') {
      check(!row.selected, 'request', '该预设正被角色选中，删除后的选择器行为尚未核实。')
      check(!row.opaqueDeletePadding, 'profile', '目标行含未知的保留字节。')
      const deletedRank = rows[patch.recordIndex]
      check(typeof deletedRank === 'number', 'stale', '删除目标不是已占用的物理行。')
      const retainedBytes =
        deletedRank !== 0 || patch.expected.name.length > 0 || row.opaqueNameTail
      rows[patch.recordIndex] = retainedBytes ? 'tombstone' : 'empty'
      rows.forEach((rank, i) => {
        if (typeof rank === 'number' && rank > deletedRank) rows[i] = rank - 1
      })
    } else {
      check(!row.opaqueNameTail, 'profile', '原名称字节或尾部填充未能确认。')
      check(patch.name !== patch.expected.name, 'request', '改名后的名称与当前预设相同。')
    }
  }
  plan.get(slot.slotId)!.nativeRows = rows
  return plan
}

/** UI preview. The Worker independently derives the document again from the source bytes. */
export function presetExportError(
  document: SaveDocument,
  request: TransactionRequest,
): string | null {
  try {
    requirePresetExport(document, request)
    return null
  } catch (error) {
    if (error instanceof TransactionError) return error.message
    throw error
  }
}

export function presetAddError(document: SaveDocument, request: TransactionRequest): string | null {
  if (request?.patches?.length !== 1 || request.patches[0]?.action !== 'add')
    return '此操作仅支持新增一条预设。'
  return presetExportError(document, request)
}
