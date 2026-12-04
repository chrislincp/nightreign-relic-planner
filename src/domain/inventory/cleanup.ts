import { gameRules } from '../effect/catalog'
import type { EffectDefinition } from '../effect/types'
import { classifyRelic } from '../relic/classify'
import { checkRelicLegality } from '../relic/legality'
import type { Relic } from '../relic/types'

interface CleanupOptions {
  readonly referencesKnown: boolean
  readonly protectedIds: ReadonlySet<string>
  readonly definitions?: ReadonlyMap<number, EffectDefinition>
}

interface CleanupEvidence {
  readonly additionalPositiveCount: number
  readonly higherTierCount: number
  readonly fewerNegativeCount: number
}

export interface CleanupCandidate {
  readonly relic: Relic
  readonly keeper: Relic
  readonly category: 'duplicate' | 'dominated'
  readonly evidence: CleanupEvidence
}

interface CleanupEntry {
  readonly relic: Relic
  readonly protection: number
  readonly tierSum: number
}

const unprotected = 4
const duplicateEvidence: CleanupEvidence = {
  additionalPositiveCount: 0,
  higherTierCount: 0,
  fewerNegativeCount: 0,
}

// Explicit scalar progression in the 1.03.5 effect catalog. The matching
// English labels, declared tier, and unconditional additive metadata support
// monotonic substitution for these exact IDs, including provisional entries.
const scalarAttackEffects = new Set([
  6_001_400,
  6_001_401,
  7_001_401,
  7_001_402, // Physical
  6_001_500,
  6_001_501,
  7_001_501,
  7_001_502, // Magic
  6_001_600,
  6_001_601,
  7_001_601,
  7_001_602, // Fire
  6_001_700,
  6_001_701,
  7_001_701,
  7_001_702, // Lightning
  6_001_800,
  6_001_801,
  7_001_801,
  7_001_802, // Holy
])

function tierOf(effect?: EffectDefinition) {
  const tier = effect?.tier
  return tier !== undefined && Number.isSafeInteger(tier) && tier > 0 ? tier : undefined
}

function compareAcquisitionOrder(a: Relic, b: Relic): number {
  return (
    (a.acquisitionId ?? Infinity) - (b.acquisitionId ?? Infinity) ||
    (a.stableInstanceId < b.stableInstanceId
      ? -1
      : a.stableInstanceId === b.stableInstanceId
        ? 0
        : 1)
  )
}

function multisetKey(ids: readonly number[]): string {
  return [...ids].sort((a, b) => a - b).join(',')
}

function isSubset(required: readonly number[], available: readonly number[]): boolean {
  const remaining = [...available]
  for (const id of required) {
    const index = remaining.indexOf(id)
    if (index === -1) return false
    remaining.splice(index, 1)
  }
  return true
}

function sameScope(a: EffectDefinition, b: EffectDefinition): boolean {
  const heroes = a.applicableHeroes
  const otherHeroes = b.applicableHeroes
  const sameHeroes =
    heroes === 'any' || otherHeroes === 'any'
      ? heroes === 'any' && otherHeroes === 'any'
      : heroes !== undefined &&
        otherHeroes !== undefined &&
        heroes.length === otherHeroes.length &&
        heroes.every((hero) => otherHeroes.includes(hero))
  return (
    sameHeroes &&
    a.conditions.length === b.conditions.length &&
    a.conditions.every((condition) => b.conditions.includes(condition))
  )
}

function tierImprovement(
  required: number,
  offered: number,
  definitions: ReadonlyMap<number, EffectDefinition>,
): number {
  if (required === offered) return 0
  const a = definitions.get(required)
  const b = definitions.get(offered)
  // A different tier can change which slot wins in limited stacking groups.
  // Keep cross-ID substitutions to supported additive effects with matching applicability.
  if (
    !a ||
    !b ||
    !(
      (a.confidence === 'verified' && b.confidence === 'verified') ||
      (a.confidence !== 'unknown' &&
        b.confidence !== 'unknown' &&
        scalarAttackEffects.has(required) &&
        scalarAttackEffects.has(offered) &&
        a.applicableHeroes === 'any' &&
        b.applicableHeroes === 'any' &&
        a.conditions.length === 0 &&
        b.conditions.length === 0)
    ) ||
    a.stackRule !== 'additive' ||
    b.stackRule !== 'additive' ||
    !a.stackGroup ||
    a.stackGroup !== b.stackGroup ||
    !sameScope(a, b)
  )
    return -1

  const aTier = tierOf(a)
  const bTier = tierOf(b)
  return aTier === undefined || bTier === undefined || bTier < aTier ? -1 : Number(bTier > aTier)
}

/** Return the largest number of upgraded slots in any complete one-to-one match. */
function matchPositives(
  required: readonly number[],
  offered: readonly number[],
  definitions: ReadonlyMap<number, EffectDefinition>,
  index = 0,
  used = 0,
): number {
  if (index === required.length) return 0
  let best = -1
  offered.forEach((id, slot) => {
    const bit = 1 << slot
    if (used & bit) return
    const gain = tierImprovement(required[index], id, definitions)
    if (gain < 0) return
    const rest = matchPositives(required, offered, definitions, index + 1, used | bit)
    if (rest >= 0) best = Math.max(best, gain + rest)
  })
  return best
}

