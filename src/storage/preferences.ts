import type { Build } from '@/domain/build/types'
import type { EffectFilter, InventoryFilter } from '@/domain/inventory/filter'

export interface Draft extends Build {
  id: string
  name: string
  locks?: number[]
  conditions?: Record<string, boolean>
}
export interface FilterTemplate {
  id: string
  name: string
  filter: InventoryFilter
}
interface Preferences {
  drafts: Draft[]
  filters: FilterTemplate[]
}
const storageKey = 'nightreign.planner.v1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function isDraft(value: unknown): value is Draft {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.sourceSaveFingerprint === 'string' &&
    typeof value.slotId === 'string' &&
    Number.isSafeInteger(value.heroId) &&
    Number.isSafeInteger(value.vesselId) &&
    (value.mode === 'normal' || value.mode === 'deep') &&
    Array.isArray(value.orderedSlotAssignments) &&
    value.orderedSlotAssignments.length <= 6 &&
    value.orderedSlotAssignments.every((item) => item === null || typeof item === 'string') &&
    (value.locks === undefined ||
      (Array.isArray(value.locks) &&
        value.locks.every((index) => Number.isSafeInteger(index) && index >= 0 && index < 6))) &&
    (value.conditions === undefined ||
      (isRecord(value.conditions) &&
        Object.values(value.conditions).every((item) => typeof item === 'boolean')))
  )
}
function isEffectFilter(value: unknown): value is EffectFilter {
  return (
    isRecord(value) &&
    (value.match === 'any' || value.match === 'all') &&
    Array.isArray(value.include) &&
    value.include.every(Number.isSafeInteger) &&
    Array.isArray(value.exclude) &&
    value.exclude.every(Number.isSafeInteger) &&
    (value.minTier === undefined || Number.isSafeInteger(value.minTier)) &&
    (value.maxTier === undefined || Number.isSafeInteger(value.maxTier))
  )
}
function isFilterTemplate(value: unknown): value is FilterTemplate {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    !isRecord(value.filter)
  )
    return false
  const {
    query,
    order,
    positive,
    negative,
    color,
    colors,
    kind,
    quality,
    favorite,
    referenced,
    heroId,
  } = value.filter
  const validColor = (c: unknown) =>
    ['red', 'green', 'yellow', 'blue', 'unknown'].includes(String(c))
  return (
    typeof query === 'string' &&
    ['matches', 'effects', 'favorite', 'curses', 'acquired'].includes(String(order)) &&
    isEffectFilter(positive) &&
    isEffectFilter(negative) &&
    (color === undefined || validColor(color)) &&
    (colors === undefined || (Array.isArray(colors) && colors.every(validColor))) &&
    (kind === undefined || ['normal', 'deep', 'unknown'].includes(String(kind))) &&
    (quality === undefined ||
      ['delicate', 'polished', 'grand', 'unknown'].includes(String(quality))) &&
    (favorite === undefined || typeof favorite === 'boolean') &&
    (referenced === undefined || typeof referenced === 'boolean') &&
    (heroId === undefined || Number.isSafeInteger(heroId))
  )
}
export function readPreferences(): Preferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (isRecord(stored)) {
      return {
        drafts: Array.isArray(stored.drafts) ? stored.drafts.filter(isDraft) : [],
        filters: Array.isArray(stored.filters) ? stored.filters.filter(isFilterTemplate) : [],
      }
    }
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
  return { drafts: [], filters: [] }
}
export function savePreferences(value: Preferences) {
  if (value.drafts.length || value.filters.length)
    localStorage.setItem(storageKey, JSON.stringify(value))
  else localStorage.removeItem(storageKey)
}
