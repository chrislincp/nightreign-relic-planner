import legalityData from '../../../data/relic-legality-1.03.5.json'
import { getEffectLabel } from '../effect/catalog'
import type { Relic } from './types'

export type LegalityIssueCode =
  | 'illegal-id-range'
  | 'invalid-item'
  | 'effect-must-empty'
  | 'effect-missing'
  | 'effect-not-in-pool'
  | 'strict-deep-pool-mismatch'
  | 'curse-must-empty'
  | 'curse-required'
  | 'curse-slot-empty'
  | 'curse-not-in-pool'
  | 'curses-not-enough'
  | 'effect-conflict'
  | 'curse-conflict'
  | 'effects-not-sorted'

export interface LegalityIssue {
  readonly code: LegalityIssueCode
  readonly message: string
}

export interface RelicLegalityResult {
  readonly legal: boolean
  readonly issues: readonly LegalityIssue[]
  readonly expectedPositiveOrder?: readonly (number | null)[]
}

const PERMUTATIONS: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]

const [ILLEGAL_MIN, ILLEGAL_MAX] = legalityData.illegalIdRange
const [VALID_MIN, VALID_MAX] = legalityData.validIdRange
const DEEP_POOL_SET = new Set<number>(legalityData.deepPools)
const CURSE_REQUIRED_POOL = legalityData.curseRequiredPool
const CURSE_FREE_DEEP_POOLS = legalityData.curseFreeDeepPools

const poolSetById = new Map<number, ReadonlySet<number>>()
for (const [poolIdText, ids] of Object.entries(legalityData.pools)) {
  poolSetById.set(Number(poolIdText), new Set<number>(ids))
}
const deepCombinedPool = new Set<number>(
  legalityData.deepPools.flatMap((poolId) => [...(poolSetById.get(poolId) ?? [])]),
)

const itemsMap = legalityData.items as Readonly<Record<string, number>>
const effectsMeta = legalityData.effects as Readonly<Record<string, readonly number[]>>
const signatures = legalityData.signatures as readonly (readonly number[])[]

function poolRollableSet(poolId: number): ReadonlySet<number> | undefined {
  if (poolId === -1) return undefined
  if (DEEP_POOL_SET.has(poolId)) return deepCombinedPool
  return poolSetById.get(poolId)
}

function effectNeedsCurse(effectId: number | null): boolean {
  if (effectId === null) return false
  const inRequired = poolSetById.get(CURSE_REQUIRED_POOL)?.has(effectId) ?? false
  if (!inRequired) return false
  return !CURSE_FREE_DEEP_POOLS.some((poolId) => poolSetById.get(poolId)?.has(effectId))
}

function effectLabelText(effectId: number): string {
  return getEffectLabel(effectId).replace(/\s*\n\s*/g, ' ')
}

function effectSlotsOf(
  relic: Relic,
): readonly { positive: number | null; negative: number | null }[] {
  if (relic.effectSlots && relic.effectSlots.length === 3) return relic.effectSlots
  return [0, 1, 2].map((index) => ({
    positive: relic.positiveEffects[index] ?? null,
    negative: relic.negativeEffects[index] ?? null,
  }))
}

/**
 * Evaluate a relic against Regulation 1.03.5 official pool, curse-pairing,
 * compatibilityId conflict, and positive-effect sortId ordering rules.
 */