function dominanceEvidence(
  relic: Relic,
  keeper: Relic,
  definitions: ReadonlyMap<number, EffectDefinition>,
): CleanupEvidence | undefined {
  const additionalPositiveCount = keeper.positiveEffects.length - relic.positiveEffects.length
  const fewerNegativeCount = relic.negativeEffects.length - keeper.negativeEffects.length
  if (
    additionalPositiveCount < 0 ||
    fewerNegativeCount < 0 ||
    !isSubset(keeper.negativeEffects, relic.negativeEffects)
  )
    return

  const higherTierCount = matchPositives(relic.positiveEffects, keeper.positiveEffects, definitions)
  if (higherTierCount < 0 || additionalPositiveCount + higherTierCount + fewerNegativeCount === 0)
    return

  return { additionalPositiveCount, higherTierCount, fewerNegativeCount }
}

function protectionRank(relic: Relic, protectedIds: ReadonlySet<string>, fixed: boolean) {
  if (protectedIds.has(relic.stableInstanceId)) return 0
  if (relic.favorite === true) return 1
  if (fixed || gameRules.relicIdentities.has(relic.itemId)) return 2
  if (relic.favorite === undefined) return 3
  return unprotected
}

export function findCleanupCandidates(
  relics: readonly Relic[],
  { referencesKnown, protectedIds, definitions = gameRules.effects }: CleanupOptions,
): readonly CleanupCandidate[] {
  if (!referencesKnown) return []
  const identityCounts = new Map<string, number>()
  for (const { stableInstanceId } of relics)
    identityCounts.set(stableInstanceId, (identityCounts.get(stableInstanceId) ?? 0) + 1)
  if ([...protectedIds].some((id) => identityCounts.get(id) !== 1)) return []

  const scopeGroups = new Map<string, Map<string, CleanupEntry[]>>()
  for (const relic of relics) {
    const { stableInstanceId, kind, color, itemId, positiveEffects, negativeEffects } = relic
    const classification = classifyRelic(itemId)
    if (
      identityCounts.get(stableInstanceId) !== 1 ||
      kind === 'unknown' ||
      color === 'unknown' ||
      kind !== classification.kind ||
      color !== classification.color ||
      classification.source === undefined ||
      positiveEffects.length === 0 ||
      positiveEffects.length > 3 ||
      negativeEffects.length > 3 ||
      positiveEffects.some((id) => definitions.get(id)?.polarity !== 'positive') ||
      negativeEffects.some((id) => definitions.get(id)?.polarity !== 'negative') ||
      (relic.effectSlots &&
        (relic.effectSlots.length !== 3 ||
          multisetKey(relic.effectSlots.flatMap((slot) => slot.positive ?? [])) !==
            multisetKey(positiveEffects) ||
          multisetKey(relic.effectSlots.flatMap((slot) => slot.negative ?? [])) !==
            multisetKey(negativeEffects))) ||
      !checkRelicLegality(relic).legal
    )
      continue

    const scope = JSON.stringify([relic.rawReference.slotId, kind, color])
    const exact = multisetKey(positiveEffects) + '|' + multisetKey(negativeEffects)
    let copies = scopeGroups.get(scope)
    if (!copies) {
      copies = new Map()
      scopeGroups.set(scope, copies)
    }
    const group = copies.get(exact) ?? []
    group.push({
      relic,
      protection: protectionRank(
        relic,
        protectedIds,
        classification.source === 'fixed' || relic.source === 'fixed',
      ),
      tierSum: positiveEffects.reduce((sum, id) => sum + (tierOf(definitions.get(id)) ?? 0), 0),
    })
    copies.set(exact, group)
  }

  const candidates: CleanupCandidate[] = []
  for (const copies of scopeGroups.values()) {
    const survivors: CleanupEntry[] = []
    const singles: CleanupEntry[] = []
    for (const group of copies.values()) {
      group.sort((a, b) => a.protection - b.protection || compareAcquisitionOrder(a.relic, b.relic))
      const [primary, ...others] = group
      if (others.length === 0 && primary.protection === unprotected) {
        singles.push(primary)
        continue
      }

      // Anchor a main piece for every exact group so no recommendation points to another candidate.
      survivors.push(primary)
      for (const { relic, protection } of others) {
        if (protection === unprotected)
          candidates.push({
            relic,
            keeper: primary.relic,
            category: 'duplicate',
            evidence: duplicateEvidence,
          })
      }
    }

    // Every strictly better single item precedes the item it could replace.
    singles.sort(
      (a, b) =>
        b.relic.positiveEffects.length - a.relic.positiveEffects.length ||
        a.relic.negativeEffects.length - b.relic.negativeEffects.length ||
        b.tierSum - a.tierSum ||
        compareAcquisitionOrder(a.relic, b.relic),
    )
    for (const entry of singles) {
      let replacement: CleanupCandidate | undefined
      for (const { relic: keeper } of survivors) {
        const evidence = dominanceEvidence(entry.relic, keeper, definitions)
        if (evidence) {
          replacement = { relic: entry.relic, keeper, category: 'dominated', evidence }
          break
        }
      }
      if (replacement) candidates.push(replacement)
      else survivors.push(entry)
    }
  }
  return candidates.sort((a, b) => compareAcquisitionOrder(a.relic, b.relic))
}
