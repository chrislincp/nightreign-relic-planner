import type { ReactNode } from 'react'
import { getEffectLabel } from '@/domain/effect/catalog'
import type { EffectOccurrence, EffectPolarity } from '@/domain/effect/types'
import type { Relic } from '@/domain/relic/types'
import './relic-effects.css'

interface RelicEffectsProps {
  relic: Relic
  renderMeta?: (effect: EffectOccurrence & { index: number }) => ReactNode
}

export function RelicEffects({ relic, renderMeta }: RelicEffectsProps) {
  if (!relic.positiveEffects.length && !relic.negativeEffects.length) return null
  const slots = relic.effectSlots ?? [
    ...relic.positiveEffects.map((positive) => ({ positive, negative: null })),
    ...relic.negativeEffects.map((negative) => ({ positive: null, negative })),
  ]
  const occurrenceIndex = { positive: 0, negative: 0 }

  function renderEffect(effectId: number, polarity: EffectPolarity) {
    const meta = renderMeta?.({ effectId, polarity, index: occurrenceIndex[polarity]++ })
    return (
      <div className="relic-effect" data-polarity={polarity}>
        <span className="relic-effect-polarity">{polarity === 'positive' ? '正面' : '负面'}</span>
        <div>
          <span className="relic-effect-text">{getEffectLabel(effectId)}</span>
          {meta != null && <small className="relic-effect-meta">{meta}</small>}
        </div>
      </div>
    )
  }

  return (
    <ul className="relic-effects" role="list">
      {slots.map(({ positive, negative }, index) =>
        positive === null && negative === null ? null : (
          <li key={index} className="relic-effect-slot">
            {positive !== null && renderEffect(positive, 'positive')}
            {negative !== null && renderEffect(negative, 'negative')}
          </li>
        ),
      )}
    </ul>
  )
}
