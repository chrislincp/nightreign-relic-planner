import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { checkRelicLegality } from '@/domain/relic/legality'
import type { Relic } from '@/domain/relic/types'
import { colors, kinds, qualities, relicLabel } from '@/i18n/labels'
import { RelicEffects } from './relic-effects'
import './relic-list.css'

function rowAtOffset(offsets: readonly number[], top: number) {
  let start = 0
  let end = offsets.length - 1
  while (end - start > 1) {
    const middle = Math.floor((start + end) / 2)
    if (offsets[middle] <= top) start = middle
    else end = middle
  }
  return start
}

export function RelicSwatch({ relic }: { relic: Relic }) {
  return (
    <span className="relic-swatch" data-color={relic.color} aria-hidden="true">
      <svg viewBox="0 0 16 16" fill="none">
        {relic.color === 'red' ? (
          <polygon points="8,1 15,8 8,15 1,8" fill="currentColor" />
        ) : relic.color === 'blue' ? (
          <polygon points="8,1 14,4.5 14,11.5 8,15 2,11.5 2,4.5" fill="currentColor" />
        ) : relic.color === 'yellow' ? (
          <polygon
            points="5,1.5 11,1.5 14.5,5 14.5,11 11,14.5 5,14.5 1.5,11 1.5,5"
            fill="currentColor"
          />
        ) : relic.color === 'green' ? (
          <polygon
            points="3.5,1.5 12.5,1.5 14.5,3.5 14.5,12.5 12.5,14.5 3.5,14.5 1.5,12.5 1.5,3.5"
            fill="currentColor"
          />
        ) : (
          <circle
            cx="8"
            cy="8"
            r="5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeDasharray="2.5 2"
          />
        )}
      </svg>
    </span>
  )
}

interface RelicListProps {
  relics: readonly Relic[]
  selectedId?: string
  onSelect: (relic: Relic) => void
  onActivate?: (relic: Relic) => void
  onReset?: () => void
  actionLabel?: string
  equippedId?: string
  drag?: boolean
  cleanupMemo?: {
    checkedIds: ReadonlySet<string>
    onChange: (relic: Relic, checked: boolean) => void
  }
}

export function RelicList(props: RelicListProps) {
  if (!props.relics.length)
    return (
      <div className="empty empty-with-action">
        <p>没有符合条件的遗物。</p>
        {props.onReset && (
          <button type="button" onClick={props.onReset}>
            清空筛选
          </button>
        )}
      </div>
    )
  return <VirtualRelicList {...props} />
}

