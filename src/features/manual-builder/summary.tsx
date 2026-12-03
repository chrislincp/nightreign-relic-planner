import { useId, useMemo, useState } from 'react'
import { gameRules } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import {
  effectStackBadge,
  evaluateBuildUiSummary,
  type AggregatedEffectGroup,
} from '@/features/effects/stack-meta'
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
  heroId?: number
  selectedSlot?: number
  embedded?: boolean
  onLocateSlot?: (slotIndex: number) => void
}

function aggregateStatus(group: AggregatedEffectGroup) {
  const count = group.sources.length
  const badge = effectStackBadge(group.definition)
  if (group.wrongHeroCount > 0) {
    return { text: '角色不适用', tone: 'error' as const }
  }
  if (group.verifiedOverflowCount > 0) {
    const cap = group.definition?.cap ?? 1
    return { text: `已确认溢出 · 生效 ${cap}/${count}`, tone: 'warning' as const }
  }
  if (group.firstOverriddenCount > 0) {
    return { text: `左槽覆盖 · 冲突 ×${count}`, tone: 'deep' as const }
  }
  if (group.provisionalOverflowCount > 0) {
    return { text: `社区参考不叠 · ×${count}`, tone: 'provisional-warn' as const }
  }
  if (count > 1) {
    if (badge.tone === 'verified-ok') return { text: `已确认可叠加 ×${count}`, tone: 'ok' as const }
    if (badge.tone === 'provisional-ok')
      return { text: `参考可叠加 ×${count}`, tone: 'provisional-ok' as const }
    return { text: `重复 ×${count} · 待核验`, tone: 'muted' as const }
  }
  return { text: `×1 · ${badge.shortLabel}`, tone: 'muted' as const }
}

export function Summary({ slots, heroId, selectedSlot, embedded, onLocateSlot }: SummaryProps) {
  const headingId = useId()
  const [view, setView] = useState<'by-slot' | 'aggregate'>('by-slot')
  const hasEquipped = slots.some((slot) => slot.occupied)
  const uiSummary = useMemo(
    () =>
      evaluateBuildUiSummary(
        slots.map((slot, slotIndex) => ({
          slotIndex,
          label: slot.label,
          shortLabel: slotIndex < 3 ? `普${slotIndex + 1}` : `深${slotIndex - 2}`,
          occupied: slot.occupied,
          relic: slot.relic,
        })),
        heroId,
      ),
    [slots, heroId],
  )
  const showAggregateToggle = selectedSlot === undefined && hasEquipped
  const activeView = showAggregateToggle ? view : 'by-slot'
  const alertCount =
    uiSummary.verifiedOverflowTotal + uiSummary.provisionalOverflowTotal + uiSummary.wrongHeroTotal

  return (
    <section className={embedded ? 'summary-embedded' : 'panel'} aria-labelledby={headingId}>
      <h2 id={headingId} className={embedded ? 'sr-only' : undefined}>
        词条汇总
      </h2>
      {showAggregateToggle && (
        <div className="summary-view-bar">
          <div className="summary-view-switch" role="group" aria-label="词条汇总视图">
            <button
              type="button"
              aria-pressed={activeView === 'by-slot'}
              onClick={() => setView('by-slot')}
            >
              按槽位明细
            </button>
            <button
              type="button"
              aria-pressed={activeView === 'aggregate'}
              onClick={() => setView('aggregate')}
            >
              按词条聚合
              {alertCount > 0 && (
                <span className="summary-alert-dot" aria-hidden="true">
                  {alertCount}
                </span>
              )}
            </button>
          </div>
          {uiSummary.curses.length > 0 && (
            <span className="summary-curse-pill">⚠ {uiSummary.curses.length} 负面</span>
          )}
        </div>
      )}
      {selectedSlot === undefined && !hasEquipped && <p className="muted">尚未装备遗物。</p>}

      {activeView === 'aggregate' ? (
        <div className="summary-aggregate">
          <div className="summary-aggregate-list">
            {uiSummary.aggregated.map((group) => {
              const status = aggregateStatus(group)
              return (
                <div key={group.key} className="aggregate-row" data-tone={status.tone}>
                  <div className="aggregate-row-head">
                    <span className="aggregate-label">{group.label}</span>
                    <span className="aggregate-status" data-tone={status.tone}>
                      {status.text}
                    </span>
                  </div>
                  <div className="aggregate-sources">
                    {group.sources.map((source, idx) =>
                      onLocateSlot ? (
                        <button
                          key={`${source.slotIndex}-${idx}`}
                          type="button"
                          className="source-slot-chip"
                          data-flag={source.flag}
                          onClick={() => onLocateSlot(source.slotIndex)}
                          title={`点击定位左侧 ${source.slotLabel}`}
                        >
                          <span className="source-slot-code">{source.slotShort}</span>
                          <span>{source.relicName}</span>
                        </button>
                      ) : (
                        <span
                          key={`${source.slotIndex}-${idx}`}
                          className="source-slot-chip"
                          data-flag={source.flag}
                        >
                          <span className="source-slot-code">{source.slotShort}</span>
                          <span>{source.relicName}</span>
                        </span>
                      ),
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {uiSummary.curses.length > 0 && (
            <div className="aggregate-curses">
              <div className="aggregate-curses-title">
                整套负面词条（{uiSummary.curses.length}）
              </div>
              {uiSummary.curses.map((curse, idx) => (
                <div
                  key={`${curse.slotIndex}-${curse.effectId}-${idx}`}
                  className="aggregate-curse"
                >
                  <span>⚠ {curse.label}</span>
                  {onLocateSlot ? (
                    <button
                      type="button"
                      className="source-slot-chip curse-source-chip"
                      onClick={() => onLocateSlot(curse.slotIndex)}
                    >
                      {curse.slotShort} · {curse.relicName}
                    </button>
                  ) : (
                    <span className="source-slot-chip curse-source-chip">
                      {curse.slotShort} · {curse.relicName}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        slots.map(({ label, occupied, relic }, slotIndex) => {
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
        })
      )}
    </section>
  )
}
