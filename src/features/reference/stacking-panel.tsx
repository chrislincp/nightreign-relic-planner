import { useState } from 'react'
import { getEffectLabel } from '@/domain/effect/catalog'
import type { EffectDefinition } from '@/domain/effect/types'
import {
  filterStackEffects,
  relatedStackEffects,
  stackingSource,
  type StackRuleFilter,
} from '@/domain/reference/effect-stacking'
import { effectStackBadge } from '@/features/effects/stack-meta'

const rules = [
  ['all', '全部'],
  ['additive', '可叠加'],
  ['capped', '限 1'],
  ['capped-per-tier', '跨档可叠'],
  ['first', '仅首个生效'],
] as const

function shortRule(definition: EffectDefinition) {
  if (definition.stackRule === 'capped' && definition.cap !== undefined && definition.cap !== 1)
    return '限 ' + definition.cap
  return (
    rules.find(([key]) => key === definition.stackRule)?.[1] ??
    effectStackBadge(definition).shortLabel
  )
}

export function StackingPanel() {
  const [query, setQuery] = useState('')
  const [rule, setRule] = useState<StackRuleFilter>('all')
  const [expandedId, setExpandedId] = useState<number>()
  const effects = filterStackEffects(query, rule)

  return (
    <section className="panel reference-panel reference-stacking" aria-label="词条叠加速查">
      <label>
        <span className="sr-only">搜索词条</span>
        <input
          type="search"
          maxLength={128}
          placeholder="搜词条名称或 ID，例如血量上限"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      <div className="reference-heading">
        <div className="reference-filters" role="group" aria-label="叠加规则">
          {rules.map(([key, text]) => (
            <button
              type="button"
              className="reference-compact-button"
              key={key}
              aria-pressed={rule === key}
              onClick={() => setRule(key)}
            >
              {text}
            </button>
          ))}
        </div>
        <span className="muted" role="status">
          {effects.length} 条
        </span>
      </div>
      {effects.length === 0 && <p className="empty">没有符合条件的词条。</p>}
      <div>
        {effects.map((definition) => {
          const { effectId } = definition
          return (
            <details
              className="reference-stack-entry"
              name="reference-stacking"
              key={effectId}
              onToggle={(event) => {
                const open = event.currentTarget.open
                setExpandedId((previous) =>
                  open ? effectId : previous === effectId ? undefined : previous,
                )
              }}
            >
              <summary>
                <span className="reference-stack-title">
                  <strong>{getEffectLabel(effectId)}</strong>
                  <span className="muted">#{effectId}</span>
                </span>
                <span className="reference-chip" data-tone={stackTone(definition)}>
                  {shortRule(definition)}
                </span>
              </summary>
              {expandedId === effectId && <StackingDetail definition={definition} />}
            </details>
          )
        })}
      </div>
    </section>
  )
}

function StackingDetail({ definition }: { definition: EffectDefinition }) {
  const source = stackingSource(definition.effectId)
  const related = relatedStackEffects(definition)
  const stackBadge = effectStackBadge(definition)
  return (
    <div className="reference-stack-detail">
      <p>{[source, stackBadge.label].filter(Boolean).join(' · ')}</p>
      {related.length > 0 && (
        <>
          <h3>同组或易混词条</h3>
          <ul>
            {related.map((item) => (
              <li key={item.effectId}>
                {getEffectLabel(item.effectId).trim()} · #{item.effectId} ·{' '}
                {[stackingSource(item.effectId), shortRule(item)].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function stackTone({ stackRule }: EffectDefinition) {
  if (stackRule === 'additive') return 'good'
  if (stackRule === 'capped') return 'caution'
  if (stackRule === 'first' || stackRule === 'capped-per-tier') return 'info'
}
