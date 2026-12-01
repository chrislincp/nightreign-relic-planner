import { useId } from 'react'
import { collectRelicEffects, evaluateEffects } from '@/domain/effect/evaluate'
import { gameRules } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import { RelicEffects } from '@/features/inventory/relic-effects'
import { effectStatuses, relicLabel } from '@/i18n/labels'
import './summary.css'

interface EquippedSlot {
  label: string
  occupied: boolean
  relic?: Relic
}

interface SummaryProps {
  slots: readonly EquippedSlot[]
  selectedSlot?: number
  heroId: number
  conditions: Readonly<Record<string, boolean>>
  onConditions: (conditions: Record<string, boolean>) => void
}
export function Summary({ slots, selectedSlot, heroId, conditions, onConditions }: SummaryProps) {
  const headingId = useId()
  const effects = slots.map(({ relic }) => (relic ? collectRelicEffects([relic]) : []))
  const offsets = effects.reduce<number[]>(
    (starts, items) => {
      starts.push(starts[starts.length - 1] + items.length)
      return starts
    },
    [0],
  )
  const evaluation = evaluateEffects(effects.flat(), gameRules.effects, {
    heroId,
    conditions,
  })
  const knownConditions = [
    ...new Set(
      evaluation.occurrences.flatMap(
        (item) => gameRules.effects.get(item.effectId)?.conditions ?? [],
      ),
    ),
  ]
  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>词条汇总</h2>
      {selectedSlot === undefined && !slots.some((slot) => slot.occupied) && (
        <p className="muted">尚未装备遗物。</p>
      )}
      {slots.map(({ label, occupied, relic }, slotIndex) => {
        if (selectedSlot === undefined ? !occupied : selectedSlot !== slotIndex) return null
        return (
          <div className="relic-summary-group" key={label}>
            <h3>
              {relic
                ? (gameRules.relicIdentities.get(relic.itemId)?.['zh-CN'] ?? relicLabel(relic))
                : label}
            </h3>
            {relic ? (
              effects[slotIndex].length ? (
                <RelicEffects
                  relic={relic}
                  renderMeta={({ effectId, polarity, index }) => {
                    const polarityOffset =
                      polarity === 'negative' ? relic.positiveEffects.length : 0
                    const item = evaluation.occurrences[offsets[slotIndex] + polarityOffset + index]
                    const count = evaluation.count({ effectId, polarity })
                    const notes: string[] = []
                    if (
                      item &&
                      item.status !== 'unknown-rule' &&
                      item.status !== 'unknown-definition'
                    )
                      notes.push(effectStatuses[item.status])
                    if (count.raw > 1) {
                      const range =
                        count.possibleEffective > count.effective
                          ? `（最多可能 ${count.possibleEffective}）`
                          : ''
                      notes.push(`整套原始 ${count.raw}，已验证生效 ${count.effective}${range}`)
                    }
                    return notes.length ? notes.join(' · ') : null
                  }}
                />
              ) : (
                <p className="muted">无词条</p>
              )
            ) : (
              <p className="muted">{occupied ? '实例待核对' : '空槽位'}</p>
            )}
          </div>
        )
      })}
      {knownConditions.length > 0 && (
        <fieldset className="effect-fields">
          <legend>触发条件</legend>
          {knownConditions.map((condition) => (
            <label key={condition}>
              {condition}
              <select
                value={condition in conditions ? String(conditions[condition]) : ''}
                onChange={(event) => {
                  const next = { ...conditions }
                  if (event.target.value === '') delete next[condition]
                  else next[condition] = event.target.value === 'true'
                  onConditions(next)
                }}
              >
                <option value="">未知</option>
                <option value="true">已触发</option>
                <option value="false">未触发</option>
              </select>
            </label>
          ))}
        </fieldset>
      )}
    </section>
  )
}
