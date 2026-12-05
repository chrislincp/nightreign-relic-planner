import bossReferenceJson from '../../../data/boss-reference-1.03.5.json'
import { gameRules } from '../effect/catalog'
import { matchesSearchWords, normalizeSearchText, searchWords } from '../effect/search'

export type DamageAttribute =
  'standard' | 'slash' | 'strike' | 'pierce' | 'magic' | 'fire' | 'lightning' | 'holy'

export type StatusAttribute = 'poison' | 'rot' | 'bleed' | 'frost' | 'sleep' | 'madness'
export type BossAttribute = DamageAttribute | StatusAttribute
export type BossCategory = 'nightlord' | 'night1' | 'night2' | 'field'
export type BossCategoryFilter = 'all' | BossCategory | 'night-and-field'

export interface ReferenceSource {
  readonly name: string
  readonly url: string
  readonly revision: string
}

export interface BossReference {
  readonly id: string
  readonly name: string
  readonly englishName: string
  readonly subtitle?: string
  readonly aliases: readonly string[]
  readonly categories: readonly BossCategory[]
  readonly dlc: boolean
  readonly precision: 'npcparam-verified' | 'community-summary'
  /** Damage received relative to 100% baseline. */
  readonly affinities: Readonly<Partial<Record<DamageAttribute, number>>>
  readonly statuses: Readonly<Partial<Record<StatusAttribute, number | 'immune'>>>
  readonly weaknesses: readonly string[]
  readonly resistances: readonly string[]
  readonly mechanic: string
  readonly recommendedEffectIds: readonly number[]
  readonly recommendedAttributes: readonly BossAttribute[]
  readonly avoidAttributes: readonly BossAttribute[]
  readonly sourceIds: readonly string[]
}

export interface BossReferenceDataset {
  readonly version: string
  readonly sources: readonly (ReferenceSource & { readonly id: string })[]
  readonly bosses: readonly BossReference[]
}

// update-data --check validates enum values and source links in the versioned data.
export const bossReferences = bossReferenceJson as BossReferenceDataset
const bossesById = new Map(bossReferences.bosses.map((boss) => [boss.id, boss]))
const bossSearchEntries = bossReferences.bosses.map((boss) => ({
  boss,
  terms: [boss.name, boss.englishName, boss.subtitle ?? '', ...boss.aliases].map(
    normalizeSearchText,
  ),
}))

export function findBoss(id: string): BossReference | undefined {
  return bossesById.get(id)
}

export function filterBosses(query: string, category: BossCategoryFilter = 'all') {
  const words = searchWords(query)
  return bossSearchEntries
    .filter(({ boss, terms }) => {
      const inCategory =
        category === 'all' ||
        (category === 'night-and-field'
          ? boss.categories.some((group) => group !== 'nightlord')
          : boss.categories.includes(category))
      return inCategory && matchesSearchWords(terms, words)
    })
    .map(({ boss }) => boss)
}

export function getBossTargetEffectIds(boss: BossReference): readonly number[] {
  return [...new Set(boss.recommendedEffectIds)].filter(
    (id) => gameRules.effects.get(id)?.polarity === 'positive',
  )
}
