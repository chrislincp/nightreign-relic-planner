import type { UnlockState } from '@/domain/vessel/types'
import { heroLabel } from '@/i18n/labels'
import { heroPortrait } from './portraits'

interface HeroCardProps {
  heroId: number
  state?: UnlockState
  badge?: number
}

const stateLabels = {
  locked: '未解锁',
  unknown: '解锁待确认',
}

export function HeroCard({ heroId, state, badge }: HeroCardProps) {
  const portrait = heroPortrait(heroId)
  return (
    <span className="hero-card" data-state={state ?? 'unlocked'}>
      {badge !== undefined && badge > 0 && (
        <span className="hero-badge" aria-hidden="true">
          {badge}
        </span>
      )}
      {portrait ? (
        <img className="hero-portrait" src={portrait} alt="" draggable={false} />
      ) : (
        <span className="hero-portrait" aria-hidden="true" />
      )}
      <span className="hero-pedestal" aria-hidden="true" />
      <span className="hero-name">{heroLabel(heroId)}</span>
      {state && state !== 'unlocked' && <span className="hero-state">{stateLabels[state]}</span>}
    </span>
  )
}
