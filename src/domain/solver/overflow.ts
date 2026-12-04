import type { EffectDefinition, EffectPolarity, EvaluationContext } from '../effect/types'
import type { Relic } from '../relic/types'

export interface OverflowOccurrence {
  readonly group: string
  readonly definition: EffectDefinition
  readonly active: boolean
  readonly capacity?: number
  readonly stableBucket?: number
}

const noOccurrences: readonly OverflowOccurrence[] = []

function stackingCapacity({ confidence, stackRule, cap, tier }: EffectDefinition) {
  if (confidence === 'unknown') return undefined
  if (stackRule === 'first') return cap === undefined || cap === 1 ? 1 : undefined
  if (stackRule !== 'capped' && stackRule !== 'capped-per-tier') return undefined
  if (
    stackRule === 'capped-per-tier' &&
    (tier === undefined || !Number.isSafeInteger(tier) || tier < 0)
  )
    return undefined
  return cap !== undefined && Number.isSafeInteger(cap) && cap > 0 ? cap : undefined
}

function agrees(left: OverflowOccurrence, right: OverflowOccurrence) {
  return (
    left.capacity === right.capacity && left.definition.stackRule === right.definition.stackRule
  )
}

function tierBucket({ definition }: OverflowOccurrence) {
  return definition.stackRule === 'capped-per-tier' ? definition.tier : undefined
}

export function compileStackingOverflow(
  definitions: ReadonlyMap<number, EffectDefinition>,
  { heroId, conditions }: EvaluationContext,
) {
  const groups = new Map<string, OverflowOccurrence[]>()
  for (const definition of definitions.values()) {
    const {
      applicableHeroes,
      conditions: requiredConditions,
      effectId,
      polarity,
      stackGroup,
    } = definition
    if (
      (applicableHeroes !== undefined &&
        applicableHeroes !== 'any' &&
        heroId !== undefined &&
        !applicableHeroes.includes(heroId)) ||
      requiredConditions.some((condition) => conditions?.[condition] === false)
    )
      continue

    const group =
      stackGroup === undefined
        ? `${polarity}:effect:${effectId}`
        : `${polarity}:group:${stackGroup}`
    const member = {
      group,
      definition,
      active:
        (applicableHeroes === 'any' || (applicableHeroes !== undefined && heroId !== undefined)) &&
        requiredConditions.every((condition) => conditions?.[condition] === true),
      capacity: stackingCapacity(definition),
    }
    const members = groups.get(group)
    if (members) members.push(member)
    else groups.set(group, [member])
  }

  const byEffectId = new Map<number, OverflowOccurrence>()
  const stableCapacities: number[] = []
  for (const group of groups.values()) {
    if (!group.some(({ active, capacity }) => active && capacity !== undefined)) continue

    // A later slot can add a conflicting rule to an ambiguous group. Only use
    // groups with consistent possible members for a monotone prefix bound.
    const first = group[0]
    const capacity = first.capacity
    if (capacity === undefined || !group.every((member) => agrees(first, member))) {
      for (const member of group) byEffectId.set(member.definition.effectId, member)
      continue
    }

    const bucketIndices = new Map<number | undefined, number>()
    for (const member of group) {
      const tier = tierBucket(member)
      let stableBucket = bucketIndices.get(tier)
      if (stableBucket === undefined) {
        stableBucket = stableCapacities.length
        stableCapacities.push(capacity)
        bucketIndices.set(tier, stableBucket)
      }
      byEffectId.set(member.definition.effectId, { ...member, stableBucket })
    }
  }
  return { byEffectId, stableCapacities }
}

export function collectOverflowOccurrences(
  relic: Relic,
  byEffectId: ReadonlyMap<number, OverflowOccurrence>,
): readonly OverflowOccurrence[] {
  if (!byEffectId.size) return noOccurrences
  const occurrences: OverflowOccurrence[] = []
  collect(relic.positiveEffects, 'positive')
  collect(relic.negativeEffects, 'negative')
  return occurrences.length ? occurrences : noOccurrences

  function collect(effectIds: readonly number[], polarity: EffectPolarity) {
    for (const id of effectIds) {
      const member = byEffectId.get(id)
      if (member?.definition.polarity === polarity) occurrences.push(member)
    }
  }
}

export function countStackingOverflow(
  occurrences: readonly OverflowOccurrence[],
  stableCounted: boolean,
) {
  const groups = new Map<string, OverflowOccurrence[]>()
  for (const member of occurrences) {
    if (stableCounted && member.stableBucket !== undefined) continue
    const group = groups.get(member.group)
    if (group) group.push(member)
    else groups.set(member.group, [member])
  }

  let total = 0
  for (const group of groups.values()) {
    const first = group[0]
    const capacity = first.capacity
    if (capacity === undefined || !group.every((member) => agrees(first, member))) continue

    const counts = new Map<number | undefined, number>()
    for (const member of group) {
      if (!member.active) continue
      const tier = tierBucket(member)
      const count = (counts.get(tier) ?? 0) + 1
      counts.set(tier, count)
      if (count > capacity) total++
    }
  }
  return total
}
