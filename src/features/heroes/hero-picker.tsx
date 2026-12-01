import { useId, useRef } from 'react'
import type { UnlockState } from '@/domain/vessel/types'
import { heroIds } from '@/i18n/labels'
import { HeroCard } from './hero-card'

interface HeroPickerProps {
  heroState: (heroId: number) => UnlockState
  value: number
  onChange: (heroId: number) => void | false
}

export function HeroPicker({ heroState, value, onChange }: HeroPickerProps) {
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
              onChange={() => {
                if (onChange(id) === false) selected.current?.focus()
              }}
            />
            <HeroCard heroId={id} state={heroState(id)} />
          </label>
        ))}
      </div>
    </fieldset>
  )
}
