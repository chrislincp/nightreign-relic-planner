import { useId, useRef } from 'react'
import type { UnlockState } from '@/domain/vessel/types'
import { HeroCard } from './hero-card'

interface HeroPickerProps {
  heroIds: readonly number[]
  heroState: (heroId: number) => UnlockState
  value: number
  onChange: (heroId: number) => void | false
  emptyLabel: string
  allowEmptySelection?: boolean
}

export function HeroPicker({
  heroIds,
  heroState,
  value,
  onChange,
  emptyLabel,
  allowEmptySelection = false,
}: HeroPickerProps) {
  const name = useId()
  const legendId = `${name}-legend`
  const selected = useRef<HTMLInputElement>(null)

  return (
    <fieldset className="hero-picker" role="radiogroup" aria-labelledby={legendId}>
      <legend id={legendId}>出击角色</legend>
      <div className="hero-grid">
        {heroIds.map((id) => (
          <label key={id} className="hero-option">
            <input
              className="hero-radio"
              type="radio"
              name={name}
              value={id}
              ref={value === id ? selected : undefined}
              checked={value === id}
              disabled={id === 0 && !allowEmptySelection}
              onChange={() => {
                if (onChange(id) === false) selected.current?.focus()
              }}
            />
            <HeroCard
              heroId={id}
              name={id === 0 ? emptyLabel : undefined}
              state={id === 0 ? undefined : heroState(id)}
            />
          </label>
        ))}
      </div>
    </fieldset>
  )
}
