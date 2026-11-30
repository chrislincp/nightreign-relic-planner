import { collectRelicEffects, evaluateEffects } from '@/domain/effect/evaluate'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import { effectStatuses } from '@/i18n/labels'

interface SummaryProps {
  relics: readonly Relic[]
  heroId: number
  conditions: Readonly<Record<string, boolean>>
  onConditions: (conditions: Record<string, boolean>) => void
}
export function Summary({ relics, heroId, conditions, onConditions }: SummaryProps) {
  const evaluation = evaluateEffects(collectRelicEffects(relics), gameRules.effects, {
    heroId,
    conditions,
  })
  const grouped = new Map<string, (typeof evaluation.occurrences)[number][]>()
  for (const item of evaluation.occurrences) {
    const key = item.polarity + '/' + item.effectId
    const existing = grouped.get(key)
    if (existing) existing.push(item)
    else grouped.set(key, [item])
  }
  const knownConditions = [
    ...new Set(
      evaluation.occurrences.flatMap(
        (item) => gameRules.effects.get(item.effectId)?.conditions ?? [],
      ),
    ),
  ]
  return (
    <section className="panel">
      <h2>词条汇总</h2>
      {!grouped.size ? (
        <p className="muted">放入遗物后显示词条与叠加情况。</p>
      ) : (
        <ul className="summary-list">
          {[...grouped].map(([key, occurrences]) => {
            const { effectId, polarity } = occurrences[0]
            const count = evaluation.count({ effectId, polarity })
            const reasons = [...new Set(occurrences.map((item) => effectStatuses[item.status]))]
            return (
              <li data-polarity={polarity} key={key}>
                <div>
                  <strong>{getEffectLabel(effectId)}</strong>
                  <span>{polarity === 'negative' ? '负面' : '正面'}</span>
                </div>
                <div className="muted">
                  原始 {count.raw} · 已验证生效 {count.effective}
                  {count.possibleEffective > count.effective &&
                    `（最多可能 ${count.possibleEffective}）`}
                </div>
                <small>{reasons.join('、')}</small>
              </li>
            )
          })}
        </ul>
      )}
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
