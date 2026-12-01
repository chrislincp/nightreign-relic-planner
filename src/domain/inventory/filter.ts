import { getEffectSearchTerms } from '../effect/catalog'
import type { EffectDefinition } from '../effect/types'
import type { Relic } from '../relic/types'
import { checkSlotEligibility } from '../vessel/eligibility'
import type { VesselSlot } from '../vessel/types'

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
  quality?: Relic['quality']
  favorite?: boolean
  referenced?: boolean
  heroId?: number
  positive: EffectFilter
  negative: EffectFilter
  order: 'matches' | 'effects' | 'acquired'
}

export function emptyFilter(): InventoryFilter {
  const group = (): EffectFilter => ({ include: [], exclude: [], match: 'all' })
  return { query: '', positive: group(), negative: group(), order: 'matches' }
}

interface FilterContext {
  definitions: ReadonlyMap<number, EffectDefinition>
  referenced: ReadonlySet<string>
  names?: ReadonlyMap<number, readonly string[]>
  target?: { slot: VesselSlot; saveSlotId: string; used: ReadonlySet<string> }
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

function searchableText(text: string): string {
  return text.toLowerCase().replace(/[\r\n]+/g, '')
}

export function filterInventory(
  relics: readonly Relic[],
  filter: InventoryFilter,
  context: FilterContext,
) {
  const { definitions, referenced, target } = context
  const query = searchableText(filter.query.trim())
  const selected = relics.flatMap((relic, index) => {
    if (
      (filter.color && relic.color !== filter.color) ||
      (filter.kind && relic.kind !== filter.kind) ||
      (filter.quality && relic.quality !== filter.quality) ||
      (filter.favorite !== undefined && relic.favorite !== filter.favorite) ||
      (filter.referenced !== undefined &&
        referenced.has(relic.stableInstanceId) !== filter.referenced)
    )
      return []
    if (
      target &&
      checkSlotEligibility(relic, target.slot, target.saveSlotId, target.used) !== 'eligible'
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
    if (query) {
      const terms = [
        String(relic.itemId),
        ...(context.names?.get(relic.itemId) ?? []),
        ...effects.flatMap((id) => {
          const labels = definitions.get(id)?.localizations
          return [`#${id}`, ...(labels ? Object.values(labels) : getEffectSearchTerms(id))]
        }),
      ]
      if (!terms.some((term) => searchableText(term).includes(query))) return []
    }
    const rank =
      filter.order === 'effects'
        ? effects.length
        : filter.order === 'acquired'
          ? (relic.acquisitionId ?? -Infinity)
          : filter.positive.include.filter((id) => relic.positiveEffects.includes(id)).length +
            filter.negative.include.filter((id) => relic.negativeEffects.includes(id)).length
    return [{ relic, rank, index }]
  })
  return selected.sort((a, b) => b.rank - a.rank || a.index - b.index).map((row) => row.relic)
}