export function checkRelicLegality(relic: Relic): RelicLegalityResult {
  const issues: LegalityIssue[] = []
  const { itemId } = relic

  if (itemId >= ILLEGAL_MIN && itemId <= ILLEGAL_MAX) {
    issues.push({
      code: 'illegal-id-range',
      message: `遗物模板 ID #${itemId} 位于非正常掉落区间（${ILLEGAL_MIN}–${ILLEGAL_MAX}）。`,
    })
  }

  const sigIndex = itemsMap[String(itemId)]
  const pools = sigIndex !== undefined ? signatures[sigIndex] : undefined
  if (!pools || itemId < VALID_MIN || itemId > VALID_MAX) {
    issues.push({
      code: 'invalid-item',
      message: `遗物模板 ID #${itemId} 不在 1.03.5 合法模板范围内。`,
    })
    return { legal: false, issues }
  }

  const slots = effectSlotsOf(relic)
  const pos: readonly (number | null)[] = [
    slots[0]?.positive ?? null,
    slots[1]?.positive ?? null,
    slots[2]?.positive ?? null,
  ]
  const neg: readonly (number | null)[] = [
    slots[0]?.negative ?? null,
    slots[1]?.negative ?? null,
    slots[2]?.negative ?? null,
  ]

  // 1. Check whether any slot permutation satisfies all 3 positive + 3 curse pool assignments.
  let anySeqValid = false
  let bestSeqIssues: LegalityIssue[] | undefined
  for (const seq of PERMUTATIONS) {
    const seqIssues: LegalityIssue[] = []
    for (let idx = 0; idx < 3; idx++) {
      const slotPos = seq[idx]
      const eff = pos[slotPos]
      const pool = pools[idx]
      if (pool === -1) {
        if (eff !== null) {
          seqIssues.push({
            code: 'effect-must-empty',
            message: `第 ${slotPos + 1} 槽不应存在正面词条（${effectLabelText(eff)}）。`,
          })
        }
      } else if (eff === null) {
        seqIssues.push({
          code: 'effect-missing',
          message: `模板应填满正面槽位，但存在缺失词条。`,
        })
      } else if (!poolRollableSet(pool)?.has(eff)) {
        seqIssues.push({
          code: 'effect-not-in-pool',
          message: `正面词条「${effectLabelText(eff)}」(#${eff}) 不在该模板可掉落池内。`,
        })
      }

      const curse = neg[slotPos]
      const cursePool = pools[idx + 3]
      if (cursePool === -1) {
        if (curse !== null) {
          seqIssues.push({
            code: 'curse-must-empty',
            message: `第 ${slotPos + 1} 槽不支持负面词条，但出现了「${effectLabelText(curse)}」。`,
          })
        }
      } else if (curse === null) {
        if (effectNeedsCurse(eff)) {
          seqIssues.push({
            code: 'curse-required',
            message: `「${eff !== null ? effectLabelText(eff) : ''}」必须伴生负面词条，但对应负面槽为空。`,
          })
        } else {
          seqIssues.push({
            code: 'curse-slot-empty',
            message: `该深夜模板对应槽位应携带负面词条，但负面槽为空。`,
          })
        }
      } else if (!poolRollableSet(cursePool)?.has(curse)) {
        seqIssues.push({
          code: 'curse-not-in-pool',
          message: `负面词条「${effectLabelText(curse)}」(#${curse}) 不在该模板负面池内。`,
        })
      }
    }
    if (seqIssues.length === 0) {
      anySeqValid = true
      break
    }
    if (!bestSeqIssues || seqIssues.length < bestSeqIssues.length) {
      bestSeqIssues = seqIssues
    }
  }

  if (!anySeqValid && bestSeqIssues) {
    issues.push(...bestSeqIssues)
  }

  // 2. Strict deep-pool check: ensure effects have >0 weight in this relic's specific deep pools.
  if (anySeqValid && pools.slice(0, 3).some((pool) => DEEP_POOL_SET.has(pool))) {
    let anyStrict = false
    for (const seq of PERMUTATIONS) {
      let ok = true
      for (let idx = 0; idx < 3; idx++) {
        const slotPos = seq[idx]
        const eff = pos[slotPos]
        const pool = pools[idx]
        const curse = neg[slotPos]
        const cursePool = pools[idx + 3]
        if (pool === -1) {
          if (eff !== null) {
            ok = false
            break
          }
        } else if (eff === null || !poolSetById.get(pool)?.has(eff)) {
          ok = false
          break
        }
        if (cursePool === -1) {
          if (curse !== null) {
            ok = false
            break
          }
        } else if (curse === null || !poolSetById.get(cursePool)?.has(curse)) {
          ok = false
          break
        }
      }
      if (ok) {
        anyStrict = true
        break
      }
    }
    if (!anyStrict) {
      issues.push({
        code: 'strict-deep-pool-mismatch',
        message: '深夜正面词条不属于该模板指定槽位的专属掉落池（池权重为 0）。',
      })
    }
  }

  // 3. Curse count vs deep effects requiring curses.
  const requiredCurseCount = pos.filter((eff) => effectNeedsCurse(eff)).length
  const providedCurseCount = neg.filter((curse) => curse !== null).length
  if (requiredCurseCount > providedCurseCount) {
    issues.push({
      code: 'curses-not-enough',
      message: `需要至少 ${requiredCurseCount} 条伴生负面词条，但仅存在 ${providedCurseCount} 条。`,
    })
  }

  // 4. Single-relic compatibilityId conflict check across all 6 slots.
  const seenConflict = new Map<number, number>()
  for (const [idx, eff] of [...pos, ...neg].entries()) {
    if (eff === null) continue
    const conflictId = effectsMeta[String(eff)]?.[0] ?? -1
    if (conflictId === -1) continue
    const previous = seenConflict.get(conflictId)
    if (previous !== undefined) {
      issues.push({
        code: idx < 3 ? 'effect-conflict' : 'curse-conflict',
        message:
          idx < 3
            ? `同件遗物内存在互斥正面词条：「${effectLabelText(previous)}」与「${effectLabelText(eff)}」。`
            : `同件遗物内存在互斥负面词条：「${effectLabelText(previous)}」与「${effectLabelText(eff)}」。`,
      })
    } else {
      seenConflict.set(conflictId, eff)
    }
  }

  // 5. Official positive-effect sortId ordering check (ascending by overrideEffectId, tiebreak by effectId, empties last).
  const sortable = pos.map((eff) => ({
    eff,
    sortId:
      eff === null
        ? Number.POSITIVE_INFINITY
        : (effectsMeta[String(eff)]?.[1] ?? Number.POSITIVE_INFINITY),
  }))
  const sorted = [...sortable].sort(
    (left, right) =>
      left.sortId - right.sortId ||
      (left.eff ?? Number.POSITIVE_INFINITY) - (right.eff ?? Number.POSITIVE_INFINITY),
  )
  const expectedPositiveOrder = sorted.map((item) => item.eff)
  const isOrderValid = expectedPositiveOrder.every((eff, idx) => eff === pos[idx])
  if (!isOrderValid) {
    const expectedText = expectedPositiveOrder
      .filter((eff): eff is number => eff !== null)
      .map((eff) => effectLabelText(eff))
      .join(' → ')
    issues.push({
      code: 'effects-not-sorted',
      message: `正面词条顺序不符合游戏官方排序规则（正常顺序应为：${expectedText}）。`,
    })
  }

  // Deduplicate identical messages while preserving order.
  const uniqueIssues: LegalityIssue[] = []
  const seenMsg = new Set<string>()
  for (const issue of issues) {
    const key = `${issue.code}:${issue.message}`
    if (seenMsg.has(key)) continue
    seenMsg.add(key)
    uniqueIssues.push(issue)
  }

  return {
    legal: uniqueIssues.length === 0,
    issues: uniqueIssues,
    ...(isOrderValid ? {} : { expectedPositiveOrder }),
  }
}
