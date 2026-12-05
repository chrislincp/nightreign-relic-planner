import { useMemo, useState } from 'react'
import { getEffectLabel } from '@/domain/effect/catalog'
import type { EffectDefinition } from '@/domain/effect/types'
import {
  filterStackEffects,
  relatedStackEffects,
  stackingSource,
  type StackRuleFilter,
} from '@/domain/reference/effect-stacking'
import { effectStackBadge } from '@/features/effects/stack-meta'

interface StackingPanelProps {
  hasSave?: boolean
  onSearchEffect?: (effectId: number) => void
}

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

export function StackingPanel({ hasSave = false, onSearchEffect }: StackingPanelProps) {
  const [query, setQuery] = useState('')
  const [rule, setRule] = useState<StackRuleFilter>('all')
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<number>>(() => new Set())
  const ruleCounts = useMemo(
    () =>
      Object.fromEntries(rules.map(([key]) => [key, filterStackEffects('', key).length])) as Record<
        StackRuleFilter,
        number
      >,
    [],
  )
  const effects = filterStackEffects(query, rule)

  return (
    <section className="panel reference-panel reference-stacking" aria-label="词条叠加速查">
      <label>
        <span className="sr-only">搜索词条</span>
        <input
          type="search"
          maxLength={128}
          placeholder="搜词条名称或 ID，例如血量上限、#6610400"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      <div className="reference-heading">
        <div className="reference-filters" role="group" aria-label="叠加规则">
          {rules.map(([key, text]) => (
            <button
              type="button"
              className="reference-compact-button btn-count-host"
              key={key}
              aria-pressed={rule === key}
              onClick={() => setRule(key)}
            >
              {text}
              <span className="btn-count" aria-hidden="true">
                {ruleCounts[key]}
              </span>
            </button>
          ))}
        </div>
        <span className="muted" role="status">
          {effects.length} 条
        </span>
      </div>
      {effects.length === 0 && (
        <div className="empty empty-with-action">
          <p>没有符合条件的词条。</p>
          {(query || rule !== 'all') && (
            <button
              type="button"
              className="reference-compact-button"
              onClick={() => {
                setQuery('')
                setRule('all')
              }}
            >
              清空筛选
            </button>
          )}
        </div>
      )}
      <div>
        {effects.map((definition) => {
          const { effectId } = definition
          const open = expandedIds.has(effectId)
          return (
            <details
              className="reference-stack-entry"
              key={effectId}
              open={open}
              onToggle={(event) => {
                const isOpen = event.currentTarget.open
                setExpandedIds((previous) => {
                  if (isOpen === previous.has(effectId)) return previous
                  const next = new Set(previous)
                  if (isOpen) next.add(effectId)
                  else next.delete(effectId)
                  return next
                })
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
              {open && (
                <StackingDetail
                  definition={definition}
                  hasSave={hasSave}
                  onSearchEffect={onSearchEffect}
                />
              )}
            </details>
          )
        })}
      </div>
    </section>
  )
}

function StackingDetail({
  definition,
  hasSave,
  onSearchEffect,
}: {
  definition: EffectDefinition
  hasSave: boolean
  onSearchEffect?: (effectId: number) => void
}) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const source = stackingSource(definition.effectId)
  const related = relatedStackEffects(definition)
  const stackBadge = effectStackBadge(definition)
  return (
    <div className="reference-stack-detail">
      <div className="reference-stack-detail-row">
        <p>{[source, stackBadge.label].filter(Boolean).join(' · ')}</p>
        <div className="reference-stack-actions">
          <button
            type="button"
            className="quiet copy-btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(String(definition.effectId))
                setCopyStatus('copied')
              } catch {
                setCopyStatus('failed')
              }
            }}
          >
            {copyStatus === 'copied' ? '已复制 ID' : `复制 #${definition.effectId}`}
          </button>
          {copyStatus === 'failed' && <span role="status">复制失败，可手动复制上方 ID。</span>}
          {onSearchEffect && (
            <button
              type="button"
              className="copy-btn"
              onClick={() => onSearchEffect(definition.effectId)}
            >
              {hasSave ? '去仓库筛选' : '仓库筛选（需导入存档）'}
            </button>
          )}
        </div>
      </div>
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
