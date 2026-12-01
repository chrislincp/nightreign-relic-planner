import type { Relic } from '../relic/types'
import type {
  EffectCount,
  EffectDefinition,
  EffectOccurrence,
  EffectOccurrenceEvaluation,
  EffectSelector,
  EvaluationContext,
} from './types'

interface Candidate extends EffectOccurrence {
  readonly occurrenceIndex: number
  readonly definition: EffectDefinition | undefined
  readonly status: 'eligible' | EffectOccurrenceEvaluation['status']
}

interface RuleBucket {
  readonly candidates: Candidate[]
}

export interface EffectEvaluation {
  readonly occurrences: readonly EffectOccurrenceEvaluation[]
  count(selector: EffectSelector): EffectCount
}

export function collectRelicEffects(relics: readonly Relic[]): EffectOccurrence[] {
  return relics.flatMap((relic) => [
    ...relic.positiveEffects.map((effectId) => ({ effectId, polarity: 'positive' as const })),
    ...relic.negativeEffects.map((effectId) => ({ effectId, polarity: 'negative' as const })),
  ])
}

function checkContext(
  definition: EffectDefinition | undefined,
  context: EvaluationContext,
): Candidate['status'] {
  if (!definition) return 'unknown-definition'
  const heroes = definition.applicableHeroes
  if (heroes !== undefined && heroes !== 'any' && context.heroId !== undefined) {
    if (!heroes.includes(context.heroId)) return 'inapplicable-hero'
  }
  if (definition.conditions.some((condition) => context.conditions?.[condition] === false)) {
    return 'condition-unmet'
  }
  if (definition.confidence !== 'verified' || definition.stackRule === 'unknown') {
    return 'unknown-rule'
  }
  if (
    heroes === undefined ||
    (heroes !== 'any' && context.heroId === undefined) ||
    definition.conditions.some((condition) => context.conditions?.[condition] !== true)
  ) {
    return 'unknown-context'
  }
  return 'eligible'
}

function candidateIsPossible(candidate: Candidate): boolean {
  return candidate.status !== 'inapplicable-hero' && candidate.status !== 'condition-unmet'
}

function matches(candidate: Candidate, selector: EffectSelector): boolean {
  if (candidate.polarity !== selector.polarity) return false
  if ('effectId' in selector) return candidate.effectId === selector.effectId
  if ('effectIds' in selector) return selector.effectIds.includes(candidate.effectId)
  const definition = candidate.definition
  if (definition?.stackGroup !== selector.stackGroup) return false
  if (selector.tiers === undefined) return true
  return definition.tier !== undefined && selector.tiers.includes(definition.tier)
}

function countCapped(
  possible: readonly Candidate[],
  includes: (candidate: Candidate) => boolean,
  cap: number,
): Omit<EffectCount, 'raw'> {
  const selected = possible.filter(includes)
  const eligibleSelected = selected.filter((candidate) => candidate.status === 'eligible')
  const possibleOther = possible.length - selected.length
  return {
    effective: Math.min(eligibleSelected.length, Math.max(0, cap - possibleOther)),
    possibleEffective: Math.min(cap, selected.length),
  }
}

