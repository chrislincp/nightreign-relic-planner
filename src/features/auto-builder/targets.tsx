import { useId } from 'react'
import { getEffectLabel } from '@/domain/effect/catalog'
import type { EffectPolarity } from '@/domain/effect/types'

export interface SearchTarget {
  polarity: EffectPolarity
  effect: string
  basis: 'raw' | 'effective'
  min: string
  max: string
  prefer: string
  avoid: string
  exclude: boolean
}

export const emptyTarget = (): SearchTarget => ({
  polarity: 'positive',
  effect: '',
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
                effect: '',
              })
            }
          >
            <option value="positive">正面</option>
            <option value="negative">负面</option>
          </select>
        </label>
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
