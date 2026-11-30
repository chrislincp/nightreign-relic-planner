import type { Build } from './types'
import type { Relic } from '../relic/types'
import type { Vessel, UnlockState } from '../vessel/types'
import { checkSlotEligibility, vesselSlots } from '../vessel/eligibility'

export interface BuildContext {
  sourceSaveFingerprint: string
  slotId: string
  heroUnlockState: UnlockState
  vessel: Vessel
  relics: readonly Relic[]
}

export function validateBuild(build: Build, context: BuildContext): string[] {
  const issues: string[] = []
  const { vessel, heroUnlockState } = context
  if (
    build.sourceSaveFingerprint !== context.sourceSaveFingerprint ||
    build.slotId !== context.slotId
  ) {
    return ['存档指纹或存档槽已变化，请重新核对实例引用。']
  }
  if (vessel.vesselId !== build.vesselId || !vessel.heroEligibility.includes(build.heroId)) {
    return ['容器与出击角色不匹配。']
  }
  if (heroUnlockState !== 'unlocked' || vessel.unlockState !== 'unlocked') {
    issues.push('出击角色或容器尚未确认解锁。')
  }
  const slots = vesselSlots(vessel, build.mode)
  const allSlots = vesselSlots(vessel, 'deep')
  if (
    slots.length !== (build.mode === 'deep' ? 6 : 3) ||
    build.orderedSlotAssignments.length > allSlots.length
  ) {
    issues.push('槽位数量与容器不一致。')
  }
  const instances = new Map(context.relics.map((r) => [r.stableInstanceId, r]))
  const used = new Set<string>()
  allSlots.forEach((slot, index) => {
    const id = build.orderedSlotAssignments[index]
    if (id == null) {
      if (index < slots.length) issues.push('槽位 ' + (index + 1) + ' 尚未放入遗物。')
      return
    }
    const relic = instances.get(id)
    if (!relic || checkSlotEligibility(relic, slot, build.slotId, used) !== 'eligible') {
      issues.push('槽位 ' + (index + 1) + ' 的实例引用、颜色、类型或解锁状态无效。')
    }
    used.add(id)
  })
  return issues
}
