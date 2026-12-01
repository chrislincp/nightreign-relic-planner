import type { UnlockState } from '@/domain/vessel/types'
import { heroLabel } from '@/i18n/labels'
import { heroPortrait } from './portraits'

interface HeroCardProps {
  heroId: number
  name?: string
  state?: UnlockState
}

const stateLabels = {
  locked: '未解锁',
  unknown: '解锁待确认',
}

export function HeroCard({ heroId, name = heroLabel(heroId), state }: HeroCardProps) {
  const portrait = heroPortrait(heroId)
  return (
    <span className="hero-card">
      {portrait ? (
        <img className="hero-portrait" src={portrait} alt="" draggable={false} />
      ) : (
        <span className="hero-portrait" aria-hidden="true" />
      )}
      <span className="hero-name">{name}</span>
      {state && state !== 'unlocked' && <span className="hero-state">{stateLabels[state]}</span>}
    </span>
  )
}
