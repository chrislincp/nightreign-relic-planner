import { collectRelicEffects, evaluateEffects } from '../effect/evaluate'
import type { EffectDefinition, EvaluationContext } from '../effect/types'
import type { Relic } from '../relic/types'
import { checkSlotEligibility, vesselSlots } from '../vessel/eligibility'
import {
  canSwapFirstOrder,
  firstOrderMembers,
  firstOrderOccurrences,
  firstOrderPrecedence,
  type FirstOrderOccurrence,
} from './first-order'
import {
  collectOverflowOccurrences,
  compileStackingOverflow,
  countStackingOverflow,
  type OverflowOccurrence,
} from './overflow'
import { compareId, compareRank, TopK } from './top-k'
import type {
  SolveDiagnostic,
  SolveInput,
  SolveProgress,
  SolveResult,
  SolveStatistics,
  SolveTarget,
  TargetBreakdown,
} from './types'
import { InvalidSolveInput, requireInput, validateInput } from './validate'

export type {
  MatchStrategy,
  SolveInput,
  SolveProgress,
  SolveResult,
  SolvedBuild,
  SolverRequest,
  SolverResponse,
  StackingOverflowPolicy,
} from './types'

interface SearchControl {
  readonly now?: () => number
  readonly isCancelled?: () => boolean
  readonly onProgress?: (progress: SolveProgress) => void
  readonly yieldToMessages?: () => Promise<void>
}

interface Candidate {
  readonly relic: Relic
  readonly firstOrder: readonly FirstOrderOccurrence[]
  readonly overflowOccurrences?: readonly OverflowOccurrence[]
  readonly raw: readonly number[]
  readonly requiredCoverage: number
  readonly targetHits: number
  readonly optionalHits: number
  readonly optionalMask: number
  readonly targetOccurrences: number
  readonly utility: number
  readonly excluded: boolean
}

interface CandidatesBySlot {
  readonly id: string
  readonly candidates: readonly Candidate[]
  readonly candidateIds: ReadonlySet<string>
  readonly minId: string
  readonly maxRaw: readonly number[]
  readonly maxHits: number
  readonly maxOptionalHits: number
  readonly maxUtility: number
}

interface OptionalRankBound {
  readonly mask: number
  readonly occurrences: number
  readonly hits: readonly number[]
  readonly utility: number
  readonly ids: readonly string[]
}

const COLORS = ['red', 'green', 'blue', 'yellow', 'unknown']
const noUsedIds = new Set<string>()

function rawCount(
  target: SolveTarget,
  relic: Relic,
  definitions: ReadonlyMap<number, EffectDefinition>,
): number {
  const { selector } = target
  const effects = selector.polarity === 'positive' ? relic.positiveEffects : relic.negativeEffects
  let raw = 0
  for (const id of effects) {
    if ('effectId' in selector) {
      if (id === selector.effectId) raw++
      continue
    }
    if ('effectIds' in selector) {
      if (selector.effectIds.includes(id)) raw++
      continue
    }
    const rule = definitions.get(id)
    if (
      rule?.polarity === selector.polarity &&
      rule.stackGroup === selector.stackGroup &&
      (selector.tiers === undefined ||
        (rule.tier !== undefined && selector.tiers.includes(rule.tier)))
    )
      raw++
  }
  return raw
}

function rankHits(hits: readonly number[]): number[] {
  return [...hits].sort((left, right) => right - left)
}

function candidateSignature(
  { relic, raw }: Candidate,
  preserveEffects: boolean,
  countCurses: boolean,
): string {
  const { kind, color, positiveEffects, negativeEffects } = relic
  return preserveEffects
    ? JSON.stringify([kind, color, positiveEffects.join(','), negativeEffects.join(',')])
    : JSON.stringify([kind, color, raw, countCurses ? negativeEffects.length : 0])
}

function summarizeSlot(
  id: string,
  candidates: readonly Candidate[],
  targetCount: number,
): CandidatesBySlot {
  const candidateIds = new Set<string>()
  const maxRaw = Array<number>(targetCount).fill(0)
  let minId = ''
  let maxHits = 0
  let maxOptionalHits = 0
  let maxUtility = -Infinity
  for (const item of candidates) {
    const relicId = item.relic.stableInstanceId
    candidateIds.add(relicId)
    maxHits = Math.max(maxHits, item.targetHits)
    maxOptionalHits = Math.max(maxOptionalHits, item.optionalHits)
    maxUtility = Math.max(maxUtility, item.utility)
    if (!minId || compareId(relicId, minId) < 0) minId = relicId
    item.raw.forEach((count, i) => {
      if (count > maxRaw[i]) maxRaw[i] = count
    })
  }
  return {
    id,
    candidates,
    candidateIds,
    minId,
    maxRaw,
    maxHits,
    maxOptionalHits,
    maxUtility,
  }
}

function previousEquivalentSlots(slots: readonly CandidatesBySlot[]): number[] {
  return slots.map(({ candidates }, index) => {
    for (let previous = index - 1; previous >= 0; previous--) {
      const other = slots[previous].candidates
      if (
        other.length === candidates.length &&
        other.every((candidate, i) => candidate === candidates[i])
      )
        return previous
    }
    return -1
  })
}

