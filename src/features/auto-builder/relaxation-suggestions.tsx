import { useId } from 'react'
import { getEffectLabel } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import { RelicEffects } from '@/features/inventory/relic-effects'
import { RelicSwatch } from '@/features/inventory/relic-list'
import { relicLabel } from '@/i18n/labels'
import type { Relaxation, suggestedRelaxations } from './relaxations'
import './relaxation-suggestions.css'

interface RelaxationSuggestionsProps {
  suggestions: ReturnType<typeof suggestedRelaxations>
  instanceById: ReadonlyMap<string, Relic>
  onChange: (change: Relaxation) => void
}

export function RelaxationSuggestions({
  suggestions: { general, required, targetGroups },
  instanceById,
  onChange,
}: RelaxationSuggestionsProps) {
  const id = useId()
  if (!general.length && !required.length && !targetGroups.length) {
    return <p className="muted">请检查槽位颜色、目标次数和排除项。</p>
  }

  const idsByName = new Map<string, Set<number>>()
  for (const { target } of targetGroups) {
    for (const effectId of target.effects) {
      const name = getEffectLabel(effectId)
      const ids = idsByName.get(name)
      if (ids) ids.add(effectId)
      else idsByName.set(name, new Set([effectId]))
    }
  }

  return (
    <div className="relaxation-suggestions">
      {general.length > 0 && (
        <section aria-labelledby={id + '-general'}>
          <h4 id={id + '-general'}>搜索设置</h4>
          <div className="relaxation-actions">
            {general.map((change) => (
              <button key={change.kind} type="button" onClick={() => onChange(change)}>
                {change.label}
              </button>
            ))}
          </div>
        </section>
      )}
      {required.length > 0 && (
        <section aria-labelledby={id + '-required'}>
          <h4 id={id + '-required'}>必带遗物</h4>
          <ul className="relaxation-cards" role="list">
            {required.map((change) => {
              const relic = instanceById.get(change.instanceId)
              const instance = change.instanceId.split('/').at(-1)
              const name = relic ? relicLabel(relic) : '未识别遗物'
              return (
                <li key={change.instanceId} className="relaxation-card">
                  <div className="relaxation-relic-title">
                    {relic && <RelicSwatch relic={relic} />}
                    <h5>{name}</h5>
                  </div>
                  <small className="muted">实例 #{instance}</small>
                  {relic && <RelicEffects relic={relic} />}
                  <div className="relaxation-actions">
                    <button
                      type="button"
                      aria-label={`取消必带遗物 ${name}（实例 #${instance}）`}
                      onClick={() => onChange(change)}
                    >
                      取消必带
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {targetGroups.length > 0 && (
        <section aria-labelledby={id + '-targets'}>
          <h4 id={id + '-targets'}>目标词条</h4>
          <ul className="relaxation-cards" role="list">
            {targetGroups.map(({ target, index, changes }) => {
              const heading = `目标 ${index + 1}`
              const polarity = target.polarity === 'positive' ? '正面词条' : '负面词条'
              return (
                <li key={target.id} className="relaxation-card">
                  <h5>{heading}</h5>
                  <small className="muted">
                    {polarity}
                    {target.effects.length > 1 &&
                      (target.exclude ? ' · 出现任一词条即排除方案' : ' · 以下词条任选其一')}
                  </small>
                  <ul className="relaxation-target-effects" data-polarity={target.polarity}>
                    {target.effects.map((effectId) => {
                      const name = getEffectLabel(effectId)
                      return (
                        <li key={effectId}>
                          {name}
                          {(idsByName.get(name)?.size ?? 0) > 1 && (
                            <small className="muted"> · #{effectId}</small>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                  <div className="relaxation-actions">
                    {changes.map((change) => (
                      <button
                        key={change.label}
                        type="button"
                        aria-label={heading + ' · ' + change.label}
                        onClick={() => onChange(change)}
                      >
                        {change.label}
                      </button>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
