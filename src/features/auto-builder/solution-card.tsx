import { useId } from 'react'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import type { EffectSelector } from '@/domain/effect/types'
import type { Relic } from '@/domain/relic/types'
import type { SolvedBuild, TargetBreakdown } from '@/domain/solver/types'
import { vesselSlots } from '@/domain/vessel/eligibility'
import type { Vessel } from '@/domain/vessel/types'
import { RelicEffects } from '@/features/inventory/relic-effects'
import { RelicSwatch } from '@/features/inventory/relic-list'
import { colors, effectLabel, kinds, relicLabel, vesselLabel } from '@/i18n/labels'
import './solution-card.css'

interface SolutionCardProps {
  solution: SolvedBuild
  rank: number
  vessel: Vessel | undefined
  instanceById: ReadonlyMap<string, Relic>
  requiredIds: readonly string[]
  replacingHiddenDeep: boolean
  disabled: boolean
  checkingNativeAdd: boolean
  nativeAddError?: string
  savedLocal?: boolean
  onApply: () => void
  onSaveLocal?: () => void
}

function targetEffectIds(selector: EffectSelector): readonly number[] {
  if ('effectId' in selector) return [selector.effectId]
  if ('effectIds' in selector) return selector.effectIds
  const family = gameRules.verifiedStackGroups.find(
    (group) => group.polarity === selector.polarity && group.stackGroup === selector.stackGroup,
  )
  return (family?.memberEffectIds ?? []).filter((id) => {
    if (!selector.tiers) return true
    const tier = gameRules.effects.get(id)?.tier
    return tier !== undefined && selector.tiers.includes(tier)
  })
}

function indexTargetHits(targets: readonly TargetBreakdown[], relics: readonly Relic[]) {
  const groups = {
    positive: new Map<number, number[]>(),
    negative: new Map<number, number[]>(),
  }
  const seenNames = new Set<string>()
  const ambiguousNames = new Set<string>()
  const seenIds = new Set<number>()

  function trackName(id: number) {
    if (seenIds.has(id)) return
    seenIds.add(id)
    const name = getEffectLabel(id)
    if (seenNames.has(name)) ambiguousNames.add(name)
    seenNames.add(name)
  }

  for (const relic of relics) {
    relic.positiveEffects.forEach(trackName)
    relic.negativeEffects.forEach(trackName)
  }

  targets.forEach(({ target }, index) => {
    const { selector, excludeRaw, min, preferWeight } = target
    // Match the solver's per-slot hit counts, which measure raw desired matches.
    const desired = !excludeRaw && ((min ?? 0) > 0 || (preferWeight ?? 0) > 0)
    for (const id of targetEffectIds(selector)) {
      trackName(id)
      if (!desired) continue
      const byEffect = groups[selector.polarity]
      const hits = byEffect.get(id)
      if (hits) hits.push(index + 1)
      else byEffect.set(id, [index + 1])
    }
  })

  return { groups, ambiguousNames }
}

