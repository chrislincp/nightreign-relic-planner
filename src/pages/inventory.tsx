import { useMemo, useState } from 'react'
import { gameRules } from '@/domain/effect/catalog'
import { emptyFilter, filterInventory, type InventoryFilter } from '@/domain/inventory/filter'
import type { SaveSlot } from '@/domain/save'
import { vesselSlots } from '@/domain/vessel/eligibility'
import { Filters } from '@/features/inventory/filters'
import { indexRelicNames } from '@/features/inventory/relic-names'
import { RelicList } from '@/features/inventory/relic-list'
import { RelicDetail } from '@/features/inventory/relic-detail'
import { vesselAccess } from '@/features/manual-builder/access'
import type { Planner } from '@/features/manual-builder/planner'
import { colors } from '@/i18n/labels'
import type { FilterTemplate } from '@/storage/preferences'

interface InventoryProps {
  slot: SaveSlot
  planner: Planner
  templates: FilterTemplate[]
  onSaveFilter: (name: string, filter: InventoryFilter) => boolean
}
export function Inventory({ slot, planner, templates, onSaveFilter }: InventoryProps) {
  const [filter, setFilter] = useState(emptyFilter)
  const [selectedId, setSelectedId] = useState<string>()
  const [targetIndex, setTargetIndex] = useState(-1)
  const referenced = useMemo(
    () =>
      new Set(
        [...(slot.activeLoadouts ?? []), ...(slot.presets ?? [])].flatMap((record) =>
          record.orderedSlotAssignments.flatMap((id) => (id === null ? [] : [id])),
        ),
      ),
    [slot],
  )
  const { build } = planner
  const targets = useMemo(() => {
    const vessel = vesselAccess(slot, build.heroId, build.vesselId)
    return vessel ? vesselSlots(vessel, build.mode) : []
  }, [slot, build.heroId, build.vesselId, build.mode])
  const target = targets[targetIndex]
  const names = useMemo(() => indexRelicNames(slot.relics), [slot.relics])
  const referencesKnown = slot.activeLoadouts !== null && slot.presets !== null
  const relics = useMemo(
    () =>
      filterInventory(
        slot.relics,
        referencesKnown ? filter : { ...filter, referenced: undefined },
        {
          definitions: gameRules.effects,
          names,
          referenced,
          target:
            target?.unlockState === 'unlocked'
              ? {
                  slot: target,
                  saveSlotId: slot.slotId,
                  used: new Set(
                    build.orderedSlotAssignments.flatMap((id, index) =>
                      id !== null && index !== targetIndex ? [id] : [],
                    ),
                  ),
                }
              : undefined,
        },
      ),
    [
      slot.relics,
      slot.slotId,
      filter,
      names,
      referencesKnown,
      referenced,
      target,
      targetIndex,
      build.orderedSlotAssignments,
    ],
  )
  const selected = relics.find((item) => item.stableInstanceId === selectedId)
  return (
    <>
      <header className="page-header">
        <p className="eyebrow">持有的遗物</p>
        <h1>遗物仓库</h1>
        <p>按类型、词条和引用状态筛选当前存档槽内的实例。</p>
      </header>
      <div className="inventory-grid">
        <Filters
          value={filter}
          onChange={setFilter}
          templates={templates}
          onSave={onSaveFilter}
          referencesKnown={referencesKnown}
        />
        <section className="panel list-panel">
          <div className="section-heading">
            <h2>筛选结果</h2>
            <span role="status">
              {relics.length} / {slot.relics.length} 件
            </span>
          </div>
          <label className="sort-select">
            匹配配装槽位
            <select
              value={target?.unlockState === 'unlocked' ? targetIndex : -1}
              onChange={(event) => setTargetIndex(Number(event.target.value))}
            >
              <option value={-1}>不限槽位</option>
              {targets.map((position, index) => (
                <option
                  key={position.id}
                  value={index}
                  disabled={position.unlockState !== 'unlocked'}
                >
                  {position.kind === 'normal' ? `普通槽 ${index + 1}` : `深夜槽 ${index - 2}`}
                  {' · '}
                  {position.colors === 'any'
                    ? '通配'
                    : position.colors.map((color) => colors[color]).join(' / ')}
                  {position.unlockState !== 'unlocked' && ' · 解锁待确认'}
                </option>
              ))}
            </select>
          </label>
          <label className="sort-select">
            排序
            <select
              value={filter.order}
              onChange={(event) =>
                setFilter({ ...filter, order: event.target.value as InventoryFilter['order'] })
              }
            >
              <option value="matches">词条命中数</option>
              <option value="effects">词条数</option>
              <option value="acquired">获得记录顺序（可识别时）</option>
            </select>
          </label>
          {!slot.relics.length ? (
            <p className="empty">此存档槽没有已读取的遗物。</p>
          ) : (
            <RelicList
              relics={relics}
              selectedId={selectedId}
              onSelect={(relic) => setSelectedId(relic.stableInstanceId)}
            />
          )}
        </section>
        <RelicDetail
          relic={selected}
          referenced={
            selected && referencesKnown ? referenced.has(selected.stableInstanceId) : undefined
          }
        />
      </div>
    </>
  )
}
