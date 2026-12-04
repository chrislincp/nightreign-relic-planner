import { useId, useMemo } from 'react'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import type { EffectSelector } from '@/domain/effect/types'
import { checkRelicLegality } from '@/domain/relic/legality'
import type { Relic } from '@/domain/relic/types'
import type { SolvedBuild, TargetBreakdown } from '@/domain/solver/types'
import { vesselSlots } from '@/domain/vessel/eligibility'
import type { Vessel } from '@/domain/vessel/types'
import {
  effectStackBadge,
  evaluateBuildUiSummary,
  type AggregatedEffectGroup,
  type OccurrenceUiFlag,
} from '@/features/effects/stack-meta'
import { RelicEffects } from '@/features/inventory/relic-effects'
import { RelicSwatch } from '@/features/inventory/relic-list'
import { PosterButton } from '@/features/poster/poster-dialog'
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
  expanded?: boolean
  onToggleExpand?: () => void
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

function conflictFlagLabel(flag: OccurrenceUiFlag, effectId: number): string | undefined {
  if (flag === 'verified-overflow') return '已确认溢出'
  if (flag === 'first-overridden') return '左槽覆盖'
  if (flag === 'provisional-overflow') {
    return gameRules.effects.get(effectId)?.stackRule === 'capped-per-tier'
      ? '同级不叠'
      : '参考不叠'
  }
  return undefined
}

