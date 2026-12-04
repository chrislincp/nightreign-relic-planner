import { gameRules, getEffectSearchTerms } from '../effect/catalog'
import { matchesSearchWords, normalizeSearchText, searchWords } from '../effect/search'
import type { EffectDefinition, EffectStackRule } from '../effect/types'

export type StackRuleFilter =
  'all' | Extract<EffectStackRule, 'additive' | 'capped' | 'capped-per-tier' | 'first'>

const effects = [...gameRules.effects.values()]
const hpSources = new Map([
  [6_610_400, '深夜随机池'],
  [7_000_090, '夜王固定池'],
])

export function stackingSource(id: number): string | undefined {
  return hpSources.get(id)
}

const searchEntries = effects.map((definition) => ({
  definition,
  terms: [
    '#' + definition.effectId,
    ...getEffectSearchTerms(definition.effectId),
    stackingSource(definition.effectId) ?? '',
  ].map(normalizeSearchText),
}))

export function filterStackEffects(query: string, rule: StackRuleFilter = 'all') {
  const words = searchWords(query)
  return searchEntries
    .filter(
      ({ definition, terms }) =>
        (rule === 'all' || definition.stackRule === rule) && matchesSearchWords(terms, words),
    )
    .map(({ definition }) => definition)
}

export function relatedStackEffects({ effectId, polarity, stackGroup }: EffectDefinition) {
  return effects.filter(
    (candidate) =>
      candidate.effectId !== effectId &&
      candidate.polarity === polarity &&
      ((stackGroup !== undefined && candidate.stackGroup === stackGroup) ||
        (hpSources.has(effectId) && hpSources.has(candidate.effectId))),
  )
}
