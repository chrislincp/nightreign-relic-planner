import { useMemo, useState } from 'react'
import { gameRules } from '@/domain/effect/catalog'
import { relicEffectOptions } from '@/domain/effect/search'
import { emptyFilter, filterInventory, type InventoryFilter } from '@/domain/inventory/filter'
import type { RelicColor } from '@/domain/relic/types'
import type { SaveSlot } from '@/domain/save'
import { Select } from '@/features/controls/select'
import { Filters } from '@/features/inventory/filters'
import { indexRelicNames } from '@/features/inventory/relic-names'
import { RelicList } from '@/features/inventory/relic-list'
import { RelicDetail } from '@/features/inventory/relic-detail'
import type { FilterTemplate } from '@/storage/preferences'

const quickColors: readonly {
  value: Exclude<RelicColor, 'unknown'>
  label: string
  shape: string
}[] = [
  { value: 'red', label: '红', shape: '◆' },
  { value: 'blue', label: '蓝', shape: '⬢' },
  { value: 'yellow', label: '黄', shape: '⬣' },
  { value: 'green', label: '绿', shape: '◈' },
]

interface InventoryProps {
  slot: SaveSlot
  templates: FilterTemplate[]
  onSaveFilter: (name: string, filter: InventoryFilter) => boolean
}
export function Inventory({ slot, templates, onSaveFilter }: InventoryProps) {
  const [filter, setFilter] = useState(emptyFilter)
  const [selectedId, setSelectedId] = useState<string>()
  const referenced = useMemo(
    () =>
      new Set(
        [...(slot.activeLoadouts ?? []), ...(slot.presets ?? [])].flatMap((record) =>
          record.orderedSlotAssignments.flatMap((id) => (id === null ? [] : [id])),
        ),
      ),
    [slot],
  )
  const names = useMemo(() => indexRelicNames(slot.relics), [slot.relics])
  const effectOptions = useMemo(() => relicEffectOptions(slot.relics), [slot.relics])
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
        },
      ),
    [slot.relics, filter, names, referencesKnown, referenced],
  )
  const selected = relics.find((item) => item.stableInstanceId === selectedId)
  return (
    <>
      <header className="page-header">
        <p className="eyebrow">持有的遗物</p>
        <h1>遗物仓库</h1>
        <p>按类型、词条和引用状态筛选当前存档槽内的实例。</p>
      </header>
      <div className="panel quick-filters" role="group" aria-label="快捷筛选">
        <div className="quick-group" role="group" aria-label="快速切换遗物类型">
          {(
            [
              { value: undefined, label: '全部类型' },
              { value: 'normal', label: '普通' },
              { value: 'deep', label: '深夜' },
            ] as const
          ).map(({ value, label }) => (
            <button
              key={label}
              type="button"
              data-kind={value}
              aria-pressed={filter.kind === value}
              onClick={() => setFilter({ ...filter, kind: value })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="color-pills" role="group" aria-label="快速按颜色筛选">
          {quickColors.map(({ value, label, shape }) => {
            const active = filter.color === value
            return (
              <button
                key={value}
                type="button"
                className="color-pill"
                data-color={value}
                aria-pressed={active}
                onClick={() => setFilter({ ...filter, color: active ? undefined : value })}
              >
                <span className="pill-shape" aria-hidden="true">
                  {shape}
                </span>
                {label}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          className="fav-pill"
          aria-pressed={filter.favorite === true}
          onClick={() =>
            setFilter({ ...filter, favorite: filter.favorite === true ? undefined : true })
          }
        >
          ★ 仅看收藏
        </button>
      </div>
      <div className="inventory-grid">
        <Filters
          value={filter}
          effectOptions={effectOptions}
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
          <Select
            className="sort-select"
            label="排序"
            value={filter.order}
            onChange={(order) => setFilter({ ...filter, order })}
            options={[
              { value: 'matches', label: '词条命中数' },
              { value: 'effects', label: '词条数' },
              { value: 'acquired', label: '获得记录顺序（可识别时）' },
            ]}
          />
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
