import { useMemo } from 'react'
import { effectChoiceLabel, EffectPicker } from './effect-picker'
import './effect-filter-input.css'

interface EffectFilterInputProps {
  label: string
  options: readonly number[]
  value: readonly number[]
  onChange: (ids: readonly number[]) => void
}

function idOption(query: string) {
  const tokens = query
    .normalize('NFKC')
    .split(/[，,\s]+/)
    .filter(Boolean)
  if (!tokens.length || tokens.some((token) => !/^#?\d+$/.test(token))) return
  const ids = [...new Set(tokens.map((token) => Number(token.replace(/^#/, ''))))]
  if (!ids.every(Number.isSafeInteger)) return
  return {
    value: ids.join(','),
    label:
      ids.length === 1 ? effectChoiceLabel(ids[0]) : '加入 ' + ids.map((id) => '#' + id).join('、'),
  }
}

export function EffectFilterInput({ label, options, value, onChange }: EffectFilterInputProps) {
  const selected = useMemo(() => new Set(value), [value])
  const remaining = useMemo(() => options.filter((id) => !selected.has(id)), [options, selected])

  return (
    <div className="effect-filter-input">
      <EffectPicker
        label={label}
        options={remaining}
        value=""
        placeholder="搜索词条名称，或输入 ID 后回车"
        getInputOption={idOption}
        uncommittedMessage="请从候选中选择词条以应用筛选。"
        onChange={(selection) => {
          const ids = selection.split(',').map(Number)
          onChange([...new Set([...value, ...ids])])
        }}
      />
      {selected.size > 0 && (
        <ul className="effect-filter-selections" role="list" aria-label={label + '已选词条'}>
          {[...selected].map((id) => (
            <li key={id}>
              <span>{effectChoiceLabel(id)}</span>
              <button
                type="button"
                aria-label={`移除${label}词条 #${id}`}
                onClick={() => onChange(value.filter((selected) => selected !== id))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