function VirtualRelicList({
  relics,
  selectedId,
  onSelect,
  onActivate,
  actionLabel,
  equippedId,
  drag,
  cleanupMemo,
}: RelicListProps) {
  const id = useId()
  const [scroll, setScroll] = useState(0)
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map())
  const list = useRef<HTMLDivElement>(null)
  const keyboardSelection = useRef<string | null>(null)
  const offsets = useMemo(() => {
    const offsets = [0]
    for (const relic of relics) {
      const estimate = 64 + 22 * (relic.positiveEffects.length + relic.negativeEffects.length)
      offsets.push(offsets[offsets.length - 1] + (heights.get(relic.stableInstanceId) ?? estimate))
    }
    return offsets
  }, [relics, heights])
  const cursor = rowAtOffset(offsets, scroll)
  const first = Math.max(0, cursor - 4)
  const last = Math.min(relics.length, first + 16)
  const activeIndex = relics.findIndex((item) => item.stableInstanceId === selectedId)
  const previousLayout = useRef({ relics, offsets })

  useLayoutEffect(() => {
    const viewport = list.current
    if (!viewport) return
    const rows = viewport.querySelectorAll<HTMLElement>('[data-relic-id]')
    const observer = new ResizeObserver((entries) => {
      const changes = entries.map(({ target }) => {
        const row = target as HTMLElement
        return [row.dataset.relicId!, row.getBoundingClientRect().height] as const
      })
      setHeights((current) => {
        const updates = changes.filter(([id, height]) => height > 0 && current.get(id) !== height)
        return updates.length ? new Map([...current, ...updates]) : current
      })
    })
    rows.forEach((row) => observer.observe(row))
    return () => observer.disconnect()
  }, [first, last, relics])

  useLayoutEffect(() => {
    const viewport = list.current
    if (!viewport) return
    const previous = previousLayout.current
    previousLayout.current = { relics, offsets }
    // Keep the same visible row when a measured height replaces an estimate.
    if (previous.relics === relics && previous.offsets !== offsets) {
      const anchor = rowAtOffset(previous.offsets, scroll)
      viewport.scrollTop += offsets[anchor] - previous.offsets[anchor]
    }
    if (keyboardSelection.current !== null && selectedId === keyboardSelection.current) {
      const row = document.getElementById(`${id}-row-${activeIndex}`)
      if (row) {
        if (row.offsetTop < viewport.scrollTop || row.offsetHeight > viewport.clientHeight) {
          viewport.scrollTop = row.offsetTop
        } else if (row.offsetTop + row.offsetHeight > viewport.scrollTop + viewport.clientHeight) {
          viewport.scrollTop = row.offsetTop + row.offsetHeight - viewport.clientHeight
        }
        if (heights.has(selectedId)) keyboardSelection.current = null
      }
    }
    setScroll(viewport.scrollTop)
  }, [activeIndex, heights, id, offsets, relics, scroll, selectedId])

  return (
    <div
      ref={list}
      className="relic-list"
      role={cleanupMemo ? 'list' : 'listbox'}
      aria-label="遗物列表"
      aria-activedescendant={
        !cleanupMemo && activeIndex >= first && activeIndex < last
          ? `${id}-row-${activeIndex}`
          : undefined
      }
      tabIndex={0}
      onScroll={(event) => setScroll(event.currentTarget.scrollTop)}
      onKeyDown={(event) => {
        if (cleanupMemo) return
        if (event.key === 'Enter' && onActivate && activeIndex >= 0) {
          event.preventDefault()
          onActivate(relics[activeIndex])
          return
        }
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
        const viewport = event.currentTarget
        const top = offsets[nextIndex]
        const bottom = offsets[nextIndex + 1]
        keyboardSelection.current = relic.stableInstanceId
        if (top < viewport.scrollTop || bottom - top > viewport.clientHeight) {
          viewport.scrollTop = top
        } else if (bottom > viewport.scrollTop + viewport.clientHeight) {
          viewport.scrollTop = bottom - viewport.clientHeight
        }
        setScroll(viewport.scrollTop)
        onSelect(relic)
      }}
    >
      <div style={{ height: offsets[first] }} aria-hidden="true" />
      {relics.slice(first, last).map((relic, index) => {
        const legality = checkRelicLegality(relic)
        return (
          <div
            id={`${id}-row-${first + index}`}
            role={cleanupMemo ? 'listitem' : 'option'}
            aria-selected={cleanupMemo ? undefined : selectedId === relic.stableInstanceId}
            aria-setsize={relics.length}
            aria-posinset={first + index + 1}
            key={relic.stableInstanceId}
            className="relic-row"
            data-cleanup={cleanupMemo ? true : undefined}
            data-cleanup-selected={
              cleanupMemo && selectedId === relic.stableInstanceId ? true : undefined
            }
            data-relic-id={relic.stableInstanceId}
            data-illegal={!legality.legal || undefined}
            draggable={drag}
            onDragStart={(event) =>
              event.dataTransfer.setData('application/x-nightreign-relic', relic.stableInstanceId)
            }
            onClick={() => {
              keyboardSelection.current = null
              list.current?.focus({ preventScroll: true })
              onSelect(relic)
            }}
            onDoubleClick={
              onActivate
                ? () => {
                    onSelect(relic)
                    onActivate(relic)
                  }
                : undefined
            }
          >
            {cleanupMemo && (
              <input
                type="checkbox"
                className="cleanup-row-checkbox"
                aria-label={`已回游戏卖掉 ${relic.stableInstanceId}`}
                checked={cleanupMemo.checkedIds.has(relic.stableInstanceId)}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => cleanupMemo.onChange(relic, event.currentTarget.checked)}
              />
            )}
            <RelicSwatch relic={relic} />
            <div className="relic-row-name">
              <div className="relic-row-title">
                {cleanupMemo ? (
                  <button
                    type="button"
                    className="cleanup-row-title"
                    aria-pressed={selectedId === relic.stableInstanceId}
                    onClick={(event) => {
                      event.stopPropagation()
                      onSelect(relic)
                    }}
                  >
                    {relicLabel(relic)}
                  </button>
                ) : (
                  <strong>{relicLabel(relic)}</strong>
                )}
                {!legality.legal && (
                  <span
                    className="relic-illegal-badge"
                    title={legality.issues.map((issue) => issue.message).join(' ')}
                  >
                    非法
                  </span>
                )}
              </div>
              <RelicEffects relic={relic} />
              <small>
                {cleanupMemo && relic.acquisitionId !== undefined
                  ? `获取记录 #${relic.acquisitionId} · `
                  : ''}
                {colors[relic.color]} · {qualities[relic.quality]} · {relic.positiveEffects.length}{' '}
                正 / {relic.negativeEffects.length} 负
              </small>
            </div>
            <div className="relic-row-trail">
              <span className="relic-row-kind" data-kind={relic.kind}>
                {kinds[relic.kind]}
                {relic.favorite ? ' ★' : ''}
              </span>
              {actionLabel && onActivate && (
                <button
                  type="button"
                  tabIndex={-1}
                  className={
                    equippedId === relic.stableInstanceId
                      ? 'relic-equip-btn'
                      : 'primary relic-equip-btn'
                  }
                  disabled={equippedId === relic.stableInstanceId}
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelect(relic)
                    onActivate(relic)
                  }}
                >
                  {equippedId === relic.stableInstanceId ? '已装备' : actionLabel}
                </button>
              )}
            </div>
          </div>
        )
      })}
      <div style={{ height: offsets[relics.length] - offsets[last] }} aria-hidden="true" />
    </div>
  )
}