/** Exact bipartite matching on at most 6 x 6 vertices: can all remaining required relics occupy distinct remaining slots? */
function canAssignRequired(
  requiredIds: readonly string[],
  slots: readonly CandidatesBySlot[],
  order: readonly number[],
  startDepth: number,
  used: ReadonlySet<string>,
): boolean {
  const pending: string[] = []
  for (const id of requiredIds) {
    if (!used.has(id)) pending.push(id)
  }
  if (pending.length === 0) return true
  if (pending.length > order.length - startDepth) return false

  const matchSlot = new Int8Array(order.length).fill(-1)
  const augment = (reqIdx: number, visited: Uint8Array): boolean => {
    const id = pending[reqIdx]
    for (let depth = startDepth; depth < order.length; depth++) {
      if (visited[depth]) continue
      if (!slots[order[depth]].candidateIds.has(id)) continue
      visited[depth] = 1
      if (matchSlot[depth] === -1 || augment(matchSlot[depth], visited)) {
        matchSlot[depth] = reqIdx
        return true
      }
    }
    return false
  }

  for (let i = 0; i < pending.length; i++) {
    if (!augment(i, new Uint8Array(order.length))) return false
  }
  return true
}

/**
 * Fixpoint forced-slot propagation + Hall bipartite matching for required instances.
 * Any required relic that fits in only one unforced slot must occupy that slot in every valid build.
 */
function propagateRequiredSlots(
  bySlot: readonly CandidatesBySlot[],
  requiredIds: readonly string[],
  targetCount: number,
): CandidatesBySlot[] | null {
  if (!requiredIds.length) return [...bySlot]
  const forcedSlotByReq = new Map<string, number>()
  const forcedReqBySlot = new Map<number, string>()

  let changed = true
  while (changed) {
    changed = false
    for (const id of requiredIds) {
      if (forcedSlotByReq.has(id)) continue
      let matchIndex = -1
      let matchCount = 0
      for (let slotIndex = 0; slotIndex < bySlot.length; slotIndex++) {
        if (forcedReqBySlot.has(slotIndex)) continue
        if (bySlot[slotIndex].candidateIds.has(id)) {
          matchIndex = slotIndex
          matchCount++
          if (matchCount > 1) break
        }
      }
      if (matchCount === 0) return null
      if (matchCount === 1) {
        forcedSlotByReq.set(id, matchIndex)
        forcedReqBySlot.set(matchIndex, id)
        changed = true
      }
    }
  }

  const nextSlots: CandidatesBySlot[] = []
  for (let slotIndex = 0; slotIndex < bySlot.length; slotIndex++) {
    const entry = bySlot[slotIndex]
    const forcedId = forcedReqBySlot.get(slotIndex)
    const filtered = forcedId
      ? entry.candidates.filter((item) => item.relic.stableInstanceId === forcedId)
      : entry.candidates.filter((item) => !forcedSlotByReq.has(item.relic.stableInstanceId))
    if (!filtered.length) return null
    nextSlots.push(
      filtered.length === entry.candidates.length
        ? entry
        : summarizeSlot(entry.id, filtered, targetCount),
    )
  }

  const identityOrder = nextSlots.map((_, index) => index)
  return canAssignRequired(requiredIds, nextSlots, identityOrder, 0, noUsedIds) ? nextSlots : null
}

/** Per suffix, which subsets of required targets can appear together across its slots? */
function coverageBounds(
  slots: readonly CandidatesBySlot[],
  order: readonly number[],
  requirements: number,
): Uint8Array[] {
  const size = 2 ** requirements
  const suffix = Array.from({ length: order.length + 1 }, () => new Uint8Array(size))
  suffix[order.length][0] = 1
  for (let depth = order.length - 1; depth >= 0; depth--) {
    const next = suffix[depth + 1]
    const coverage = suffix[depth]
    const choices = new Set(slots[order[depth]].candidates.map((item) => item.requiredCoverage))
    for (let missing = 0; missing < size; missing++) {
      for (const choice of choices) {
        if (next[missing & ~choice]) {
          coverage[missing] = 1
          break
        }
      }
    }
  }
  return suffix
}

function compareOptionalRank(
  left: OptionalRankBound,
  right: OptionalRankBound,
  quantityFirst: boolean,
) {
  if (quantityFirst && left.occurrences !== right.occurrences)
    return right.occurrences - left.occurrences
  for (let index = 0; index < left.hits.length; index++) {
    if (left.hits[index] !== right.hits[index]) return right.hits[index] - left.hits[index]
  }
  if (left.utility !== right.utility) return right.utility - left.utility
  for (let index = 0; index < left.ids.length; index++) {
    const difference = compareId(left.ids[index], right.ids[index])
    if (difference) return difference
  }
  return 0
}

/** Keep the best optimistic rank for each possible union of optional goals in each suffix. */
function* optionalRankBounds(
  slots: readonly CandidatesBySlot[],
  order: readonly number[],
  quantityFirst: boolean,
): Generator<void, readonly OptionalRankBound[][]> {
  const suffix: OptionalRankBound[][] = []
  suffix[order.length] = [
    { mask: 0, occurrences: 0, hits: [], utility: 0, ids: order.map(() => '') },
  ]
  for (let depth = order.length - 1; depth >= 0; depth--) {
    const index = order[depth]
    const firstByMask = new Map<number, Candidate>()
    for (const item of slots[index].candidates) {
      if (!firstByMask.has(item.optionalMask)) firstByMask.set(item.optionalMask, item)
    }
    const bestByMask = new Map<number, OptionalRankBound>()
    for (const candidate of firstByMask.values()) {
      yield
      for (const rest of suffix[depth + 1]) {
        const mask = candidate.optionalMask | rest.mask
        const ids = [...rest.ids]
        ids[index] = candidate.relic.stableInstanceId
        const bound = {
          mask,
          occurrences: candidate.targetOccurrences + rest.occurrences,
          hits: rankHits([...rest.hits, candidate.targetHits]),
          utility: candidate.utility + rest.utility,
          ids,
        }
        const best = bestByMask.get(mask)
        if (!best || compareOptionalRank(bound, best, quantityFirst) < 0)
          bestByMask.set(mask, bound)
      }
    }
    suffix[depth] = [...bestByMask.values()]
  }
  return suffix
}

