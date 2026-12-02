import { useMemo, useState } from 'react'
import { gameRules } from '@/domain/effect/catalog'
import { relicEffectOptions } from '@/domain/effect/search'
import { emptyFilter, filterInventory, type InventoryFilter } from '@/domain/inventory/filter'
import type { Relic, RelicColor } from '@/domain/relic/types'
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
  onTryRelic?: (relic: Relic) => void
  onPinRequiredRelic?: (relic: Relic) => void
}
export function Inventory({
  slot,
  templates,
  onSaveFilter,
  onTryRelic,
  onPinRequiredRelic,
}: InventoryProps) {
  const [filter, setFilter] = useState(emptyFilter)
  const [filterVersion, setFilterVersion] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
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
  const advancedFilterCount =
    filter.positive.include.length +
    filter.positive.exclude.length +
    (filter.positive.minTier !== undefined ? 1 : 0) +
    (filter.positive.maxTier !== undefined ? 1 : 0) +
    filter.negative.include.length +
    filter.negative.exclude.length +
    (filter.negative.minTier !== undefined ? 1 : 0) +
    (filter.negative.maxTier !== undefined ? 1 : 0) +
    (filter.quality ? 1 : 0) +
    (referencesKnown && filter.referenced !== undefined ? 1 : 0) +
    (filter.heroId ? 1 : 0)
  const activeFilterCount =
    advancedFilterCount +
    (filter.query.trim() ? 1 : 0) +
    (filter.kind ? 1 : 0) +
    (filter.color ? 1 : 0) +
    (filter.favorite ? 1 : 0)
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
  const resetFilter = () => {
    setFilter(emptyFilter())
    setFilterVersion((v) => v + 1)
  }
  return (
    <>
      <header className="page-header">
        <div className="page-header-row">
          <div>
            <p className="eyebrow">持有的遗物</p>
            <h1>遗物仓库</h1>
            <p>顶栏高频快筛 + 左侧词条组合过滤，右侧详情支持一键带入手动或智能配装。</p>
          </div>
          <div className="actions">
            <span className="tag" role="status">
              {relics.length} / {slot.relics.length} 件
            </span>
            <button
              type="button"
              className="btn-count-host"
              disabled={activeFilterCount === 0 && filter.order === 'matches'}
              onClick={resetFilter}
            >
              重置
              {activeFilterCount > 0 && (
                <span className="btn-count" aria-hidden="true">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>
      <div className="panel quick-filters" role="group" aria-label="快捷筛选">
        <input
          className="quick-search-input"
          type="search"
          aria-label="搜索遗物"
          value={filter.query}
          placeholder="搜索遗物名称、词条关键词或 ID（如：物理 +4）"
          onChange={(event) => setFilter({ ...filter, query: event.target.value })}
        />
        <div className="quick-group" role="group" aria-label="遗物类型">
          {(
            [
              { value: undefined, label: '全部' },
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
        <div className="color-pills" role="group" aria-label="遗物颜色">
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
          version={filterVersion}
          value={filter}
          effectOptions={effectOptions}
          onChange={setFilter}
          onReset={resetFilter}
          templates={templates}
          onSave={onSaveFilter}
          referencesKnown={referencesKnown}
          mobileOpen={mobileFiltersOpen}
          onCloseMobile={() => setMobileFiltersOpen(false)}
        />
        <section className="panel list-panel">
          <div className="section-heading">
            <h2>筛选结果</h2>
            <div className="actions" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="filter-drawer-toggle btn-count-host"
                aria-expanded={mobileFiltersOpen}
                onClick={() => setMobileFiltersOpen((open) => !open)}
              >
                高级筛选
                {advancedFilterCount > 0 && (
                  <span className="btn-count" aria-hidden="true">
                    {advancedFilterCount}
                  </span>
                )}
              </button>
              <Select
                className="sort-inline"
                label="排序"
                value={filter.order}
                onChange={(order) => setFilter({ ...filter, order })}
                options={[
                  { value: 'matches', label: '词条命中数' },
                  { value: 'effects', label: '词条数' },
                  { value: 'acquired', label: '获得记录顺序（可识别时）' },
                ]}
              />
            </div>
          </div>
          {!slot.relics.length ? (
            <p className="empty">此存档槽没有已读取的遗物。</p>
          ) : (
            <RelicList
              relics={relics}
              selectedId={selectedId}
              onSelect={(relic) => setSelectedId(relic.stableInstanceId)}
              onReset={activeFilterCount > 0 ? resetFilter : undefined}
            />
          )}
        </section>
        <RelicDetail
          relic={selected}
          referenced={
            selected && referencesKnown ? referenced.has(selected.stableInstanceId) : undefined
          }
          onTryRelic={onTryRelic}
          onPinRequiredRelic={onPinRequiredRelic}
        />
      </div>
    </>
  )
}
