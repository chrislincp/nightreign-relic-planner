import { useId } from 'react'
import { gameRules } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import { RelicEffects } from '@/features/inventory/relic-effects'
import { RelicSwatch } from '@/features/inventory/relic-list'
import { colors, relicLabel } from '@/i18n/labels'
import './summary.css'

interface EquippedSlot {
  label: string
  occupied: boolean
  relic?: Relic
}

interface SummaryProps {
  slots: readonly EquippedSlot[]
  selectedSlot?: number
  embedded?: boolean
}

export function Summary({ slots, selectedSlot, embedded }: SummaryProps) {
  const headingId = useId()
  return (
    <section className={embedded ? 'summary-embedded' : 'panel'} aria-labelledby={headingId}>
      <h2 id={headingId} className={embedded ? 'sr-only' : undefined}>
        词条汇总
      </h2>
      {selectedSlot === undefined && !slots.some((slot) => slot.occupied) && (
        <p className="muted">尚未装备遗物。</p>
      )}
      {slots.map(({ label, occupied, relic }, slotIndex) => {
        if (selectedSlot === undefined ? !occupied : selectedSlot !== slotIndex) return null
        return (
          <div className="relic-summary-group" key={label}>
            <div className="summary-relic-heading">
              {relic && <RelicSwatch relic={relic} />}
              <h3>
                {relic
                  ? (gameRules.relicIdentities.get(relic.itemId)?.['zh-CN'] ?? relicLabel(relic))
                  : label}
              </h3>
              {relic && (
                <span>
                  {relic.color === 'unknown' ? colors.unknown : `${colors[relic.color]}色`}
                </span>
              )}
            </div>
            {relic ? (
              relic.positiveEffects.length || relic.negativeEffects.length ? (
                <RelicEffects relic={relic} />
              ) : (
                <p className="muted">无词条</p>
              )
            ) : (
              <p className="muted">{occupied ? '实例待核对' : '空槽位'}</p>
            )}
          </div>
        )
      })}
    </section>
  )
}
