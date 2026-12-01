import { getEffectLabel } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import type { SolvedBuild } from '@/domain/solver/types'
import { vesselSlots } from '@/domain/vessel/eligibility'
import type { Vessel } from '@/domain/vessel/types'
import { colors, effectLabel, kinds, relicLabel, vesselLabel } from '@/i18n/labels'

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
  return (
    <article className="result">
      <div className="section-heading">
        <h3>
          {rank}. {vesselLabel(build.vesselId)}
        </h3>
        <span className="tag">评分 {solution.score}</span>
      </div>
      <ol>
        {build.orderedSlotAssignments.map((id, index) => {
          const relic = id === null ? undefined : instanceById.get(id)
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
              {relic?.negativeEffects.length ? (
                <small className="muted">
                  {' · 负面 '}
                  {relic.negativeEffects.map((effectId) => getEffectLabel(effectId)).join('、')}
                </small>
              ) : null}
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
