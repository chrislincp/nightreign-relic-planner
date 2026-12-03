import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import { evaluateEffects } from '@/domain/effect/evaluate'
import type { EffectPolarity } from '@/domain/effect/types'
import { Select } from '@/features/controls/select'
import { effectStackBadge } from '@/features/effects/stack-meta'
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

export function hasUnknownEffectRule(effectId: number, polarity: EffectPolarity) {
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
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [addingOr, setAddingOr] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  const orPicker = useRef<HTMLDivElement>(null)
  const advToggle = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (focusOnMount) picker.current?.querySelector<HTMLInputElement>('input')?.focus()
  }, [focusOnMount])

  useLayoutEffect(() => {
    if (addingOr) orPicker.current?.querySelector<HTMLInputElement>('input')?.focus()
  }, [addingOr])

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

  // Same-family sibling suggestions (e.g. Physical Attack +3 -> +4, Art Gauge +0 -> +1) from r5 catalog.
  const sameFamilySiblings = useMemo(() => {
    if (!value.effects.length) return []
    const groups = new Set<string>()
    for (const id of value.effects) {
      const group = gameRules.effects.get(id)?.stackGroup
      if (group) groups.add(group)
    }
    if (!groups.size) return []
    return remainingOptions.filter((id) => {
      const def = gameRules.effects.get(id)
      return def?.stackGroup !== undefined && groups.has(def.stackGroup)
    })
  }, [remainingOptions, value.effects])

  const unknownRule = value.effects.some((id) => hasUnknownEffectRule(id, value.polarity))

  function updateEffects(effects: number[]) {
    const unknown = effects.some((id) => hasUnknownEffectRule(id, value.polarity))
    change({ effects, basis: value.explicitBasis ? value.basis : unknown ? 'raw' : 'effective' })
  }

  function focusPicker() {
    picker.current?.querySelector<HTMLInputElement>('[role="combobox"]')?.focus()
  }

  const hasEffects = value.effects.length > 0
  const targetMode = value.exclude
    ? 'exclude'
    : Number(value.prefer) > 0 && Number(value.min) === 0
      ? 'prefer'
      : 'required'
  const suggestLimitOne =
    !value.exclude &&
    hasEffects &&
    value.effects.every((id) => effectStackBadge(gameRules.effects.get(id)).suggestLimitOne)
  const isMaxOne = !value.exclude && value.max === '1'
  const customRuleTags = [
    ...(value.polarity === 'negative' ? [{ text: '负面', tone: 'danger' }] : []),
    ...(value.exclude ? [{ text: '严格排除', tone: 'danger' }] : []),
    ...(!value.exclude && value.min !== '' && value.min !== '1'
      ? [{ text: value.min === '0' ? '可选(最少0)' : `最少 ≥${value.min}`, tone: 'accent' }]
      : []),
    ...(value.prefer ? [{ text: `优先 +${value.prefer}`, tone: 'brass' }] : []),
    ...(value.avoid ? [{ text: `避免 −${value.avoid}`, tone: 'warn' }] : []),
  ]
  const hasCustomAdvanced = customRuleTags.length > 0

  return (
    <fieldset
      className="target-block target-row-card"
      data-mode={targetMode}
      data-compact={hasEffects}
      data-advanced-open={advancedOpen}
      onInvalid={() => setAdvancedOpen(true)}
    >
      <legend className="sr-only">目标 {index + 1}</legend>

      {hasEffects ? (
        <>
          <div className="target-compact-row">
            <div className="target-compact-main">
              <div className="target-chip-line">
                <span className="target-index" aria-hidden="true">
                  T{index + 1}
                </span>
                <ul aria-label="已选目标词条" className="selected-target-effects">
                  {value.effects.map((id, chipIndex) => {
                    const name = getEffectLabel(id)
                    return (
                      <li key={id} data-or={chipIndex > 0 || undefined}>
                        {chipIndex > 0 && (
                          <em className="target-or-join" aria-hidden="true">
                            或
                          </em>
                        )}
                        <span className="target-chip-body">
                          <span>{sharedNames.has(name) ? `${name} · #${id}` : name}</span>
                          <button
                            type="button"
                            aria-label={`移除词条 ${name}（#${id}）`}
                            onClick={() => {
                              const next = value.effects.filter((item) => item !== id)
                              updateEffects(next)
                              if (next.length === 0) setAddingOr(false)
                              focusPicker()
                            }}
                          >
                            ×
                          </button>
                        </span>
                      </li>
                    )
                  })}
                </ul>
                {remainingOptions.length > 0 && (
                  <button
                    type="button"
                    className="target-add-or"
                    aria-expanded={addingOr}
                    title="向同一目标组追加备选词条（组内任意命中一个即可）"
                    onClick={() => setAddingOr((open) => !open)}
                  >
                    {addingOr ? '收起备选' : '+ 备选'}
                  </button>
                )}
                {offeredVersions.length > 0 && (
                  <button
                    type="button"
                    className="target-add-versions"
                    aria-label="加入同效果的其他版本"
                    title="将同效果的其他等级加入同一目标组（组内任选其一）"
                    onClick={() => {
                      updateEffects([...value.effects, ...offeredVersions])
                      advToggle.current?.focus()
                    }}
                  >
                    + 同版本
                  </button>
                )}
              </div>
              {(customRuleTags.length > 0 || (suggestLimitOne && !value.max)) && (
                <div className="target-meta-line">
                  {customRuleTags.map(({ text, tone }) => (
                    <span key={text} className="target-custom-tag" data-tone={tone}>
                      {text}
                    </span>
                  ))}
                  {suggestLimitOne && !value.max && (
                    <span className="target-cap-hint">参考不叠加 · 建议限 1</span>
                  )}
                </div>
              )}
            </div>

            <div className="target-compact-controls">
              {!value.exclude ? (
                <>
                  <button
                    type="button"
                    className="target-cap-one"
                    aria-pressed={isMaxOne}
                    title="不叠加词条可一键设为最多出现 1 次"
                    onClick={() => change({ max: isMaxOne ? '' : '1' })}
                  >
                    限 1
                  </button>
                  <input
                    type="number"
                    className="target-max-input"
                    aria-label="最多次数"
                    title="自定义最多次数（留空=不限）"
                    min={0}
                    max={100}
                    value={value.max}
                    placeholder="不限"
                    onChange={(event) => change({ max: event.target.value })}
                  />
                </>
              ) : (
                <span className="target-exclude-pill">排除</span>
              )}
              <button
                ref={advToggle}
                type="button"
                className="target-adv-toggle"
                aria-expanded={advancedOpen}
                title="目标高级设置（最少次数、权重、排除、极性、口径）"
                onClick={() => setAdvancedOpen((open) => !open)}
              >
                <span aria-hidden="true">⚙</span>
                {hasCustomAdvanced && <span className="target-adv-dot" aria-hidden="true" />}
                <span className="sr-only">目标高级设置</span>
              </button>
              {onDelete && (
                <button
                  type="button"
                  className="target-remove-icon"
                  aria-label={`移除目标 ${index + 1}`}
                  title={`移除目标 ${index + 1}`}
                  onClick={onDelete}
                >
                  ×
                </button>
              )}
            </div>
          </div>

          {addingOr && (
            <div className="target-or-bar">
              <div className="target-or-input-row">
                <div className="target-or-picker" ref={orPicker}>
                  <EffectPicker
                    key={value.polarity}
                    label="目标词条"
                    hideLabel
                    placeholder={`+ 向 T${index + 1} 追加同组备选词条（任一命中即算）…`}
                    options={remainingOptions}
                    value=""
                    openOnFocus={false}
                    validateQuery
                    onChange={(id) => {
                      updateEffects([...value.effects, Number(id)])
                      setAddingOr(false)
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="target-or-done quiet"
                  onClick={() => setAddingOr(false)}
                >
                  完成
                </button>
              </div>
              {sameFamilySiblings.length > 0 && (
                <div className="target-family-picks">
                  <span className="target-family-label">同系列速加：</span>
                  {sameFamilySiblings.slice(0, 6).map((id) => {
                    const name = getEffectLabel(id)
                    return (
                      <button
                        key={id}
                        type="button"
                        className="target-family-chip"
                        onClick={() => updateEffects([...value.effects, id])}
                      >
                        + {sharedNames.has(name) ? `${name} · #${id}` : name}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="target-empty-row">
          <span className="target-index" aria-hidden="true">
            T{index + 1}
          </span>
          <div className="target-picker-wrap" ref={picker}>
            <EffectPicker
              key={value.polarity}
              label="目标词条"
              hideLabel
              placeholder={
                value.polarity === 'negative' ? '+ 搜索并选择负面词条…' : '+ 搜索并选择目标词条…'
              }
              options={remainingOptions}
              value=""
              openOnFocus={false}
              validateQuery
              onChange={(id) => updateEffects([...value.effects, Number(id)])}
            />
          </div>
          <button
            ref={advToggle}
            type="button"
            className="target-adv-toggle"
            aria-expanded={advancedOpen}
            title="目标高级设置（切换负面词条、排除或权重）"
            onClick={() => setAdvancedOpen((open) => !open)}
          >
            <span aria-hidden="true">⚙</span>
            {hasCustomAdvanced && <span className="target-adv-dot" aria-hidden="true" />}
            <span className="sr-only">目标高级设置</span>
          </button>
          {onDelete && (
            <button
              type="button"
              className="target-remove-icon"
              aria-label={`移除目标 ${index + 1}`}
              title={`移除目标 ${index + 1}`}
              onClick={onDelete}
            >
              ×
            </button>
          )}
        </div>
      )}

      <div className="target-advanced-drawer" hidden={!advancedOpen}>
        <div className="target-drawer-header">
          <span>目标 T{index + 1} 高级规则（默认可不改）</span>
          <button
            type="button"
            className="target-drawer-close quiet"
            onClick={() => setAdvancedOpen(false)}
          >
            收起 ▴
          </button>
        </div>

        <div className="target-drawer-grid">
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
              placeholder="0"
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
              placeholder="0"
              onChange={(event) => change({ avoid: event.target.value })}
            />
          </label>
          <Select
            label="词条类别"
            value={value.polarity}
            onChange={(polarity) => {
              setAddingOr(false)
              change({ polarity, explicitBasis: false, effects: [], basis: 'effective' })
            }}
            options={[
              { value: 'positive', label: '正面' },
              { value: 'negative', label: '负面' },
            ]}
          />
          <div className="target-basis-span">
            <Select
              label="次数口径"
              value={value.basis}
              onChange={(basis) => change({ basis, explicitBasis: true })}
              options={[
                { value: 'effective', label: '已验证有效次数' },
                { value: 'raw', label: '原始出现次数' },
              ]}
            />
          </div>
        </div>

        <div className="target-drawer-footer">
          <label className="check-control target-exclude-check">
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
          {unknownRule && value.basis === 'raw' && !value.exclude && (
            <span className="target-note">按出现次数匹配，生效次数待确认。</span>
          )}
        </div>
      </div>
    </fieldset>
  )
}
