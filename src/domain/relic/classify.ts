import exceptions from '../../../data/relic-exceptions-1.03.5.json'
import type { RelicClassification } from './types'

const COLORS = ['red', 'blue', 'yellow', 'green'] as const
const QUALITIES = ['delicate', 'polished', 'grand'] as const
const UNKNOWN_RELIC: RelicClassification = { kind: 'unknown', color: 'unknown', quality: 'unknown' }

const fixedRelics = new Map(
  exceptions.flatMap(({ color, quality, itemIds }) => {
    const confirmedColor = COLORS.find((entry) => entry === color)
    const confirmedQuality = QUALITIES.find((entry) => entry === quality)
    if (!confirmedColor) throw new TypeError('Invalid relic color in versioned exception data')
    const classification: RelicClassification = {
      kind: 'normal',
      color: confirmedColor,
      quality: confirmedQuality ?? 'unknown',
      source: 'fixed',
    }
    return itemIds.map((itemId) => [itemId, classification] as const)
  }),
)

function classifyBlock(itemId: number, start: number, kind: 'normal' | 'deep') {
  const offset = itemId - start
  if (offset < 0 || offset >= 36) return
  const color = COLORS[Math.floor(offset / 9)]
  const quality = QUALITIES[offset % 3]
  if (color && quality) return { kind, color, quality }
}

/**
 * Recognize the regular ID blocks published for the target regulation.
 * An inventory record still supplies instance identity and its actual rolls.
 */
export function classifyRelic(itemId: number): RelicClassification {
  if (!Number.isSafeInteger(itemId)) return UNKNOWN_RELIC

  for (const start of [100, 200, 20_000]) {
    const classification = classifyBlock(itemId, start, 'normal')
    if (classification)
      return start === 20_000 ? classification : { ...classification, source: 'random' }
  }
  const deepBlock = classifyBlock(itemId, 30_000, 'deep')
  if (deepBlock) return deepBlock
  const fixed = fixedRelics.get(itemId)
  if (fixed) return fixed

  const prefix = Math.floor(itemId / 10_000)
  const series = Math.floor(itemId / 1_000) % 10
  const color = COLORS[Math.floor(itemId / 100) % 10]
  const variant = Math.floor(itemId / 10) % 10
  const quality = QUALITIES[itemId % 10]
  if (!color || !quality || variant > 2) return UNKNOWN_RELIC

  if (prefix === 100) return { kind: 'normal', color, quality, source: 'random' }
  const minimumRank = [0, 1, 2, 0][series]
  if (
    (prefix === 200 || prefix === 201) &&
    minimumRank !== undefined &&
    itemId % 10 >= minimumRank
  ) {
    return { kind: 'deep', color, quality, source: 'random' }
  }
  return UNKNOWN_RELIC
}
