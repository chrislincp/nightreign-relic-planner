import { getRelicSearchNames } from '@/domain/relic/names'
import type { Relic } from '@/domain/relic/types'

export function indexRelicNames(relics: readonly Relic[]): ReadonlyMap<number, readonly string[]> {
  const names = new Map<number, readonly string[]>()
  for (const relic of relics) {
    if (!names.has(relic.itemId)) names.set(relic.itemId, getRelicSearchNames(relic))
  }
  return names
}