export async function solve(
  input: SolveInput,
  { now = () => performance.now(), isCancelled, onProgress, yieldToMessages }: SearchControl = {},
): Promise<SolveResult> {
  const start = now()
  const statistics = { examinedVessels: 0, plannedVessels: 0, nodes: 0, leaves: 0, pruned: 0 }
  const diagnostics: SolveDiagnostic[] = []
  const diagnosed = new Set<string>()
  const top = new TopK(input?.k)
  const snapshot = (): SolveProgress => ({
    statistics: { ...statistics, elapsedMs: now() - start },
    results: top.sorted(),
  })
  const result = (status: SolveResult['status']): SolveResult => ({
    ...snapshot(),
    status,
    diagnostics,
  })

  function diagnose(entry: SolveDiagnostic) {
    const key = JSON.stringify([entry.code, entry.vesselId, entry.slotId, entry.targetIndex])
    if (diagnosed.has(key)) return
    diagnosed.add(key)
    diagnostics.push(entry)
  }

  try {
    const definitions = validateInput(input)
    statistics.plannedVessels = input.vessels.length
    const context: EvaluationContext = { heroId: input.heroId, conditions: input.contextConditions }
    const stackingOverflowPolicy = input.stackingOverflowPolicy ?? 'warn'
    const forbidOverflow = stackingOverflowPolicy === 'forbid'
    const overflowWeight =
      stackingOverflowPolicy === 'penalize' ? (input.overflowPenaltyWeight ?? 12) : 0
    let excludedOverflow = false
    let lastYield = start
    let lastProgress = start

    for (const _step of search()) {
      void _step
      const time = now()
      if (isCancelled?.()) return result('cancelled')
      if (time - start >= input.budgetMs) return result('timeout')
      if (onProgress && time - lastProgress >= 100) {
        onProgress(snapshot())
        lastProgress = time
      }
      if (yieldToMessages && time - lastYield >= 12) {
        await yieldToMessages()
        lastYield = now()
        if (isCancelled?.()) return result('cancelled')
        if (lastYield - start >= input.budgetMs) return result('timeout')
      }
    }

    if (isCancelled?.()) return result('cancelled')
    if (now() - start >= input.budgetMs) return result('timeout')
    if (top.size > 0) return result('exact')
    if (excludedOverflow) {
      diagnose({
        code: 'stacking-overflow',
        message: '当前规则排除了存在不叠加溢出的候选配装，可切换到扣分模式重新搜索。',
      })
    }
    diagnose({
      code: 'exhausted',
      message: excludedOverflow
        ? '已完成当前范围的搜索，未找到满足当前词条规则与筛选条件的配装。'
        : '已完成当前范围的搜索，未找到满足已核验条件的配装。',
    })
    return result('no-solution')

    function* search(): Generator<void> {
      yield
      if (input.heroUnlockState !== 'unlocked') {
        diagnose({ code: 'missing-unlock', message: '所选出击角色尚未确认解锁。' })
        return
      }

      const { targets, locks, slotId, requiredInstanceIds, vessels, mode } = input
      const quantityFirst = input.matchStrategy === 'quantity'
      const required = new Set(requiredInstanceIds)
      requireInput(required.size === requiredInstanceIds.length, '必带遗物重复。')
      const lockedVesselId = locks[0]?.vesselId
      const lockBySlot = new Map(locks.map((lock) => [lock.slotId, lock.stableInstanceId]))
      const lockedIds = new Set(locks.map((lock) => lock.stableInstanceId))
      if (
        locks.some((lock) => lock.vesselId !== lockedVesselId) ||
        lockBySlot.size !== locks.length ||
        lockedIds.size !== locks.length
      ) {
        diagnose({
          code: 'lock-conflict',
          message: '锁定槽位必须属于同一容器，且每件实例只能锁定一个槽位。',
        })
        return
      }
      const selectedVessels = vessels
        .filter((vessel) => lockedVesselId === undefined || vessel.vesselId === lockedVesselId)
        .sort((left, right) => left.vesselId - right.vesselId)
      statistics.plannedVessels = selectedVessels.length
      if (!selectedVessels.length && locks.length) {
        diagnose({ code: 'lock-conflict', message: '锁定所在容器不在搜索范围内。' })
        return
      }

      const slotCount = mode === 'deep' ? 6 : 3
      if (new Set([...required, ...lockedIds]).size > slotCount) {
        diagnose({ code: 'required-instance', message: '指定遗物数量超过可用槽位。' })
        return
      }

      const allIds = new Set<string>()
      const localRelics: Relic[] = []
      let maxOccurrences = 0
      for (const [index, relic] of input.relics.entries()) {
        if (index % 128 === 0) yield
        requireInput(
          typeof relic.stableInstanceId === 'string' &&
            relic.stableInstanceId.length > 0 &&
            !allIds.has(relic.stableInstanceId),
          '遗物实例标识无效或重复。',
        )
        requireInput(
          COLORS.includes(relic.color) && ['normal', 'deep', 'unknown'].includes(relic.kind),
          '遗物颜色或种类无效。',
        )
        allIds.add(relic.stableInstanceId)
        if (relic.rawReference.slotId !== slotId) continue
        localRelics.push(relic)
        maxOccurrences = Math.max(
          maxOccurrences,
          relic.positiveEffects.length + relic.negativeEffects.length,
        )
      }

      const totalWeight = targets.reduce(
        (total, target) => total + (target.preferWeight ?? 0) + (target.avoidWeight ?? 0),
        input.curseWeight + input.wasteWeight + overflowWeight,
      )
      requireInput(
        Number.isSafeInteger(totalWeight) &&
          Number.isSafeInteger(totalWeight * maxOccurrences * slotCount),
        '配装权重超出精确计分范围。',
      )

      const prepared: Candidate[] = []
      const allowedIds = new Set<string>()
      // Small tables track co-occurrence for up to eight goals. Every minimum still gets a count bound.
      const requiredTargets = targets
        .flatMap(({ min }, i) => ((min ?? 0) > 0 ? [i] : []))
        .slice(0, 8)
      const rawLimits = targets.flatMap(({ basis, max }, index) =>
        basis === 'raw' && max !== undefined ? [{ index, max }] : [],
      )
      const desiredTargets = targets.map(
        (target) => !target.excludeRaw && ((target.min ?? 0) > 0 || (target.preferWeight ?? 0) > 0),
      )
      const desiredTargetIndices = desiredTargets.flatMap((desired, index) =>
        desired ? [index] : [],
      )
      const optionalTargetIndices = desiredTargetIndices.filter(
        (index) => !(targets[index].min ?? 0),
      )
      const trackedOptional = optionalTargetIndices.slice(0, 8)
      const untrackedOptional = optionalTargetIndices.slice(trackedOptional.length)
      const maskSizes = Array.from({ length: 2 ** trackedOptional.length }, (_, mask) => {
        let size = 0
        for (; mask; mask &= mask - 1) size++
        return size
      })
      const requiredTargetCount = desiredTargetIndices.length - optionalTargetIndices.length
      requireInput(
        Number.isSafeInteger(desiredTargetIndices.length * maxOccurrences * slotCount),
        '目标词条次数超出精确计数范围。',
      )
      const desiredLimits = new Map(
        rawLimits
          .filter(({ index }) => desiredTargets[index])
          .map(({ index, max }) => [index, max]),
      )
      const orderMembers = firstOrderMembers(definitions, context)
      const { byEffectId: overflowMembers, stableCapacities } = compileStackingOverflow(
        definitions,
        context,
      )
      const overflowAffectsSearch =
        overflowMembers.size > 0 && (forbidOverflow || overflowWeight > 0)
      const trackStableOverflow = overflowAffectsSearch && stableCapacities.length > 0
      for (const [index, relic] of localRelics.entries()) {
        if (index % 128 === 0) yield
        const raw = targets.map((target) => rawCount(target, relic, definitions))
        const requiredCoverage = requiredTargets.reduce(
          (mask, targetIndex, bit) => mask | (raw[targetIndex] > 0 ? 1 << bit : 0),
          0,
        )
        const excluded =
          (input.banCurses && relic.negativeEffects.length > 0) ||
          targets.some(({ excludeRaw }, i) => excludeRaw && raw[i] > 0)
        const targetHits = desiredTargetIndices.reduce((hits, i) => hits + Number(raw[i] > 0), 0)
        const optionalHits = optionalTargetIndices.reduce((hits, i) => hits + Number(raw[i] > 0), 0)
        const optionalMask = trackedOptional.reduce(
          (mask, targetIndex, bit) => mask | (raw[targetIndex] > 0 ? 1 << bit : 0),
          0,
        )
        const targetOccurrences = desiredTargetIndices.reduce((sum, i) => sum + raw[i], 0)
        const utility = targets.reduce(
          (sum, target, i) =>
            sum +
            ((target.preferWeight ?? 0) -
              (target.basis === 'raw' ? (target.avoidWeight ?? 0) : 0)) *
              raw[i],
          -input.curseWeight * relic.negativeEffects.length,
        )
        if (!excluded) allowedIds.add(relic.stableInstanceId)
        prepared.push({
          relic,
          firstOrder: firstOrderOccurrences(relic, orderMembers),
          overflowOccurrences: trackStableOverflow
            ? collectOverflowOccurrences(relic, overflowMembers)
            : undefined,
          raw,
          requiredCoverage,
          targetHits,
          optionalHits,
          optionalMask,
          targetOccurrences,
          utility,
          excluded,
        })
      }

      for (const id of required) {
        if (allowedIds.has(id)) continue
        diagnose({
          code: 'required-instance',
          message: '必带遗物不属于当前存档槽，或已被禁止条件排除。',
        })
        return
      }

      const candidateOrder = (left: Candidate, right: Candidate) =>
        (quantityFirst ? right.targetOccurrences - left.targetOccurrences : 0) ||
        right.targetHits - left.targetHits ||
        right.utility - left.utility ||
        compareId(left.relic.stableInstanceId, right.relic.stableInstanceId)
      prepared.sort(candidateOrder)
      const preserveEffects =
        overflowAffectsSearch ||
        input.wasteWeight > 0 ||
        targets.some(
          ({ basis, min, max, preferWeight, avoidWeight }) =>
            basis === 'effective' &&
            ((min ?? 0) > 0 ||
              max !== undefined ||
              (preferWeight ?? 0) > 0 ||
              (avoidWeight ?? 0) > 0),
        )
      const replacementCount = input.k + slotCount - 1
      const replacements = new Map<string, number>()
      const candidatesToSearch: Candidate[] = []
      for (const [index, candidate] of prepared.entries()) {
        if (index % 128 === 0) yield
        const { relic, excluded } = candidate
        const id = relic.stableInstanceId
        if (
          excluded ||
          required.has(id) ||
          lockedIds.has(id) ||
          relic.color === 'unknown' ||
          relic.kind === 'unknown'
        ) {
          candidatesToSearch.push(candidate)
          continue
        }
        const signature = candidateSignature(candidate, preserveEffects, input.curseWeight > 0)
        const found = replacements.get(signature) ?? 0
        // At most slotCount - 1 earlier IDs are in the other slots. Each of the other K
        // replacements produces a distinct, better-ranked held set in this vessel.
        if (found < replacementCount) {
          replacements.set(signature, found + 1)
          candidatesToSearch.push(candidate)
        }
      }

      for (const vessel of selectedVessels) {
        yield
        const { vesselId } = vessel
        statistics.examinedVessels++
        const slots = vesselSlots(vessel, mode)
        if (!vessel.heroEligibility.includes(input.heroId)) continue
        if (
          vessel.unlockState !== 'unlocked' ||
          slots.length !== slotCount ||
          slots.some((slot) => slot.unlockState !== 'unlocked')
        ) {
          diagnose({
            code: 'missing-unlock',
            vesselId,
            message: '容器或当前模式的槽位尚未确认解锁。',
          })
          continue
        }
        if ([...lockBySlot.keys()].some((id) => !slots.some((slot) => slot.id === id))) {
          diagnose({
            code: 'lock-conflict',
            vesselId,
            message: '锁定槽位不属于当前选择的容器或模式。',
          })
          continue
        }

        const bySlot: CandidatesBySlot[] = []
        for (const slot of slots) {
          const lockedId = lockBySlot.get(slot.id)
          const candidates: Candidate[] = []
          const candidateIds = new Set<string>()
          const maxRaw = targets.map(() => 0)
          let removed = 0
          let minId = ''
          let maxHits = 0
          let maxOptionalHits = 0
          let maxUtility = -Infinity
          let eligibilityUnknown = false
          for (const [index, item] of candidatesToSearch.entries()) {
            if (index % 256 === 0) yield
            const id = item.relic.stableInstanceId
            if (lockedId ? id !== lockedId : lockedIds.has(id)) continue
            const eligibility = checkSlotEligibility(item.relic, slot, slotId, noUsedIds)
            if (eligibility !== 'eligible') {
              eligibilityUnknown ||=
                eligibility === 'kind-unknown' || eligibility === 'color-unknown'
              continue
            }
            if (item.excluded) {
              removed++
              continue
            }
            candidates.push(item)
            candidateIds.add(id)
            maxHits = Math.max(maxHits, item.targetHits)
            maxOptionalHits = Math.max(maxOptionalHits, item.optionalHits)
            maxUtility = Math.max(maxUtility, item.utility)
            if (!minId || compareId(id, minId) < 0) minId = id
            item.raw.forEach((count, i) => {
              if (count > maxRaw[i]) maxRaw[i] = count
            })
          }
          if (eligibilityUnknown) {
            diagnose({
              code: 'insufficient-evidence',
              vesselId,
              slotId: slot.id,
              message: '部分遗物的种类或颜色尚未确认。',
            })
          }
          if (candidates.length === 0) {
            const detail = { vesselId, slotId: slot.id }
            if (lockedId)
              diagnose({
                ...detail,
                code: 'lock-conflict',
                message: '锁定遗物与当前槽位或搜索条件冲突。',
              })
            else if (removed)
              diagnose({
                ...detail,
                code: 'excluded-candidates',
                message: '禁止条件排除了此槽的全部候选。',
              })
            else
              diagnose({
                ...detail,
                code: 'empty-slot',
                message: '此槽没有符合颜色与种类的持有遗物。',
              })
            break
          }
          bySlot.push({
            id: slot.id,
            candidates,
            candidateIds,
            minId,
            maxRaw,
            maxHits,
            maxOptionalHits,
            maxUtility,
          })
        }
        if (bySlot.length !== slotCount) continue

        const propagated = propagateRequiredSlots(bySlot, requiredInstanceIds, targets.length)
        if (!propagated) {
          diagnose({
            code: 'required-instance',
            vesselId,
            message: '存在无法同时放入此容器的必带遗物。',
          })
          continue
        }
        const activeSlots = propagated
        const previousEquivalent = previousEquivalentSlots(activeSlots)

        const order = activeSlots
          .map((_, index) => index)
          .sort(
            (left, right) =>
              activeSlots[left].candidates.length - activeSlots[right].candidates.length ||
              left - right,
          )
        const remainingRankUtility = Array<number>(slotCount + 1).fill(0)
        const remainingUtility = Array<number>(slotCount + 1).fill(0)
        const remainingOccurrences = Array<number>(slotCount + 1).fill(0)
        const remainingOptionalHits = Array<number>(slotCount + 1).fill(0)
        const remainingRaw: number[][] = Array.from({ length: slotCount + 1 }, () =>
          targets.map(() => 0),
        )
        for (let depth = slotCount - 1; depth >= 0; depth--) {
          const entry = activeSlots[order[depth]]
          const best = entry.candidates[0]
          remainingRankUtility[depth] = remainingRankUtility[depth + 1] + best.utility
          remainingUtility[depth] = remainingUtility[depth + 1] + entry.maxUtility
          remainingOccurrences[depth] = remainingOccurrences[depth + 1] + best.targetOccurrences
          remainingOptionalHits[depth] = remainingOptionalHits[depth + 1] + entry.maxOptionalHits
          remainingRaw[depth] = entry.maxRaw.map((value, i) => remainingRaw[depth + 1][i] + value)
        }

        const infeasible = targets.findIndex(
          ({ min }, index) => (min ?? 0) > remainingRaw[0][index],
        )
        if (infeasible !== -1) {
          diagnose({
            code: 'insufficient-target',
            vesselId,
            targetIndex: infeasible,
            message: '此容器的候选遗物无法达到目标次数。',
          })
          continue
        }
        const coverage = coverageBounds(activeSlots, order, requiredTargets.length)
        if (!coverage[0][2 ** requiredTargets.length - 1]) {
          diagnose({
            code: 'insufficient-target',
            vesselId,
            message: '此容器的槽位无法同时满足已选的必选目标。',
          })
          continue
        }

        const current: Candidate[] = []
        const bestPossibleIds = activeSlots.map((slot) => slot.minId)
        const bestPossibleHits = activeSlots.map((slot) => slot.candidates[0].targetHits)
        const runningRaw = targets.map(() => 0)
        const runningOverflow = Array<number>(stableCapacities.length).fill(0)
        const used = new Set<string>()
        const optionalBounds = trackedOptional.length
          ? yield* optionalRankBounds(activeSlots, order, quantityFirst)
          : undefined
        const optionalBoundCache = new Map<number, OptionalRankBound>()
        yield* visit(0, 0, required.size, rankHits(bestPossibleHits), 0, 0)

        function matchRank(hitRank: readonly number[], covered: number, occurrences: number) {
          return quantityFirst ? [occurrences, covered, ...hitRank] : [covered, ...hitRank]
        }

        function coverageUpperBound(depth: number) {
          // Every feasible completion covers the mandatory goals. Each extra group needs
          // a reachable raw occurrence and consumes one of the remaining slots' hits.
          let covered = requiredTargetCount
          let available = 0
          for (const i of optionalTargetIndices) {
            if (runningRaw[i] > 0) covered++
            else if (remainingRaw[depth][i] > 0 && desiredLimits.get(i) !== 0) available++
          }
          return covered + Math.min(available, remainingOptionalHits[depth])
        }

        function bestOptionalBound(depth: number, coveredMask: number) {
          const key = depth * maskSizes.length + coveredMask
          const cached = optionalBoundCache.get(key)
          if (cached) return cached
          let best: OptionalRankBound | undefined
          for (const bound of optionalBounds![depth]) {
            const coverageDifference = best
              ? maskSizes[best.mask | coveredMask] - maskSizes[bound.mask | coveredMask]
              : 0
            const quantityDifference =
              best && quantityFirst ? best.occurrences - bound.occurrences : 0
            if (
              !best ||
              (quantityDifference ||
                coverageDifference ||
                compareOptionalRank(bound, best, quantityFirst)) < 0
            ) {
              best = bound
            }
          }
          if (best) optionalBoundCache.set(key, best)
          return best
        }

        function canBeatOptionalThreshold(
          depth: number,
          utility: number,
          occurrences: number,
          threshold: NonNullable<TopK['threshold']>,
        ) {
          const coveredMask = trackedOptional.reduce(
            (mask, targetIndex, bit) => mask | (runningRaw[targetIndex] > 0 ? 1 << bit : 0),
            0,
          )
          const best = bestOptionalBound(depth, coveredMask)
          if (!best) return false
          const coveredUntracked = untrackedOptional.reduce(
            (count, i) => count + Number(runningRaw[i] > 0 || remainingRaw[depth][i] > 0),
            0,
          )
          const hits = [...best.hits]
          for (let fixed = 0; fixed < depth; fixed++) hits.push(bestPossibleHits[order[fixed]])
          return (
            compareRank(
              matchRank(
                rankHits(hits),
                requiredTargetCount + maskSizes[coveredMask | best.mask] + coveredUntracked,
                occurrences + best.occurrences,
              ),
              utility + best.utility,
              vesselId,
              best.ids.map((id, index) => id || bestPossibleIds[index]),
              threshold,
            ) < 0
          )
        }

        function withinRawLimits(candidate: Candidate) {
          return rawLimits.every(
            ({ index, max }) => runningRaw[index] + candidate.raw[index] <= max,
          )
        }

        function canBeatCappedThreshold(
          depth: number,
          utility: number,
          occurrences: number,
          covered: number,
          threshold: NonNullable<TopK['threshold']>,
        ) {
          const ids = [...bestPossibleIds]
          const hits = [...bestPossibleHits]
          const remainingHits: number[] = []
          let independentUtility = utility
          let independentOccurrences = occurrences
          for (let remaining = depth; remaining < slotCount; remaining++) {
            const index = order[remaining]
            const best = activeSlots[index].candidates.find(
              (candidate) =>
                !used.has(candidate.relic.stableInstanceId) && withinRawLimits(candidate),
            )
            if (!best) return false
            // Siblings share the same prefix; independently best candidates form an optimistic rank.
            ids[index] = best.relic.stableInstanceId
            hits[index] = best.targetHits
            remainingHits.push(best.targetHits)
            independentUtility += best.utility
            independentOccurrences += best.targetOccurrences
          }
          if (
            compareRank(
              matchRank(rankHits(hits), covered, independentOccurrences),
              independentUtility,
              vesselId,
              ids,
              threshold,
            ) >= 0
          )
            return false
          if (!desiredLimits.size) return true

          let hitBudget = 0
          let occurrenceBudget = occurrences
          for (const i of desiredTargetIndices) {
            const max = desiredLimits.get(i)
            const available = Math.min(
              remainingRaw[depth][i],
              max === undefined ? Infinity : max - runningRaw[i],
            )
            hitBudget += Math.min(available, slotCount - depth)
            occurrenceBudget += available
          }
          if (quantityFirst && occurrenceBudget < independentOccurrences) {
            // A tighter occurrence bound may be reached by candidates from a lower quantity
            // tier with higher hit counts or utility. Bounds after quantity must cover all tiers.
            for (let remaining = depth; remaining < slotCount; remaining++) {
              remainingHits[remaining - depth] = activeSlots[order[remaining]].maxHits
            }
          }
          const occurrenceRank = quantityFirst
            ? Math.min(occurrenceBudget, independentOccurrences)
            : 0
          if (
            (!quantityFirst || occurrenceRank === independentOccurrences) &&
            hitBudget >= remainingHits.reduce((total, count) => total + count, 0)
          )
            return true

          // Give the remaining hit budget to the largest counts first for the best possible rank.
          const cappedRank = rankHits(remainingHits).map((count) => {
            const allotted = Math.min(count, hitBudget)
            hitBudget -= allotted
            return allotted
          })
          for (let fixed = 0; fixed < depth; fixed++) cappedRank.push(hits[order[fixed]])
          return (
            compareRank(
              matchRank(rankHits(cappedRank), covered, occurrenceRank),
              utility + remainingUtility[depth],
              vesselId,
              bestPossibleIds,
              threshold,
            ) < 0
          )
        }

        function* visit(
          depth: number,
          utility: number,
          unmetRequired: number,
          hitRank: readonly number[],
          occurrences: number,
          confirmedOverflow: number,
        ): Generator<void> {
          // Reaching the optimistic count and hit rank requires each slot's best matching tier.
          const upper = utility + remainingRankUtility[depth]
          statistics.nodes++
          if (statistics.nodes % 256 === 0) yield
          const missingCoverage = requiredTargets.reduce(
            (mask, i, bit) => mask | (runningRaw[i] === 0 ? 1 << bit : 0),
            0,
          )
          const insufficient =
            !coverage[depth][missingCoverage] ||
            unmetRequired > slotCount - depth ||
            (unmetRequired > 0 &&
              !canAssignRequired(requiredInstanceIds, activeSlots, order, depth, used)) ||
            targets.some(({ min }, i) => runningRaw[i] + remainingRaw[depth][i] < (min ?? 0))
          if (insufficient) {
            statistics.pruned++
            return
          }
          const threshold = top.threshold
          const covered = coverageUpperBound(depth)
          if (
            threshold &&
            (compareRank(
              matchRank(hitRank, covered, occurrences + remainingOccurrences[depth]),
              upper,
              vesselId,
              bestPossibleIds,
              threshold,
            ) >= 0 ||
              (optionalBounds &&
                depth < slotCount &&
                !canBeatOptionalThreshold(depth, utility, occurrences, threshold)) ||
              (rawLimits.length &&
                depth < slotCount &&
                !canBeatCappedThreshold(depth, utility, occurrences, covered, threshold)))
          ) {
            statistics.pruned++
            return
          }
          if (depth === slotCount) {
            statistics.leaves++
            addLeaf(hitRank, covered, occurrences, confirmedOverflow)
            return
          }
          const index = order[depth]
          const previous = previousEquivalent[index]
          const preceding = previous < 0 ? undefined : current[previous]
          let branchRank = hitRank
          for (const candidate of activeSlots[index].candidates) {
            const id = candidate.relic.stableInstanceId
            if (used.has(id) || (rawLimits.length > 0 && !withinRawLimits(candidate))) continue
            const branchOccurrences = occurrences + candidate.targetOccurrences
            const threshold = top.threshold
            bestPossibleIds[index] = id
            if (candidate.targetHits !== bestPossibleHits[index]) {
              bestPossibleHits[index] = candidate.targetHits
              branchRank = rankHits(bestPossibleHits)
            }
            // The shared parent coverage bound is fixed across siblings. The other components
            // use the candidate order so the optimistic rank can only worsen.
            // Include only the parent's overflow penalty here because a later
            // candidate may add fewer overflows than the current one.
            if (
              threshold &&
              compareRank(
                matchRank(branchRank, covered, branchOccurrences + remainingOccurrences[depth + 1]),
                utility + candidate.utility + remainingRankUtility[depth + 1],
                vesselId,
                bestPossibleIds,
                threshold,
              ) >= 0
            ) {
              statistics.pruned++
              break
            }
            // Equal domains are visited in native slot order. Swapping both
            // eligible relics in an inverted pair gives a smaller native witness.
            if (
              preceding &&
              compareId(id, preceding.relic.stableInstanceId) < 0 &&
              canSwapFirstOrder(preceding.firstOrder, candidate.firstOrder, previous === index - 1)
            ) {
              statistics.pruned++
              continue
            }
            const { overflowOccurrences } = candidate
            const addedOverflow = overflowOccurrences ? pushOverflow(overflowOccurrences) : 0
            if (overflowOccurrences && forbidOverflow && addedOverflow > 0) {
              excludedOverflow = true
              statistics.pruned++
              popOverflow(overflowOccurrences)
              if (statistics.pruned % 256 === 0) yield
              continue
            }
            used.add(id)
            current[index] = candidate
            candidate.raw.forEach((count, i) => {
              runningRaw[i] += count
            })
            yield* visit(
              depth + 1,
              utility + candidate.utility - addedOverflow * overflowWeight,
              unmetRequired - Number(required.has(id)),
              branchRank,
              branchOccurrences,
              confirmedOverflow + addedOverflow,
            )
            if (overflowOccurrences) popOverflow(overflowOccurrences)
            candidate.raw.forEach((count, i) => {
              runningRaw[i] -= count
            })
            used.delete(id)
          }
          bestPossibleIds[index] = activeSlots[index].minId
          bestPossibleHits[index] = activeSlots[index].candidates[0].targetHits
        }

        function pushOverflow(occurrences: readonly OverflowOccurrence[]) {
          let added = 0
          for (const { active, stableBucket } of occurrences) {
            if (!active || stableBucket === undefined) continue
            runningOverflow[stableBucket]++
            if (runningOverflow[stableBucket] > stableCapacities[stableBucket]) added++
          }
          return added
        }

        function popOverflow(occurrences: readonly OverflowOccurrence[]) {
          for (const { active, stableBucket } of occurrences) {
            if (active && stableBucket !== undefined) runningOverflow[stableBucket]--
          }
        }

        function addLeaf(
          hitRank: readonly number[],
          coveredTargetCount: number,
          targetOccurrenceCount: number,
          confirmedOverflow: number,
        ) {
          const overflowCount = overflowMembers.size
            ? confirmedOverflow +
              countStackingOverflow(
                current.flatMap(
                  ({ relic, overflowOccurrences }) =>
                    overflowOccurrences ?? collectOverflowOccurrences(relic, overflowMembers),
                ),
                trackStableOverflow,
              )
            : 0
          if (forbidOverflow && overflowCount > 0) {
            excludedOverflow = true
            statistics.pruned++
            return
          }
          const relics = current.map((candidate) => candidate.relic)
          const evaluation = evaluateEffects(collectRelicEffects(relics), definitions, context)
          const breakdown: TargetBreakdown[] = []
          for (const [targetIndex, target] of targets.entries()) {
            const counts = evaluation.count(target.selector)
            const lower = target.basis === 'raw' ? counts.raw : counts.effective
            const upper = target.basis === 'raw' ? counts.raw : counts.possibleEffective
            const min = target.min ?? 0
            const max = target.max ?? Number.MAX_SAFE_INTEGER
            if (lower < min || upper > max) {
              if (target.basis === 'effective' && upper >= min && lower <= max) {
                diagnose({
                  code: 'insufficient-evidence',
                  vesselId,
                  targetIndex,
                  message: '生效次数尚未确认，无法判定此条件已满足。',
                })
              }
              return
            }
            breakdown.push({
              target,
              ...counts,
              preferenceScore: lower * (target.preferWeight ?? 0),
              avoidancePenalty: upper * (target.avoidWeight ?? 0),
            })
          }
          const curseCount = relics.reduce((sum, relic) => sum + relic.negativeEffects.length, 0)
          const wastedCount = evaluation.occurrences.filter(
            (effect) => effect.status === 'stack-limit',
          ).length
          const cursePenalty = curseCount * input.curseWeight
          const wastePenalty = wastedCount * input.wasteWeight
          const overflowPenalty = overflowCount * overflowWeight
          const score = breakdown.reduce(
            (sum, row) => sum + row.preferenceScore - row.avoidancePenalty,
            -cursePenalty - wastePenalty - overflowPenalty,
          )
          const precedence = orderMembers.size
            ? firstOrderPrecedence(current.map(({ firstOrder }) => firstOrder))
            : []
          const key = JSON.stringify([vesselId, [...bestPossibleIds].sort(compareId), precedence])
          top.add(
            key,
            {
              build: {
                sourceSaveFingerprint: input.sourceSaveFingerprint,
                slotId,
                heroId: input.heroId,
                vesselId,
                mode,
                orderedSlotAssignments: [...bestPossibleIds],
              },
              slotIds: bySlot.map((slot) => slot.id),
              slotTargetHits: current.map(({ targetHits }) => targetHits),
              coveredTargetCount,
              desiredTargetCount: desiredTargetIndices.length,
              targetOccurrenceCount,
              dataVersion: input.dataVersion,
              score: score || 0,
              targets: breakdown,
              curseCount,
              cursePenalty,
              wastedCount,
              wastePenalty,
              overflowCount,
              overflowPenalty,
            },
            matchRank(hitRank, coveredTargetCount, targetOccurrenceCount),
          )
        }
      }
    }
  } catch (error) {
    if (error instanceof InvalidSolveInput) {
      diagnose({ code: 'invalid-input', message: error.message })
      return result('invalid')
    }
    diagnose({ code: 'runtime-error', message: '求解过程中发生错误。' })
    return result('error')
  }
}

export type { SolveStatistics }