export function SolutionCard({
  solution,
  rank,
  vessel,
  instanceById,
  requiredIds,
  replacingHiddenDeep,
  disabled,
  checkingNativeAdd,
  nativeAddError,
  savedLocal = false,
  onApply,
  onSaveLocal,
}: SolutionCardProps) {
  const preflightId = useId()
  const preflightDescription = nativeAddError ? preflightId : undefined
  const actionsDisabled = disabled || checkingNativeAdd
  const { build, slotTargetHits, coveredTargetCount, desiredTargetCount, targetOccurrenceCount } =
    solution
  const maximumHits = Math.max(0, ...slotTargetHits)
  const positions = vessel ? vesselSlots(vessel, build.mode) : []
  const rows = build.orderedSlotAssignments.map((id, index) => {
    const relic = id === null ? undefined : instanceById.get(id)
    const position = positions[index]
    const slotNumber = position?.kind === 'deep' ? index - 2 : index + 1
    const slotLabel = position ? `${kinds[position.kind]}槽 ${slotNumber}` : `槽 ${index + 1}`
    const allowedColors = position?.colors
    const slotColors =
      allowedColors === 'any'
        ? '任意颜色'
        : allowedColors?.map((color) => `${colors[color]}色`).join(' / ')
    return {
      id,
      relic,
      kind: position?.kind,
      slotLabel,
      slotColors,
      slotId: solution.slotIds[index],
      hits: slotTargetHits[index],
    }
  })
  const { groups, ambiguousNames } = indexTargetHits(
    solution.targets,
    rows.flatMap(({ relic }) => (relic ? [relic] : [])),
  )

  return (
    <article className="result solution-card" data-rank={rank}>
      <div className="section-heading">
        <div className="solution-heading-title">
          <span className="solution-rank" aria-hidden="true">
            {String(rank).padStart(2, '0')}
          </span>
          <h3>
            <span className="sr-only">{rank}. </span>
            {vesselLabel(build.vesselId)}
          </h3>
        </div>
        {desiredTargetCount > 0 && (
          <div className="solution-matches">
            <span className="tag" data-tone="success">
              覆盖 {coveredTargetCount} / {desiredTargetCount} 组
            </span>
            <span className="tag">目标词条出现 {targetOccurrenceCount} 次</span>
            {maximumHits > 0 && <span className="tag">单件最高命中 {maximumHits} 组</span>}
          </div>
        )}
      </div>
      <ol className="solution-relics" role="list" aria-label="配装遗物">
        {rows.map(({ id, relic, kind, slotLabel, slotColors, hits, slotId }) => (
          <li key={slotId} data-kind={kind}>
            <div className="solution-slot-heading">
              <span>{slotLabel}</span>
              {slotColors && <small>{slotColors}</small>}
              {hits > 0 && <span className="solution-hit-count">命中 {hits} 组</span>}
            </div>
            <div className="solution-relic-name">
              {relic && <RelicSwatch relic={relic} />}
              <strong>{relic ? relicLabel(relic) : id ? '未识别实例' : '空槽'}</strong>
              {relic && <small className="muted">{colors[relic.color]}</small>}
              {id && requiredIds.includes(id) && (
                <small className="muted">必带遗物 #{id.split('/').at(-1)}</small>
              )}
            </div>
            {relic && (
              <RelicEffects
                relic={relic}
                renderMeta={({ effectId, polarity }) => {
                  const hits = groups[polarity].get(effectId)
                  const showId = ambiguousNames.has(getEffectLabel(effectId))
                  if (!hits && !showId) return
                  return (
                    <>
                      {hits && (
                        <span className="solution-effect-hit">命中目标 {hits.join('、')}</span>
                      )}
                      {showId && <span>#{effectId}</span>}
                    </>
                  )
                }}
              />
            )}
          </li>
        ))}
      </ol>
      <details className="solution-details">
        <summary>评分明细</summary>
        <p>
          评分 {solution.score} · 诅咒 {solution.curseCount} 次（−{solution.cursePenalty}
          ），确认浪费 {solution.wastedCount} 次（−{solution.wastePenalty}）
        </p>
        {solution.targets.length > 0 && (
          <ul>
            {solution.targets.map((target, index) => (
              <li key={index}>
                {effectLabel(target.target.selector)} · 原始 {target.raw} · 有效 {target.effective}
                {target.possibleEffective > target.effective && `–${target.possibleEffective}`} · +
                {target.preferenceScore} / −{target.avoidancePenalty}
              </li>
            ))}
          </ul>
        )}
      </details>
      {replacingHiddenDeep && <p className="muted">应用此普通方案时会清空当前配装的深夜槽。</p>}
      {checkingNativeAdd && <p className="muted">正在检查游戏预设写入条件…</p>}
      {nativeAddError && (
        <p id={preflightId} className="notice solution-preflight">
          游戏预设预检未通过。{nativeAddError}
        </p>
      )}
      <div className="actions">
        <button
          className="primary"
          disabled={actionsDisabled}
          aria-describedby={preflightDescription}
          onClick={onApply}
        >
          应用方案
        </button>
        {onSaveLocal && (
          <button
            type="button"
            disabled={actionsDisabled || savedLocal}
            aria-describedby={preflightDescription}
            onClick={onSaveLocal}
          >
            {savedLocal ? '已存为本地预设' : '直接存为本地预设'}
          </button>
        )}
      </div>
    </article>
  )
}
