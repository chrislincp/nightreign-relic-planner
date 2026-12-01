import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import type { EffectOccurrenceEvaluation, EffectSelector } from '@/domain/effect/types'
import { getRelicLabel } from '@/domain/relic/names'
import type { Relic } from '@/domain/relic/types'

export const colors = {
  red: '红',
  blue: '蓝',
  yellow: '黄',
  green: '绿',
  unknown: '颜色未知',
} as const
export const kinds = { normal: '普通', deep: '深夜', unknown: '类型未知' } as const
export const qualities = {
  delicate: '细小',
  polished: '打磨',
  grand: '宏伟',
  unknown: '品质未知',
} as const
export const heroes = [
  '追踪者',
  '守护者',
  '铁之眼',
  '女爵',
  '无赖',
  '复仇者',
  '隐士',
  '执行者',
  '学者',
  '送葬者',
]
export const heroIds: readonly number[] = heroes.map((_, index) => index + 1)
export const heroLabel = (id: number) => heroes[id - 1] ?? `角色 #${id}`
export const vesselLabel = (id: number) =>
  gameRules.vessels.get(id)?.localizations?.['zh-CN'] ?? `容器 #${id}`
export const effectLabel = (selector: EffectSelector) => {
  if ('effectId' in selector) return getEffectLabel(selector.effectId)
  if ('effectIds' in selector) {
    return [...new Set(selector.effectIds)].map((id) => getEffectLabel(id)).join(' 或 ')
  }
  const family = gameRules.verifiedStackGroups.find(
    (group) => group.polarity === selector.polarity && group.stackGroup === selector.stackGroup,
  )
  const name = family?.localizations['zh-CN'] ?? family?.localizations.en ?? selector.stackGroup
  return selector.tiers ? name + ' · 等级 ' + selector.tiers.join('、') : name
}
export const relicLabel = (relic: Relic) =>
  gameRules.relicIdentities.has(relic.itemId)
    ? getRelicLabel(relic)
    : kinds[relic.kind] + '遗物 #' + relic.itemId
export const effectStatuses: Record<EffectOccurrenceEvaluation['status'], string> = {
  effective: '已验证生效',
  'inapplicable-hero': '不适用于当前角色',
  'condition-unmet': '条件未触发',
  'stack-limit': '叠加受限',
  'unknown-definition': '生效规则待确认',
  'unknown-rule': '叠加规则待确认',
  'unknown-context': '触发条件待确认',
  'uncertain-stack': '存在叠加冲突',
}
