import patternsJson from '../../../data/nightlord-patterns-1.03.5.json'
import {
  bossReferences,
  type BossAttribute,
  type BossReference,
  type ReferenceSource,
} from './boss-reference'

export interface NightlordPatternDataset {
  readonly version: string
  readonly coverage: 'base-320' | 'full-520'
  readonly sources: readonly ReferenceSource[]
  readonly nightlords: readonly string[]
  readonly shiftingEarths: readonly string[]
  readonly night1Bosses: readonly string[]
  readonly night2Bosses: readonly string[]
  readonly specialEvents: readonly string[]
  readonly labels: {
    readonly shiftingEarths: Readonly<Record<string, string>>
    readonly specialEvents: Readonly<Record<string, string>>
  }
  readonly dlcPoolRules: Readonly<
    Record<string, { readonly night1: readonly string[]; readonly night2: readonly string[] }>
  >
  /** Additional bosses encountered in the same pattern, indexed by compact row. */
  readonly extraBossesByRow?: Readonly<Record<string, readonly [number | null, number | null]>>
  /** Nightlord, terrain, Night 1, Night 2, event, count, DLC deep-only flag. */
  readonly rows: readonly (readonly [number, number, number, number, number, number, 0 | 1])[]
}

export interface NightlordFilters {
  readonly shiftingEarth?: string
  readonly night1?: string
  readonly night2?: string
  readonly specialEvent?: string
  readonly includeExtraBosses?: boolean
}

interface PatternOption {
  readonly value: string
  readonly count: number
}

type FilterKey = (typeof filterKeys)[number]

export interface NightlordPrediction {
  readonly totalPatterns: number
  readonly matchedPatterns: number
  readonly candidates: readonly {
    readonly nightlordId: string
    readonly count: number
    /** Fraction of matched patterns, in [0, 1]. */
    readonly probability: number
  }[]
  readonly options: Readonly<Record<FilterKey, readonly PatternOption[]>>
  readonly mainBossOptions: Readonly<Record<'night1' | 'night2', readonly PatternOption[]>>
  readonly recommendedAttributes: readonly BossAttribute[]
  readonly avoidAttributes: readonly BossAttribute[]
}

// update-data --check verifies the compact row length, counts and index ranges.
export const nightlordPatterns = patternsJson as unknown as NightlordPatternDataset
const filterKeys = ['shiftingEarth', 'night1', 'night2', 'specialEvent'] as const

function commonAttributes(
  ids: readonly string[],
  bosses: readonly BossReference[],
  key: 'recommendedAttributes' | 'avoidAttributes',
): readonly BossAttribute[] {
  const summaries = ids.map((id) => bosses.find((boss) => boss.id === id)?.[key] ?? [])
  return (summaries[0] ?? []).filter((attribute) =>
    summaries.every((attributes) => attributes.includes(attribute)),
  )
}

export function predictNightlords(
  filters: NightlordFilters = {},
  dataset: NightlordPatternDataset = nightlordPatterns,
  bosses: readonly BossReference[] = bossReferences.bosses,
): NightlordPrediction {
  const values = {
    shiftingEarth: dataset.shiftingEarths,
    night1: dataset.night1Bosses,
    night2: dataset.night2Bosses,
    specialEvent: dataset.specialEvents,
  }
  const optionCounts = {
    shiftingEarth: new Map<number, number>(),
    night1: new Map<number, number>(),
    night2: new Map<number, number>(),
    specialEvent: new Map<number, number>(),
  }
  const mainBossCounts = { night1: new Map<number, number>(), night2: new Map<number, number>() }
  const nightlordCounts = new Map<number, number>()
  let totalPatterns = 0
  let matchedPatterns = 0

  for (const [rowIndex, row] of dataset.rows.entries()) {
    const [nightlord, terrain, night1, night2, event, count] = row
    totalPatterns += count
    const indices = [[terrain], [night1], [night2], [event]]
    if (filters.includeExtraBosses) {
      dataset.extraBossesByRow?.[rowIndex]?.forEach((boss, night) => {
        if (boss !== null && !indices[night + 1].includes(boss)) indices[night + 1].push(boss)
      })
    }
    const mismatches = filterKeys.flatMap((key, column) =>
      filters[key] && !indices[column].some((index) => values[key][index] === filters[key])
        ? [column]
        : [],
    )
    if (mismatches.length === 0) {
      nightlordCounts.set(nightlord, (nightlordCounts.get(nightlord) ?? 0) + count)
      matchedPatterns += count
    }
    // When changing a field only the other three fields constrain its choices.
    if (mismatches.length <= 1) {
      filterKeys.forEach((key, column) => {
        if (mismatches.length === 1 && mismatches[0] !== column) return
        const counts = optionCounts[key]
        if (key === 'night1' || key === 'night2') {
          const main = indices[column][0]
          const mainCounts = mainBossCounts[key]
          mainCounts.set(main, (mainCounts.get(main) ?? 0) + count)
        }
        for (const index of indices[column]) counts.set(index, (counts.get(index) ?? 0) + count)
      })
    }
  }

  const candidates = [...nightlordCounts]
    .sort(
      ([leftId, leftCount], [rightId, rightCount]) => rightCount - leftCount || leftId - rightId,
    )
    .map(([index, count]) => ({
      nightlordId: dataset.nightlords[index],
      count,
      probability: count / matchedPatterns,
    }))
  const candidateIds = candidates.map(({ nightlordId }) => nightlordId)
  function optionsFor(key: FilterKey, counts: ReadonlyMap<number, number>): PatternOption[] {
    return values[key].flatMap((value, index) => {
      const count = counts.get(index) ?? 0
      return count ? [{ value, count }] : []
    })
  }

  return {
    totalPatterns,
    matchedPatterns,
    candidates,
    options: {
      shiftingEarth: optionsFor('shiftingEarth', optionCounts.shiftingEarth),
      night1: optionsFor('night1', optionCounts.night1),
      night2: optionsFor('night2', optionCounts.night2),
      specialEvent: optionsFor('specialEvent', optionCounts.specialEvent),
    },
    mainBossOptions: {
      night1: optionsFor('night1', mainBossCounts.night1),
      night2: optionsFor('night2', mainBossCounts.night2),
    },
    recommendedAttributes: commonAttributes(candidateIds, bosses, 'recommendedAttributes'),
    avoidAttributes: commonAttributes(candidateIds, bosses, 'avoidAttributes'),
  }
}

/** Keep observed nights in chronological order when the player changes an earlier clue. */
export function updateNightlordFilters(
  filters: NightlordFilters,
  changes: Partial<NightlordFilters>,
  dataset: NightlordPatternDataset = nightlordPatterns,
): NightlordFilters {
  const next = { ...filters, ...changes }
  if (changes.includeExtraBosses === false && next.night1) {
    const { options } = predictNightlords({ ...next, night2: undefined }, dataset)
    if (!options.night1.some(({ value }) => value === next.night1)) delete next.night1
  }
  if (next.night2) {
    const { options } = predictNightlords(next, dataset)
    if (!options.night2.some(({ value }) => value === next.night2)) delete next.night2
  }
  return next
}
