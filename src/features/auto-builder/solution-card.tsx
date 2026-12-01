import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import { collectRelicEffects } from '@/domain/effect/evaluate'
import type { EffectOccurrence, EffectSelector } from '@/domain/effect/types'
import type { Relic } from '@/domain/relic/types'
import type { SolvedBuild, TargetBreakdown } from '@/domain/solver/types'
import { vesselSlots } from '@/domain/vessel/eligibility'
import type { Vessel } from '@/domain/vessel/types'
import { RelicEffects } from '@/features/inventory/relic-effects'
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
  onApply: (solution: SolvedBuild) => void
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

function targetStatus({ raw, effective, possibleEffective, target }: TargetBreakdown) {
  if (raw === 0) return target.excludeRaw ? '已排除' : '未命中'
  const equipped = `已装备 ${raw} 次`
  if (possibleEffective === effective) return `${equipped} · 生效 ${effective} 次`
  if (effective === 0) return `${equipped} · 生效次数待确认`
  return `${equipped} · 确认生效 ${effective} 次，最多可能 ${possibleEffective} 次`
}

interface TargetMatchesProps {
  occurrences: readonly EffectOccurrence[]
  targets: readonly TargetBreakdown[]
}

function TargetMatches({ occurrences, targets }: TargetMatchesProps) {
  return (
    <ul className="solution-targets" role="list" aria-label="目标匹配">
      {targets.map((entry, index) => {
        const { selector } = entry.target
        const choices = new Set(targetEffectIds(selector))
        const nameCounts = new Map<string, number>()
        for (const id of choices) {
          const name = getEffectLabel(id)
          nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
        }
        const matches = new Map<number, number>()
        for (const { effectId, polarity } of occurrences) {
          if (polarity === selector.polarity && choices.has(effectId)) {
            matches.set(effectId, (matches.get(effectId) ?? 0) + 1)
          }
        }
        return (
          <li key={index}>
            <div className="solution-target-heading">
              <strong>目标 {index + 1}</strong>
              <span>{targetStatus(entry)}</span>
            </div>
            {matches.size ? (
              <ul className="solution-target-hits" role="list" aria-label="实际命中的词条">
                {[...matches].map(([id, count]) => {
                  const name = getEffectLabel(id)
                  return (
                    <li key={id} data-polarity={selector.polarity}>
                      {name}
                      {(nameCounts.get(name) ?? 0) > 1 && ` · #${id}`}
                      {count > 1 && ` ×${count}`}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p>{effectLabel(selector)}</p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function SolutionCard({
  solution,
  rank,
  vessel,
  instanceById,
  requiredIds,
  replacingHiddenDeep,
  disabled,
  onApply,
}: SolutionCardProps) {
  const { build } = solution
  const positions = vessel ? vesselSlots(vessel, build.mode) : []
  const equippedRelics = build.orderedSlotAssignments.map((id) =>
    id === null ? undefined : instanceById.get(id),
  )
  return (
    <article className="result">
      <div className="section-heading">
        <h3>
          {rank}. {vesselLabel(build.vesselId)}
        </h3>
        <span className="tag">评分 {solution.score}</span>
      </div>
      {solution.targets.length > 0 && (
        <TargetMatches
          occurrences={collectRelicEffects(equippedRelics.filter((relic) => relic !== undefined))}
          targets={solution.targets}
        />
      )}
      <ol>
        {build.orderedSlotAssignments.map((id, index) => {
          const relic = equippedRelics[index]
          const position = positions[index]
          const slotNumber = position?.kind === 'deep' ? index - 2 : index + 1
          const allowedColors = position?.colors
          const slotColors =
            allowedColors === 'any'
              ? '任意颜色'
              : allowedColors?.map((color) => `${colors[color]}色`).join(' / ')
          return (
            <li key={solution.slotIds[index]}>
              {position && (
                <strong>
                  {kinds[position.kind]}槽 {slotNumber} · {slotColors}
                  {' · '}
                </strong>
              )}
              {relic ? `${relicLabel(relic)}（${colors[relic.color]}）` : '未识别实例'}
              {id && requiredIds.includes(id) && (
                <small className="muted"> · 必带遗物 #{id.split('/').at(-1)}</small>
              )}
              {relic && <RelicEffects relic={relic} />}
            </li>
          )
        })}
      </ol>
      <details>
        <summary>评分明细</summary>
        <p>
          诅咒 {solution.curseCount} 次（−{solution.cursePenalty}），确认浪费 {solution.wastedCount}{' '}
          次（−{solution.wastePenalty}）
        </p>
        <ul>
          {solution.targets.map((target, index) => (
            <li key={index}>
              {effectLabel(target.target.selector)} · 原始 {target.raw} · 有效 {target.effective}
              {target.possibleEffective > target.effective && `–${target.possibleEffective}`} · +
              {target.preferenceScore} / −{target.avoidancePenalty}
            </li>
          ))}
        </ul>
      </details>
      {replacingHiddenDeep && <p className="muted">应用此普通方案时会清空当前配装的深夜槽。</p>}
      <button disabled={disabled} onClick={() => onApply(solution)}>
        应用方案
      </button>
    </article>
  )
}
