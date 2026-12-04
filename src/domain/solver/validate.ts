import type { EffectDefinition, EffectSelector } from '../effect/types'
import type { UnlockState } from '../vessel/types'
import type { SolveInput } from './types'

export class InvalidSolveInput extends Error {}

export function requireInput(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvalidSolveInput(message)
}

const isCount = (value: number): boolean => Number.isSafeInteger(value) && value >= 0
const isText = (value: string): boolean => typeof value === 'string' && value.trim().length > 0
const isUnlock = (state: UnlockState): boolean =>
  state === 'unlocked' || state === 'locked' || state === 'unknown'

export function validateInput(input: SolveInput): Map<number, EffectDefinition> {
  requireInput(input && typeof input === 'object', '缺少搜索请求。')
  const {
    mode,
    matchStrategy = 'coverage',
    k,
    budgetMs,
    curseWeight,
    wasteWeight,
    stackingOverflowPolicy = 'warn',
    overflowPenaltyWeight = 0,
  } = input
  requireInput(
    [input.sourceSaveFingerprint, input.slotId, input.dataVersion].every(isText),
    '缺少存档或规则版本。',
  )
  requireInput(isCount(input.heroId) && isUnlock(input.heroUnlockState), '出击角色无效。')
  requireInput(mode === 'normal' || mode === 'deep', '配装模式无效。')
  requireInput(matchStrategy === 'coverage' || matchStrategy === 'quantity', '匹配策略无效。')
  requireInput([10, 20, 50, 100].includes(k), '结果数量无效。')
  requireInput(Number.isFinite(budgetMs) && budgetMs > 0, '搜索时间必须为正数。')
  requireInput(
    [curseWeight, wasteWeight, overflowPenaltyWeight].every(isCount) &&
      typeof input.banCurses === 'boolean',
    '惩罚设置无效。',
  )
  requireInput(
    ['warn', 'penalize', 'forbid'].includes(stackingOverflowPolicy),
    '不叠加溢出策略无效。',
  )

  requireInput(
    [
      input.definitions,
      input.vessels,
      input.targets,
      input.locks,
      input.relics,
      input.requiredInstanceIds,
    ].every(Array.isArray),
    '缺少搜索候选、条件或锁定位列表。',
  )
  requireInput(
    input.requiredInstanceIds.every(isText) &&
      input.locks.every(
        (lock) => isCount(lock.vesselId) && isText(lock.slotId) && isText(lock.stableInstanceId),
      ),
    '指定遗物或锁定位无效。',
  )

  const definitions = new Map<number, EffectDefinition>()
  for (const definition of input.definitions) {
    requireInput(
      definition.dataVersion === input.dataVersion &&
        isCount(definition.effectId) &&
        !definitions.has(definition.effectId),
      '词条定义存在重复 ID 或规则版本不一致。',
    )
    requireInput(
      ['additive', 'capped', 'capped-per-tier', 'strongest', 'first', 'unknown'].includes(
        definition.stackRule,
      ) &&
        ['verified', 'provisional', 'unknown'].includes(definition.confidence) &&
        ['positive', 'negative'].includes(definition.polarity),
      '词条定义的极性或叠加规则无效。',
    )
    definitions.set(definition.effectId, definition)
  }

  for (const {
    selector,
    basis,
    min = 0,
    max = Number.MAX_SAFE_INTEGER,
    preferWeight = 0,
    avoidWeight = 0,
    excludeRaw,
  } of input.targets) {
    requireInput(
      (basis === 'raw' || basis === 'effective') &&
        [min, max, preferWeight, avoidWeight].every(isCount) &&
        min <= max &&
        (excludeRaw === undefined || typeof excludeRaw === 'boolean'),
      '目标次数或权重无效。',
    )
    requireInput(!excludeRaw || min === 0, '同一目标不能同时必选和排除。')
    validateSelector(selector, input, definitions)
  }

  const vessels = new Set<number>()
  for (const vessel of input.vessels) {
    requireInput(
      isCount(vessel.vesselId) && !vessels.has(vessel.vesselId) && isUnlock(vessel.unlockState),
      '容器重复或无效。',
    )
    vessels.add(vessel.vesselId)
    requireInput(
      vessel.normalSlots.length === 3 && [0, 3].includes(vessel.deepSlots.length),
      '容器的槽位数量无效。',
    )
    const slots = new Set<string>()
    for (const slot of [...vessel.normalSlots, ...vessel.deepSlots]) {
      requireInput(
        isText(slot.id) && !slots.has(slot.id) && isUnlock(slot.unlockState),
        '槽位重复或无效。',
      )
      requireInput(
        slot.colors === 'any' ||
          (slot.colors.length > 0 &&
            slot.colors.every((color) => ['red', 'green', 'blue', 'yellow'].includes(color))),
        '槽位颜色无效。',
      )
      slots.add(slot.id)
    }
    requireInput(
      vessel.normalSlots.every((slot) => slot.kind === 'normal') &&
        vessel.deepSlots.every((slot) => slot.kind === 'deep'),
      '槽位种类与容器布局不一致。',
    )
  }
  return definitions
}

function validateSelector(
  selector: EffectSelector,
  input: SolveInput,
  definitions: ReadonlyMap<number, EffectDefinition>,
) {
  requireInput(
    selector.polarity === 'positive' || selector.polarity === 'negative',
    '词条极性无效。',
  )
  if ('effectId' in selector) {
    requireInput(isCount(selector.effectId), '词条 ID 无效。')
    return
  }
  if ('effectIds' in selector) {
    requireInput(
      Array.isArray(selector.effectIds) &&
        selector.effectIds.length > 0 &&
        [...selector.effectIds].every(isCount),
      '任选词条的 ID 无效或为空。',
    )
    return
  }
  const { polarity, stackGroup, tiers } = selector
  requireInput(isText(stackGroup), '词条组名称无效。')
  requireInput(tiers === undefined || (tiers.length > 0 && tiers.every(isCount)), '词条等级无效。')
  const verified = input.verifiedStackGroups?.some(
    (group) => group.polarity === polarity && group.stackGroup === stackGroup,
  )
  const members = [...definitions.values()].filter(
    (rule) => rule.stackGroup === stackGroup && rule.polarity === polarity,
  )
  requireInput(
    verified &&
      members.length > 0 &&
      members.every((rule) => rule.confidence === 'verified') &&
      (tiers === undefined || members.every((rule) => rule.tier !== undefined)),
    '该词条组尚无完整成员证据，请使用明确的词条 ID。',
  )
}
