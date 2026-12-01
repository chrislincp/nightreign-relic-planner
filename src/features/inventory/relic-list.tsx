import { useId, useRef, useState } from 'react'
import { getEffectLabel } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import { colors, kinds, qualities, relicLabel } from '@/i18n/labels'

const rowHeight = 80
const rendered = 16
const overscan = 4

function effectPreview(relic: Relic): string {
  const positive = relic.positiveEffects.map((id) => getEffectLabel(id)).join('、')
  const negative = relic.negativeEffects.map((id) => getEffectLabel(id)).join('、')
  return [positive && `正面 · ${positive}`, negative && `负面 · ${negative}`]
    .filter(Boolean)
    .join(' ｜ ')
}

export function RelicSwatch({ relic }: { relic: Relic }) {
  return (
    <span className="relic-swatch" data-color={relic.color} aria-hidden="true">
      <span />
    </span>
  )
}

interface RelicListProps {
  relics: readonly Relic[]
  selectedId?: string
  onSelect: (relic: Relic) => void
  drag?: boolean
}

export function RelicList({ relics, selectedId, onSelect, drag }: RelicListProps) {
  const id = useId()
  const [scroll, setScroll] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  if (!relics.length) return <div className="empty">没有符合条件的遗物。</div>
  const cursor = Math.min(Math.floor(scroll / rowHeight), Math.max(relics.length - 7, 0))
  const first = Math.max(0, cursor - overscan)
  const last = Math.min(relics.length, first + rendered)
  const activeIndex = relics.findIndex((item) => item.stableInstanceId === selectedId)
  return (
    <div
      ref={list}
      className="relic-list"
      role="listbox"
      aria-label="遗物列表"
      aria-activedescendant={
        activeIndex >= first && activeIndex < last ? `${id}-row-${activeIndex}` : undefined
      }
      tabIndex={0}
      onScroll={(event) => setScroll(event.currentTarget.scrollTop)}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
        if (!step && event.key !== 'Home' && event.key !== 'End') return
        event.preventDefault()
        const nextIndex =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? relics.length - 1
              : Math.min(relics.length - 1, Math.max(0, activeIndex + step))
        const relic = relics[nextIndex]
        if (!relic) return
        if (list.current) {
          const top = nextIndex * rowHeight
          if (top < list.current.scrollTop) list.current.scrollTop = top
          if (top + rowHeight > list.current.scrollTop + list.current.clientHeight) {
            list.current.scrollTop = top + rowHeight - list.current.clientHeight
          }
        }
        onSelect(relic)
      }}
    >
      <div style={{ height: first * rowHeight }} aria-hidden="true" />
      {relics.slice(first, last).map((relic, index) => {
        const preview = effectPreview(relic)
        return (
          <div
            id={`${id}-row-${first + index}`}
            role="option"
            aria-selected={selectedId === relic.stableInstanceId}
            aria-setsize={relics.length}
            aria-posinset={first + index + 1}
            key={relic.stableInstanceId}
            className="relic-row"
            style={{ height: rowHeight }}
            draggable={drag}
            onDragStart={(event) =>
              event.dataTransfer.setData('application/x-nightreign-relic', relic.stableInstanceId)
            }
            onClick={() => {
              list.current?.focus({ preventScroll: true })
              onSelect(relic)
            }}
          >
            <RelicSwatch relic={relic} />
            <span className="relic-row-name">
              <strong>{relicLabel(relic)}</strong>
              {preview && <small title={preview}>{preview}</small>}
              <small>
                {colors[relic.color]} · {qualities[relic.quality]} · {relic.positiveEffects.length}{' '}
                正 / {relic.negativeEffects.length} 负
              </small>
            </span>
            <span className="relic-row-kind">
              {kinds[relic.kind]}
              {relic.favorite ? ' ★' : ''}
            </span>
          </div>
        )
      })}
      <div style={{ height: (relics.length - last) * rowHeight }} aria-hidden="true" />
    </div>
  )
}
