import { gameRules } from '../effect/catalog'
import type { Relic } from './types'

type RelicNameFields = Pick<Relic, 'itemId' | 'color' | 'kind' | 'quality' | 'source'>
type Language = 'zh-CN' | 'en'

const relicSearchAliases: Readonly<Record<number, readonly string[]>> = {
  2070: ['安定者的遗物', '平衡者纪念遗物'],
  2071: ['安定者的遗物', '红色平衡纪念遗物'],
}

const descriptions = {
  'zh-CN': {
    color: { red: '红色', blue: '蓝色', yellow: '黄色', green: '绿色', unknown: '颜色未知' },
    kind: { normal: '普通遗物', deep: '深夜遗物', unknown: '类型未知的遗物' },
    quality: { delicate: '细小', polished: '打磨', grand: '宏伟', unknown: '品质未知' },
    source: { fixed: '固定模板', random: '随机模板' },
  },
  en: {
    color: { red: 'Red', blue: 'Blue', yellow: 'Yellow', green: 'Green', unknown: 'Unknown color' },
    kind: { normal: 'Normal relic', deep: 'Deep relic', unknown: 'Unknown relic' },
    quality: {
      delicate: 'Delicate',
      polished: 'Polished',
      grand: 'Grand',
      unknown: 'Unknown quality',
    },
    source: { fixed: 'Fixed template', random: 'Random template' },
  },
} as const

function describeRelic(relic: RelicNameFields, language: Language): string {
  const terms = descriptions[language]
  const separators = language === 'zh-CN' ? '' : ' '
  const color = relic.color === 'unknown' ? '' : terms.color[relic.color]
  const quality = relic.quality === 'unknown' ? '' : terms.quality[relic.quality]
  const name = [color, quality, terms.kind[relic.kind]].filter(Boolean).join(separators)
  return relic.source === undefined ? name : `${name} · ${terms.source[relic.source]}`
}

export function getRelicLabel(relic: RelicNameFields, language: Language = 'zh-CN'): string {
  const identity = gameRules.relicIdentities.get(relic.itemId)?.[language]
  return `${identity ?? describeRelic(relic, language)} #${relic.itemId}`
}

export function getRelicSearchNames(relic: RelicNameFields): readonly string[] {
  const { itemId, color, quality, kind, source } = relic
  const identity = gameRules.relicIdentities.get(itemId)
  return [
    ...(relicSearchAliases[itemId] ?? []),
    ...new Set(
      (['zh-CN', 'en'] as const).flatMap((language) => {
        const terms = descriptions[language]
        return [
          getRelicLabel(relic, language),
          describeRelic(relic, language),
          terms.kind[kind],
          terms.color[color],
          terms.quality[quality],
          ...(source ? [terms.source[source]] : []),
          ...(identity?.[language] ? [identity[language]] : []),
        ]
      }),
    ),
  ]
}
