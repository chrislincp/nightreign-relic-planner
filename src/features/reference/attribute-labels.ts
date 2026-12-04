import type {
  BossAttribute,
  DamageAttribute,
  StatusAttribute,
} from '@/domain/reference/boss-reference'

export const damageAttributes: Readonly<Record<DamageAttribute, string>> = {
  standard: '标准',
  slash: '斩击',
  strike: '打击',
  pierce: '突刺',
  magic: '魔力',
  fire: '火',
  lightning: '雷',
  holy: '圣',
}

export const statusAttributes: Readonly<Record<StatusAttribute, string>> = {
  poison: '中毒',
  rot: '腐败',
  bleed: '出血',
  frost: '冻伤',
  sleep: '催眠',
  madness: '发狂',
}

export const attributeLabels: Readonly<Record<BossAttribute, string>> = {
  ...damageAttributes,
  ...statusAttributes,
}