function conflictGroupReason(group: AggregatedEffectGroup): string {
  if (group.verifiedOverflowCount > 0) return '已确认不叠加'
  if (group.firstOverriddenCount > 0) return '左槽优先覆盖'
  return effectStackBadge(group.definition).shortLabel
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
  expanded = true,
  onToggleExpand,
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
  const rows = useMemo(
    () =>
      build.orderedSlotAssignments.map((id, index) => {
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
          slotIndex: index,
          id,
          relic,
          illegal: relic ? !checkRelicLegality(relic).legal : false,
          kind: position?.kind,
          slotLabel,
          slotShort: position?.kind === 'deep' ? `深${slotNumber}` : `普${slotNumber}`,
          slotColors,
          slotId: solution.slotIds[index],
          hits: slotTargetHits[index],
        }
      }),
    [build.orderedSlotAssignments, instanceById, positions, slotTargetHits, solution.slotIds],
  )
  const uiSummary = useMemo(
    () =>
      evaluateBuildUiSummary(
        rows.map((row) => ({
          slotIndex: row.slotIndex,
          label: row.slotLabel,
          shortLabel: row.slotShort,
          occupied: row.id !== null,
          relic: row.relic,
        })),
        build.heroId,
      ),
    [rows, build.heroId],
  )
  const stackConflictTotal = uiSummary.verifiedOverflowTotal + uiSummary.provisionalOverflowTotal
  const conflictGroups = useMemo(
    () =>
      uiSummary.aggregated.filter(
        (group) =>
          group.verifiedOverflowCount > 0 ||
          group.provisionalOverflowCount > 0 ||
          group.firstOverriddenCount > 0,
      ),
    [uiSummary.aggregated],
  )
  const wrongHeroGroups = useMemo(
    () => uiSummary.aggregated.filter((group) => group.wrongHeroCount > 0),
    [uiSummary.aggregated],
  )
  const hasCustomWeights = solution.targets.some(
    ({ target }) => (target.preferWeight ?? 0) > 0 || (target.avoidWeight ?? 0) > 0,
  )
  const { groups, ambiguousNames } = indexTargetHits(
    solution.targets,
    rows.flatMap(({ relic }) => (relic ? [relic] : [])),
  )

  return (
    <article
      className="result solution-card"
      data-rank={rank}
      data-expanded={expanded}
      data-collapsible={Boolean(onToggleExpand) || undefined}
    >
      <div
        className="solution-card-header"
        onClick={onToggleExpand ? () => onToggleExpand() : undefined}
      >
        <div className="solution-heading-main">
          <div className="solution-heading-title">
            <span className="solution-rank" aria-hidden="true">
              {String(rank).padStart(2, '0')}
            </span>
            <h3>
              <span className="sr-only">{rank}. </span>
              {vesselLabel(build.vesselId)}
            </h3>
            {positions.length > 0 && (
              <span className="slot-dots" aria-hidden="true">
                {positions.map((pos, idx) => {
                  const color =
                    pos.colors === 'any'
                      ? 'any'
                      : pos.colors.length === 1
                        ? pos.colors[0]
                        : 'unknown'
                  return (
                    <span
                      key={pos.id}
                      className="slot-dot"
                      data-kind={pos.kind}
                      data-color={color}
                      data-filled={Boolean(build.orderedSlotAssignments[idx])}
                    />
                  )
                })}
              </span>
            )}
          </div>
          <div className="solution-matches">
            {desiredTargetCount > 0 && (
              <>
                <span className="tag" data-tone="success">
                  覆盖 {coveredTargetCount} / {desiredTargetCount} 组
                </span>
                <span className="tag">目标词条出现 {targetOccurrenceCount} 次</span>
                {maximumHits > 0 && <span className="tag">单件最高命中 {maximumHits} 组</span>}
              </>
            )}
            <span className="tag" data-tone={solution.curseCount === 0 ? 'success' : 'error'}>
              {solution.curseCount === 0 ? '0 负面' : `负面 ${solution.curseCount} 条`}
            </span>
            {stackConflictTotal > 0 && (
              <span className="tag solution-conflict-tag">⚠ 重复不叠 {stackConflictTotal} 处</span>
            )}
            {hasCustomWeights && (
              <span className="tag" data-tone="brass">
                权重分 {solution.score}
              </span>
            )}
          </div>
        </div>
        <div className="solution-header-actions" onClick={(event) => event.stopPropagation()}>
          <button
            type="button"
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
          <PosterButton build={build} instanceById={instanceById} />
          {onToggleExpand && (
            <button
              type="button"
              className="quiet solution-toggle-btn"
              aria-expanded={expanded}
              onClick={onToggleExpand}
            >
              {expanded ? '收起明细' : `展开 ${rows.length} 槽`}
            </button>
          )}
        </div>
      </div>
      {replacingHiddenDeep && <p className="muted">应用此普通方案时会清空当前配装的深夜槽。</p>}
      {checkingNativeAdd && <p className="muted">正在检查游戏预设写入条件…</p>}
      {nativeAddError && (
        <p id={preflightId} className="notice solution-preflight">
          游戏预设预检未通过。{nativeAddError}
        </p>
      )}
      {!expanded && (
        <ul className="solution-compact-strip" role="list" aria-label="配装遗物摘要">
          {rows.map(({ id, relic, illegal, kind, slotLabel, hits, slotId }) => (
            <li
              key={slotId}
              className="solution-compact-chip"
              data-kind={kind}
              data-empty={!id || undefined}
            >
              <span className="solution-compact-slot">{slotLabel}</span>
              {relic && <RelicSwatch relic={relic} />}
              <span className="solution-compact-name">
                {relic ? relicLabel(relic) : id ? '未识别实例' : '空槽'}
              </span>
              {illegal && <span className="relic-illegal-badge">非法</span>}
              {id && requiredIds.includes(id) && (
                <small className="solution-compact-required">
                  必带遗物 #{id.split('/').at(-1)}
                </small>
              )}
              {hits > 0 && <span className="solution-hit-count">+{hits}</span>}
            </li>
          ))}
        </ul>
      )}
      {expanded && (
        <>
          <ol className="solution-relics" role="list" aria-label="配装遗物">
            {rows.map(
              ({ slotIndex, id, relic, illegal, kind, slotLabel, slotColors, hits, slotId }) => (
                <li key={slotId} data-kind={kind}>
                  <div className="solution-slot-heading">
                    <span>{slotLabel}</span>
                    {slotColors && <small>{slotColors}</small>}
                    {hits > 0 && <span className="solution-hit-count">命中 {hits} 组</span>}
                  </div>
                  <div className="solution-relic-name">
                    {relic && <RelicSwatch relic={relic} />}
                    <strong>{relic ? relicLabel(relic) : id ? '未识别实例' : '空槽'}</strong>
                    {illegal && <span className="relic-illegal-badge">非法</span>}
                    {relic && <small className="muted">{colors[relic.color]}</small>}
                    {id && requiredIds.includes(id) && (
                      <small className="muted">必带遗物 #{id.split('/').at(-1)}</small>
                    )}
                  </div>
                  {relic && (
                    <RelicEffects
                      relic={relic}
                      renderMeta={({ effectId, polarity, index: effectIndex }) => {
                        const hits = groups[polarity].get(effectId)
                        const showId = ambiguousNames.has(getEffectLabel(effectId))
                        const flag =
                          polarity === 'positive'
                            ? uiSummary.occurrenceFlags.get(
                                `${slotIndex}:pos:${effectIndex}:${effectId}`,
                              )
                            : undefined
                        const warnLabel = flag ? conflictFlagLabel(flag, effectId) : undefined
                        const wrongHero = flag === 'wrong-hero'
                        if (!hits && !showId && !warnLabel && !wrongHero) return
                        return (
                          <>
                            {hits && (
                              <span className="solution-effect-hit">
                                命中目标 {hits.join('、')}
                              </span>
                            )}
                            {warnLabel && (
                              <span className="solution-effect-warn" data-flag={flag}>
                                {warnLabel}
                              </span>
                            )}
                            {wrongHero && <span className="solution-effect-muted">非当前角色</span>}
                            {showId && <span>#{effectId}</span>}
                          </>
                        )
                      }}
                    />
                  )}
                </li>
              ),
            )}
          </ol>
          {conflictGroups.length > 0 && (
            <div className="solution-conflict-banner" role="note">
              <strong className="solution-conflict-title">
                ⚠ 存在 {stackConflictTotal} 处不可叠加重复
              </strong>
              <ul className="solution-conflict-list">
                {conflictGroups.map((group) => (
                  <li key={group.key}>
                    <span>{group.label.replace(/\s*\n\s*/g, ' ')}</span>
                    <small>
                      {group.sources.map((s) => s.slotLabel).join('、')} ·{' '}
                      {conflictGroupReason(group)}
                    </small>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <details className="solution-details">
            <summary>评分明细</summary>
            <p className="solution-score-note">
              评分 {solution.score} · 负面 {solution.curseCount} 次（−{solution.cursePenalty}
              ），确认浪费 {solution.wastedCount} 次（−{solution.wastePenalty}）
              {solution.overflowCount > 0 &&
                `，叠加溢出 ${solution.overflowCount} 次（−${solution.overflowPenalty}）`}
            </p>
            {solution.targets.length > 0 && (
              <ul>
                {solution.targets.map((target, index) => {
                  const hasDelta = target.preferenceScore > 0 || target.avoidancePenalty > 0
                  return (
                    <li key={index}>
                      {effectLabel(target.target.selector)} · 原始 {target.raw} · 有效{' '}
                      {target.effective}
                      {target.possibleEffective > target.effective &&
                        `–${target.possibleEffective}`}
                      {hasDelta && ` · +${target.preferenceScore} / −${target.avoidancePenalty}`}
                    </li>
                  )
                })}
              </ul>
            )}
            {wrongHeroGroups.length > 0 && (
              <p className="solution-wrong-hero-note">
                跨角色词条（对当前角色不生效）：
                {wrongHeroGroups
                  .map(
                    (g) =>
                      `${g.label.replace(/\s*\n\s*/g, ' ')}（${g.sources.map((s) => s.slotShort).join('、')}）`,
                  )
                  .join('；')}
              </p>
            )}
          </details>
        </>
      )}
    </article>
  )
}
