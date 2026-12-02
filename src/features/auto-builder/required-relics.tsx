import { useDeferredValue, useMemo, useState } from 'react'
import { gameRules } from '@/domain/effect/catalog'
import { emptyFilter, filterInventory } from '@/domain/inventory/filter'
import type { Relic } from '@/domain/relic/types'
import { checkSlotEligibility } from '@/domain/vessel/eligibility'
import type { VesselSlot } from '@/domain/vessel/types'
import { RelicEffects } from '@/features/inventory/relic-effects'
import { RelicList, RelicSwatch } from '@/features/inventory/relic-list'
import { indexRelicNames } from '@/features/inventory/relic-names'
import { colors, relicLabel } from '@/i18n/labels'

interface RequiredRelicsProps {
  instanceById: ReadonlyMap<string, Relic>
  ids: readonly string[]
  slots: readonly VesselSlot[]
  slotId: string
  active: boolean
  disabled: boolean
  onChange: (ids: string[]) => void
}

const noInstances = new Set<string>()

export function RequiredRelics({
  instanceById,
  ids,
  slots,
  slotId,
  active,
  disabled,
  onChange,
}: RequiredRelicsProps) {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const deferredQuery = useDeferredValue(query.trim())
  const names = useMemo(
    () => (active ? indexRelicNames([...instanceById.values()]) : undefined),
    [instanceById, active],
  )
  const candidates = useMemo(() => {
    if (!active) return []
    const picked = new Set(ids)
    return [...instanceById.values()].filter(
      (relic) =>
        !picked.has(relic.stableInstanceId) &&
        slots.some((slot) => checkSlotEligibility(relic, slot, slotId, noInstances) === 'eligible'),
    )
  }, [ids, instanceById, active, slotId, slots])
  const filtered = useMemo(
    () =>
      deferredQuery
        ? filterInventory(
            candidates,
            { ...emptyFilter(), query: deferredQuery },
            { names, definitions: gameRules.effects, referenced: noInstances },
          )
        : candidates,
    [candidates, deferredQuery, names],
  )
  const canAdd =
    deferredQuery === query.trim() &&
    filtered.some((relic) => relic.stableInstanceId === selectedId)

  if (!active) return null

  return (
    <div inert={disabled}>
      <p className="muted">每套方案都须包含所选实例，同时满足目标词条。</p>
      {ids.length > 0 && (
        <ul className="required-selected-list" role="list" aria-label="已选必带遗物">
          {ids.map((id) => {
            const relic = instanceById.get(id)
            const name = relic ? relicLabel(relic) : '未识别遗物'
            const instance = id.split('/').at(-1)
            return (
              <li key={id} className="required-selected-card">
                <div className="required-selected-header">
                  {relic && <RelicSwatch relic={relic} />}
                  <span className="required-selected-title">
                    {name} · #{instance}
                    {relic && ` · ${colors[relic.color]}`}
                  </span>
                  <button
                    type="button"
                    className="danger"
                    aria-label={`移除必带遗物 ${name} #${instance}`}
                    onClick={() => onChange(ids.filter((other) => other !== id))}
                  >
                    移除
                  </button>
                </div>
                {relic && <RelicEffects relic={relic} />}
              </li>
            )
          })}
        </ul>
      )}
      <div className="required-inventory">
        <label>
          搜索必带遗物
          <input
            type="search"
            placeholder="输入遗物或词条名称"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setSelectedId('')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault()
            }}
          />
        </label>
        <RelicList
          relics={filtered}
          selectedId={selectedId}
          actionLabel="加入必带"
          onSelect={(relic) => setSelectedId(relic.stableInstanceId)}
          onActivate={(relic) => {
            if (!ids.includes(relic.stableInstanceId)) {
              onChange([...ids, relic.stableInstanceId])
              setSelectedId('')
            }
          }}
        />
        <div className="actions">
          <button
            type="button"
            disabled={!canAdd}
            onClick={() => {
              onChange([...ids, selectedId])
              setSelectedId('')
            }}
          >
            添加为必带遗物
          </button>
        </div>
      </div>
    </div>
  )
}