function evaluateBucket(
  bucket: RuleBucket,
  includes: (candidate: Candidate) => boolean,
): EffectCount {
  const selected = bucket.candidates.filter(includes)
  const possible = bucket.candidates.filter(candidateIsPossible)
  const possibleSelected = possible.filter(includes)
  const eligible = possible.filter((candidate) => candidate.status === 'eligible')
  const eligibleSelected = eligible.filter(includes)
  const raw = selected.length
  if (possibleSelected.length === 0) return { raw, effective: 0, possibleEffective: 0 }

  const first = possible[0]?.definition
  if (
    first === undefined ||
    first.stackRule === 'unknown' ||
    possible.some(
      ({ definition }) =>
        definition?.confidence !== 'verified' ||
        definition.stackRule !== first.stackRule ||
        definition.cap !== first.cap,
    )
  ) {
    return { raw, effective: 0, possibleEffective: possibleSelected.length }
  }

  if (first.stackRule === 'additive') {
    return { raw, effective: eligibleSelected.length, possibleEffective: possibleSelected.length }
  }

  if (first.stackRule === 'capped' || first.stackRule === 'capped-per-tier') {
    const cap = first.cap
    if (cap === undefined || !Number.isSafeInteger(cap) || cap < 1) {
      return { raw, effective: 0, possibleEffective: possibleSelected.length }
    }
    if (first.stackRule === 'capped') {
      return { raw, ...countCapped(possible, includes, cap) }
    }
    if (possible.some(({ definition }) => definition?.tier === undefined)) {
      return { raw, effective: 0, possibleEffective: possibleSelected.length }
    }
    const tiers = new Map<number, Candidate[]>()
    for (const candidate of possible) {
      const tier = candidate.definition?.tier
      if (tier === undefined) continue
      const members = tiers.get(tier)
      if (members) members.push(candidate)
      else tiers.set(tier, [candidate])
    }
    const totals = { raw, effective: 0, possibleEffective: 0 }
    for (const members of tiers.values()) {
      const counts = countCapped(members, includes, cap)
      totals.effective += counts.effective
      totals.possibleEffective += counts.possibleEffective
    }
    return totals
  }

  if (first.stackRule === 'first') {
    const firstCertain = possible.find((candidate) => candidate.status === 'eligible')
    const latestWinnerIndex = firstCertain?.occurrenceIndex ?? Infinity
    const possibleWinners = possible.filter(
      (candidate) => candidate.occurrenceIndex <= latestWinnerIndex,
    )
    return {
      raw,
      effective: firstCertain && possibleWinners.every(includes) ? 1 : 0,
      possibleEffective: possibleWinners.some(includes) ? 1 : 0,
    }
  }

  const allAreSameEffect = possible.every(
    (candidate) => candidate.effectId === possible[0]?.effectId,
  )
  if (!allAreSameEffect && possible.some(({ definition }) => definition?.tier === undefined)) {
    return {
      raw,
      effective: eligibleSelected.length > 0 && possible.length === possibleSelected.length ? 1 : 0,
      possibleEffective: 1,
    }
  }
  const highest = (candidates: readonly Candidate[]) =>
    Math.max(-Infinity, ...candidates.map(({ definition }) => definition?.tier ?? 0))
  const bestEligibleSelected = highest(eligibleSelected)
  const bestPossibleSelected = highest(possibleSelected)
  const bestPossibleOther = highest(possible.filter((candidate) => !includes(candidate)))
  const bestEligibleOther = highest(eligible.filter((candidate) => !includes(candidate)))
  return {
    raw,
    effective: bestEligibleSelected > bestPossibleOther ? 1 : 0,
    possibleEffective: bestPossibleSelected >= bestEligibleOther ? 1 : 0,
  }
}

export function evaluateEffects(
  occurrences: readonly EffectOccurrence[],
  definitions: ReadonlyMap<number, EffectDefinition>,
  context: EvaluationContext = {},
): EffectEvaluation {
  const buckets = new Map<string, RuleBucket>()
  occurrences.forEach((occurrence, occurrenceIndex) => {
    const entry = definitions.get(occurrence.effectId)
    const definition = entry?.polarity === occurrence.polarity ? entry : undefined
    const group = definition?.stackGroup
    const key =
      group === undefined
        ? `${occurrence.polarity}:effect:${occurrence.effectId}`
        : `${occurrence.polarity}:group:${group}`
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { candidates: [] }
      buckets.set(key, bucket)
    }

    const candidate = {
      ...occurrence,
      occurrenceIndex,
      definition,
      status: checkContext(definition, context),
    }
    bucket.candidates.push(candidate)
  })

  const occurrenceEvaluations: EffectOccurrenceEvaluation[] = []
  for (const bucket of buckets.values()) {
    for (const candidate of bucket.candidates) {
      const { effectId, polarity, occurrenceIndex } = candidate
      let status: EffectOccurrenceEvaluation['status']
      if (candidate.status !== 'eligible') {
        status = candidate.status
      } else {
        const count = evaluateBucket(bucket, (entry) => entry === candidate)
        status =
          count.effective > 0
            ? 'effective'
            : count.possibleEffective === 0
              ? 'stack-limit'
              : 'uncertain-stack'
      }
      occurrenceEvaluations[occurrenceIndex] = { effectId, polarity, occurrenceIndex, status }
    }
  }

  return {
    occurrences: occurrenceEvaluations,
    count(selector) {
      const totals = { raw: 0, effective: 0, possibleEffective: 0 }
      for (const bucket of buckets.values()) {
        const outcome = evaluateBucket(bucket, (candidate) => matches(candidate, selector))
        totals.raw += outcome.raw
        totals.effective += outcome.effective
        totals.possibleEffective += outcome.possibleEffective
      }
      return totals
    },
  }
}
