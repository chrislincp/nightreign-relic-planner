import type { EffectDefinition, EffectPolarity, EvaluationContext } from '../effect/types'
import type { Relic } from '../relic/types'
import { compareId } from './top-k'

export interface FirstOrderOccurrence {
  readonly effectId: number
  readonly group: string
  readonly polarity: EffectPolarity
  readonly active: boolean
}

const noOccurrences: readonly FirstOrderOccurrence[] = []

export function firstOrderMembers(
  definitions: ReadonlyMap<number, EffectDefinition>,
  { heroId, conditions }: EvaluationContext,
): ReadonlyMap<number, FirstOrderOccurrence> {
  const possible = new Map<number, FirstOrderOccurrence>()
  const firstMembersByGroup = new Map<string, number>()
  for (const definition of definitions.values()) {
    const { effectId, stackGroup, stackRule, polarity, confidence, applicableHeroes } = definition
    // Preserve declared first outcomes even when a mixed group or provisional
    // evidence causes strict effective counts to be uncertain.
    if (stackGroup === undefined || stackRule !== 'first' || confidence === 'unknown') continue
    if (
      applicableHeroes !== undefined &&
      applicableHeroes !== 'any' &&
      heroId !== undefined &&
      !applicableHeroes.includes(heroId)
    )
      continue
    if (definition.conditions.some((condition) => conditions?.[condition] === false)) continue
    const group = `${polarity}:${stackGroup}`
    const active =
      (applicableHeroes === 'any' || (applicableHeroes !== undefined && heroId !== undefined)) &&
      definition.conditions.every((condition) => conditions?.[condition] === true)
    firstMembersByGroup.set(group, (firstMembersByGroup.get(group) ?? 0) + 1)
    possible.set(effectId, { effectId, group, polarity, active })
  }
  for (const [effectId, { group }] of possible) {
    // A group needs distinct IDs to produce different winning effects.
    if ((firstMembersByGroup.get(group) ?? 0) < 2) possible.delete(effectId)
  }
  return possible
}

export function firstOrderOccurrences(
  relic: Relic,
  members: ReadonlyMap<number, FirstOrderOccurrence>,
): readonly FirstOrderOccurrence[] {
  if (members.size === 0) return noOccurrences
  const occurrences: FirstOrderOccurrence[] = []
  collect(relic.positiveEffects, 'positive')
  collect(relic.negativeEffects, 'negative')
  return occurrences.length ? occurrences : noOccurrences

  function collect(effectIds: readonly number[], polarity: EffectPolarity) {
    for (const effectId of effectIds) {
      const member = members.get(effectId)
      if (member?.polarity === polarity) occurrences.push(member)
    }
  }
}

export function canSwapFirstOrder(
  left: readonly FirstOrderOccurrence[],
  right: readonly FirstOrderOccurrence[],
  adjacent: boolean,
): boolean {
  if (left.length === 0 && right.length === 0) return true
  // Adjacent relics can commute when they contribute to different groups. For a
  // wider swap either relic could pass a relevant effect in an intervening slot.
  return adjacent && !left.some(({ group }) => right.some((entry) => entry.group === group))
}

export function firstOrderPrecedence(
  occurrencesBySlot: readonly (readonly FirstOrderOccurrence[])[],
): readonly (readonly [string, readonly number[]])[] {
  const groups = new Map<string, { winners: Set<number>; decided: boolean }>()
  for (const occurrences of occurrencesBySlot) {
    for (const occurrence of occurrences) {
      let outcome = groups.get(occurrence.group)
      if (!outcome) {
        outcome = { winners: new Set(), decided: false }
        groups.set(occurrence.group, outcome)
      }
      if (outcome.decided) continue
      // In unknown context, preserve the distinct possible winners in order.
      // Later effects cannot win once an active effect is reached.
      outcome.winners.add(occurrence.effectId)
      outcome.decided = occurrence.active
    }
  }
  return [...groups.entries()]
    .sort(([left], [right]) => compareId(left, right))
    .map(([group, { winners }]) => [group, [...winners]] as const)
}
