import { useId } from 'react'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import type { EffectPolarity } from '@/domain/effect/types'

export interface SearchTarget {
  polarity: EffectPolarity
  scope: 'effect' | 'family'
  effect: string
  family: string
  tier: string
  basis: 'raw' | 'effective'
  min: string
  max: string
  prefer: string
  avoid: string
  exclude: boolean
}

export const emptyTarget = (): SearchTarget => ({
  polarity: 'positive',
  scope: 'effect',
  effect: '',
  family: '',
  tier: '',
  basis: 'effective',
  min: '',
  max: '',
  prefer: '',
  avoid: '',
  exclude: false,
})

interface TargetEditorProps {
  value: SearchTarget
  index: number
  options: readonly number[]
  onChange: (target: SearchTarget) => void
  onDelete: () => void
}
export function TargetEditor({ value, index, options, onChange, onDelete }: TargetEditorProps) {
  const id = useId()
  const change = (updates: Partial<SearchTarget>) => onChange({ ...value, ...updates })
  const choices = gameRules.verifiedStackGroups.filter((group) => group.polarity === value.polarity)
  const selected = choices.find((group) => group.stackGroup === value.family)
  const memberTiers =
    selected?.memberEffectIds.map((effectId) => gameRules.effects.get(effectId)?.tier) ?? []
  const tiers = memberTiers.every((tier) => tier !== undefined)
    ? [...new Set(memberTiers)].sort((a, b) => a - b)
    : []
  return (
    <fieldset className="target-block">
      <legend>目标 {index + 1}</legend>
      <div className="target-fields">
        <label>
          词条类别
          <select
            value={value.polarity}
            onChange={(event) =>
              change({
                polarity: event.target.value === 'negative' ? 'negative' : 'positive',
                scope: 'effect',
                effect: '',
                family: '',
                tier: '',
              })
            }
          >
            <option value="positive">正面</option>
            <option value="negative">负面</option>
          </select>
        </label>
        {!!choices.length && (
          <label>
            目标范围
            <select
              aria-label="目标范围"
              value={value.scope}
              onChange={(event) =>
                change({ scope: event.target.value === 'family' ? 'family' : 'effect' })
              }
            >
              <option value="effect">指定词条 ID</option>
              <option value="family">已核验同族</option>
            </select>
          </label>
        )}
        {value.scope === 'effect' ? (
          <>
            <label>
              目标词条 ID
              <input
                type="number"
                min={0}
                max={4294967295}
                list={id}
                required
                value={value.effect}
                onChange={(event) => change({ effect: event.target.value })}
              />
            </label>
            <datalist id={id}>
              {options.map((effectId) => (
                <option value={effectId} key={effectId}>
                  {getEffectLabel(effectId)}
                </option>
              ))}
            </datalist>
          </>
        ) : (
          <>
            <label>
              词条同族
              <select
                aria-label="词条同族"
                value={value.family}
                required
                onChange={(event) => change({ family: event.target.value, tier: '' })}
              >
                <option value="">选择同族</option>
                {choices.map((group) => (
                  <option key={group.stackGroup} value={group.stackGroup}>
                    {group.localizations['zh-CN'] ?? group.localizations.en ?? group.stackGroup}
                  </option>
                ))}
              </select>
            </label>
            {!!tiers.length && (
              <label>
                同族等级
                <select
                  aria-label="同族等级"
                  value={value.tier}
                  onChange={(event) => change({ tier: event.target.value })}
                >
                  <option value="">所有等级</option>
                  {tiers.map((tier) => (
                    <option key={tier} value={tier}>
                      等级 {tier}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <label>
          次数口径
          <select
            value={value.basis}
            onChange={(event) =>
              change({ basis: event.target.value === 'raw' ? 'raw' : 'effective' })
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
            value={value.min}
            onChange={(event) => change({ min: event.target.value })}
          />
        </label>
        <label>
          最多次数
          <input
            type="number"
            min={0}
            max={100}
            value={value.max}
            onChange={(event) => change({ max: event.target.value })}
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
      <div className="actions">
        <label className="check-control">
          <input
            type="checkbox"
            checked={value.exclude}
            onChange={(event) => change({ exclude: event.target.checked })}
          />
          排除任何出现
        </label>
        <button type="button" onClick={onDelete}>
          移除目标 {index + 1}
        </button>
      </div>
    </fieldset>
  )
}
