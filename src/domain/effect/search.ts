import type { Relic } from '../relic/types'

export function normalizeSearchText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
}

export function searchWords(query: string) {
  return query.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean)
}

/** Terms are normalized labels and, for an effect, its #ID. */
export function matchesSearchWords(terms: readonly string[], words: readonly string[]) {
  return words.every((word) =>
    terms.some((term) =>
      word.startsWith('#')
        ? term.startsWith('#') && term.slice(1).includes(word.slice(1))
        : term.includes(word),
    ),
  )
}

export function relicEffectOptions(relics: readonly Relic[]) {
  return {
    positive: [...new Set(relics.flatMap((relic) => relic.positiveEffects))].sort((a, b) => a - b),
    negative: [...new Set(relics.flatMap((relic) => relic.negativeEffects))].sort((a, b) => a - b),
  }
}
