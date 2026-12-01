import { useLayoutEffect, useMemo, useRef } from 'react'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import { evaluateEffects } from '@/domain/effect/evaluate'
import type { EffectPolarity } from '@/domain/effect/types'
import { EffectPicker } from '@/features/inventory/effect-picker'
import './targets.css'

export interface SearchTarget {
  id: string
  polarity: EffectPolarity
  effects: number[]
  explicitBasis?: boolean
  basis: 'raw' | 'effective'
  min: string
  max: string
  prefer: string
  avoid: string
  exclude: boolean
}

export const emptyTarget = (): SearchTarget => ({
  id: crypto.randomUUID(),
  polarity: 'positive',
  effects: [],
  basis: 'effective',
  min: '1',
  max: '',
  prefer: '',
  avoid: '',
  exclude: false,
})

function hasUnknownEffectRule(effectId: number, polarity: EffectPolarity) {
  const status = evaluateEffects([{ effectId, polarity }], gameRules.effects).occurrences[0]?.status
  return status === 'unknown-definition' || status === 'unknown-rule'
}

interface TargetEditorProps {
  value: SearchTarget
  index: number
  options: readonly number[]
  onChange: (target: SearchTarget) => void
  onDelete?: () => void
  focusOnMount?: boolean
}
export function TargetEditor({
  value,
  index,
  options,
  onChange,
  onDelete,
  focusOnMount,
}: TargetEditorProps) {
  const picker = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (focusOnMount) picker.current?.querySelector<HTMLInputElement>('input')?.focus()
  }, [focusOnMount])
  const change = (updates: Partial<SearchTarget>) => onChange({ ...value, ...updates })
  const remainingOptions = useMemo(
    () => options.filter((id) => !value.effects.includes(id)),
    [options, value.effects],
  )
  const sharedNames = useMemo(() => {
    const seen = new Set<string>()
    const repeated = new Set<string>()
    for (const id of options) {
      const name = getEffectLabel(id)
      if (seen.has(name)) repeated.add(name)
      seen.add(name)
    }
    return repeated
  }, [options])
  const relatedIds = new Set(
    gameRules.verifiedStackGroups
      .filter(
        (group) =>
          group.polarity === value.polarity &&
          group.memberEffectIds.some((id) => value.effects.includes(id)),
      )
      .flatMap((group) => group.memberEffectIds),
  )
  const offeredVersions = relatedIds.size ? remainingOptions.filter((id) => relatedIds.has(id)) : []
  const unknownRule = value.effects.some((id) => hasUnknownEffectRule(id, value.polarity))

  function updateEffects(effects: number[]) {
    const unknown = effects.some((id) => hasUnknownEffectRule(id, value.polarity))
    change({ effects, basis: value.explicitBasis ? value.basis : unknown ? 'raw' : 'effective' })
  }

  function focusPicker() {
    picker.current?.querySelector<HTMLInputElement>('[role="combobox"]')?.focus()
  }

  return (
    <fieldset className="target-block">
      <legend>目标 {index + 1}</legend>
      <div ref={picker}>
        <EffectPicker
          key={value.polarity}
          label="目标词条"
          options={remainingOptions}
          value=""
          openOnFocus={false}
          validateQuery
          onChange={(id) => updateEffects([...value.effects, Number(id)])}
        />
      </div>
      {value.effects.length > 0 && (
        <ul aria-label="已选目标词条" className="selected-target-effects">
          {value.effects.map((id) => {
            const name = getEffectLabel(id)
            return (
              <li key={id}>
                <span>{sharedNames.has(name) ? `${name} · #${id}` : name}</span>
                <button
                  type="button"
                  aria-label={`移除词条 ${name}（#${id}）`}
                  onClick={() => {
                    updateEffects(value.effects.filter((item) => item !== id))
                    focusPicker()
                  }}
                >
                  ×
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {offeredVersions.length > 0 && (
        <button
          type="button"
          className="target-add-versions"
          onClick={() => {
            updateEffects([...value.effects, ...offeredVersions])
            focusPicker()
          }}
        >
          加入同效果的其他版本
        </button>
      )}
      {value.polarity === 'negative' && <p className="target-note">筛选负面词条</p>}
      {value.exclude && <p className="target-note">排除包含这些词条的方案</p>}
      {unknownRule && value.basis === 'raw' && !value.exclude && (
        <p className="target-note">按出现次数匹配，生效次数待确认。</p>
      )}
      {(value.effects.length > 0 || value.max) && (
        <label className="target-max">
          最多次数
          <input
            type="number"
            min={0}
            max={100}
            value={value.max}
            placeholder="不限"
            onChange={(event) => change({ max: event.target.value })}
          />
        </label>
      )}
      <details
        className="target-advanced"
        onInvalid={(event) => {
          event.currentTarget.open = true
        }}
      >
        <summary>目标高级设置</summary>
        <div className="target-fields">
          <label>
            词条类别
            <select
              value={value.polarity}
              onChange={(event) =>
                change({
                  polarity: event.target.value === 'negative' ? 'negative' : 'positive',
                  explicitBasis: false,
                  effects: [],
                  basis: 'effective',
                })
              }
            >
              <option value="positive">正面</option>
              <option value="negative">负面</option>
            </select>
          </label>
          <label>
            次数口径
            <select
              value={value.basis}
              onChange={(event) =>
                change({
                  basis: event.target.value === 'raw' ? 'raw' : 'effective',
                  explicitBasis: true,
                })
              }
            >
              <option value="effective">已验证有效次数</option>
              <option value="raw">原始出现次数</option>
            </select>
          </label>
          <label>
            最少次数
            <input
              type="number"
              min={0}
              max={100}
              disabled={value.exclude}
              value={value.min}
              onChange={(event) => change({ min: event.target.value })}
            />
          </label>
          <label>
            优先权重
            <input
              type="number"
              min={0}
              max={10000}
              value={value.prefer}
              onChange={(event) => change({ prefer: event.target.value })}
            />
          </label>
          <label>
            避免权重
            <input
              type="number"
              min={0}
              max={10000}
              value={value.avoid}
              onChange={(event) => change({ avoid: event.target.value })}
            />
          </label>
        </div>
        <label className="check-control">
          <input
            type="checkbox"
            checked={value.exclude}
            onChange={(event) => {
              const exclude = event.target.checked
              change({ exclude, min: exclude ? '' : '1' })
            }}
          />
          排除任何出现
        </label>
      </details>
      {onDelete && (
        <button type="button" className="target-remove" onClick={onDelete}>
          移除目标 {index + 1}
        </button>
      )}
    </fieldset>
  )
}
