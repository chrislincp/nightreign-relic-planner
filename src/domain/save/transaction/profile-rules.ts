import type { NativePreset, SaveDocument, SaveSlot } from '..'
import type { Vessel, UnlockState } from '../../vessel/types'
import { checkSlotEligibility, vesselSlots } from '../../vessel/eligibility'
import { check, samePreset, type SlotPlan } from './plan'

type RecordValue = Omit<NativePreset, 'recordIndex' | 'orderedSlotAssignments'> & {
  orderedSlotAssignments: readonly (string | null)[]
}

export interface NativeRules {
  /** Observed total native-record capacity in this slot, for this format profile. */
  capacity: (slot: SaveSlot) => number
  /** Validate the unmodified input with the observed character, encoded length and termination rules. */
  acceptsName: (name: string) => boolean
  /** Return null if duplicates are permitted, otherwise the version-specific collision key including its scope. */
  collisionKey: (record: RecordValue) => string | null
  vessel: (slot: SaveSlot, record: RecordValue) => Vessel | undefined
  acceptsVacancies: (record: RecordValue) => boolean
}

const unlocked = (state: UnlockState) => state === 'unlocked'

export function validateNativeRules(
  document: SaveDocument,
  plan: ReadonlyMap<string, SlotPlan>,
  rules: NativeRules,
) {
  for (const slot of document.slots) {
    const projected = plan.get(slot.slotId)
    if (!projected) continue
    const records = [...projected.existing.values(), ...projected.additions]
    const limit = rules.capacity(slot)
    check(
      Number.isSafeInteger(limit) && limit >= 0 && records.length <= limit,
      'profile',
      '原生预设容量不足或容量规则未确认。',
    )
    const keys = new Set<string>()
    for (const record of records) {
      const key = rules.collisionKey(record)
      if (key === null) continue
      check(!keys.has(key), 'profile', '预设名称违反当前游戏版本的重名规则。')
      keys.add(key)
    }
    const original = new Map(slot.presets?.map((p) => [p.recordIndex, p]))
    const changedLoadouts: RecordValue[] = []
    for (const [index, record] of projected.existing) {
      const before = original.get(index)
      check(before, 'verification', '覆盖目标缺少原始记录。')
      if (before.name !== record.name)
        check(rules.acceptsName(record.name), 'profile', '预设名称不符合当前游戏版本的输入规则。')
      // A name-only edit preserves even legacy assignments and their raw bytes.
      if (!samePreset({ ...before, name: record.name }, record)) changedLoadouts.push(record)
    }
    for (const record of projected.additions)
      check(rules.acceptsName(record.name), 'profile', '预设名称不符合当前游戏版本的输入规则。')
    const inventory = new Map(slot.relics.map((r) => [r.stableInstanceId, r]))
    for (const record of [...changedLoadouts, ...projected.additions]) {
      const vessel = rules.vessel(slot, record)
      check(
        slot.unlockedHeroes?.includes(record.heroId) &&
          slot.unlockedVessels?.includes(record.vesselId) &&
          vessel?.vesselId === record.vesselId &&
          vessel.unlockState === 'unlocked' &&
          vessel.heroEligibility.includes(record.heroId),
        'profile',
        '角色、容器或解锁条件未确认。',
      )
      const slots = vesselSlots(vessel, 'deep')
      check(
        slots.length === 6 &&
          record.orderedSlotAssignments.length === slots.length &&
          rules.acceptsVacancies(record),
        'profile',
        '槽位数量或空位不符合当前游戏版本的规则。',
      )
      const used = new Set<string>()
      for (const [position, id] of record.orderedSlotAssignments.entries()) {
        if (id === null) continue
        if (position >= 3)
          check(unlocked(slot.deepUnlockState), 'profile', '深夜模式尚未确认解锁。')
        const relic = inventory.get(id)
        check(
          relic && checkSlotEligibility(relic, slots[position], slot.slotId, used) === 'eligible',
          'reference',
          '遗物不符合目标槽位的颜色、类型或解锁规则。',
        )
        used.add(id)
      }
    }
  }
}
