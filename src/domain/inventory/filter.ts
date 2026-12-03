import { getEffectSearchTerms } from '../effect/catalog'
import { matchesSearchWords, normalizeSearchText, searchWords } from '../effect/search'
import type { EffectDefinition } from '../effect/types'
import type { Relic } from '../relic/types'

export interface EffectFilter {
  include: readonly number[]
  exclude: readonly number[]
  match: 'all' | 'any'
  minTier?: number
  maxTier?: number
}

export interface InventoryFilter {
  query: string
  kind?: Relic['kind']
  color?: Relic['color']
  colors?: readonly Relic['color'][]
  quality?: Relic['quality']
  favorite?: boolean
  referenced?: boolean
  heroId?: number
  positive: EffectFilter
  negative: EffectFilter
  order: 'matches' | 'effects' | 'favorite' | 'curses' | 'acquired'
}

export function emptyFilter(): InventoryFilter {
  const group = (): EffectFilter => ({ include: [], exclude: [], match: 'all' })
  return { query: '', positive: group(), negative: group(), order: 'matches' }
}

interface FilterContext {
  definitions: ReadonlyMap<number, EffectDefinition>
  referenced: ReadonlySet<string>
  names?: ReadonlyMap<number, readonly string[]>
}

function matchesGroup(
  ids: readonly number[],
  group: EffectFilter,
  definitions: FilterContext['definitions'],
) {
  if (group.exclude.some((id) => ids.includes(id))) return false
  const withTier = group.minTier !== undefined || group.maxTier !== undefined
  const eligible = withTier
    ? ids.filter((id) => {
        const tier = definitions.get(id)?.tier
        return (
          tier !== undefined &&
          tier >= (group.minTier ?? -Infinity) &&
          tier <= (group.maxTier ?? Infinity)
        )
      })
    : ids
  if (withTier && !eligible.length) return false
  if (!group.include.length) return true
  const has = (id: number) => eligible.includes(id)
  return group.match === 'all' ? group.include.every(has) : group.include.some(has)
}

export function filterInventory(
  relics: readonly Relic[],
  filter: InventoryFilter,
  context: FilterContext,
) {
  const { definitions, referenced } = context
  const words = searchWords(filter.query)
  const effectMatches = new Map<number, boolean>()
  function matchesEffect(id: number) {
    const cached = effectMatches.get(id)
    if (cached !== undefined) return cached
    const labels = definitions.get(id)?.localizations
    const terms = [`#${id}`, ...(labels ? Object.values(labels) : getEffectSearchTerms(id))]
    const matches = matchesSearchWords(terms.map(normalizeSearchText), words)
    effectMatches.set(id, matches)
    return matches
  }
  const activeColors = filter.colors?.length ? filter.colors : filter.color ? [filter.color] : []
  const selected = relics.flatMap((relic, index) => {
    if (
      (activeColors.length > 0 && !activeColors.includes(relic.color)) ||
      (filter.kind && relic.kind !== filter.kind) ||
      (filter.quality && relic.quality !== filter.quality) ||
      (filter.favorite !== undefined && relic.favorite !== filter.favorite) ||
      (filter.referenced !== undefined &&
        referenced.has(relic.stableInstanceId) !== filter.referenced)
    )
      return []
    if (
      !matchesGroup(relic.positiveEffects, filter.positive, definitions) ||
      !matchesGroup(relic.negativeEffects, filter.negative, definitions)
    )
      return []
    const effects = [...relic.positiveEffects, ...relic.negativeEffects]
    if (
      filter.heroId !== undefined &&
      !effects.some((id) => {
        const heroes = definitions.get(id)?.applicableHeroes
        return heroes === 'any' || heroes?.includes(filter.heroId!)
      })
    )
      return []
    if (words.length && !effects.some(matchesEffect)) {
      const names = [String(relic.itemId), ...(context.names?.get(relic.itemId) ?? [])]
      if (!matchesSearchWords(names.map(normalizeSearchText), words)) return []
    }
    const rank =
      filter.order === 'effects'
        ? effects.length
        : filter.order === 'favorite'
          ? (relic.favorite ? 1000 : 0) + relic.positiveEffects.length
          : filter.order === 'curses'
            ? -relic.negativeEffects.length * 100 + relic.positiveEffects.length
            : filter.order === 'acquired'
              ? (relic.acquisitionId ?? -Infinity)
              : filter.positive.include.filter((id) => relic.positiveEffects.includes(id)).length +
                filter.negative.include.filter((id) => relic.negativeEffects.includes(id)).length
    return [{ relic, rank, index }]
  })
  return selected.sort((a, b) => b.rank - a.rank || a.index - b.index).map((row) => row.relic)
}
