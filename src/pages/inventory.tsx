import { useEffect, useMemo, useState } from 'react'
import { gameRules } from '@/domain/effect/catalog'
import { relicEffectOptions } from '@/domain/effect/search'
import { findCleanupCandidates } from '@/domain/inventory/cleanup'
import { emptyFilter, filterInventory, type InventoryFilter } from '@/domain/inventory/filter'
import { checkRelicLegality } from '@/domain/relic/legality'
import type { Relic, RelicColor } from '@/domain/relic/types'
import type { SaveSlot } from '@/domain/save'
import { Select } from '@/features/controls/select'
import { Filters } from '@/features/inventory/filters'
import { indexRelicNames } from '@/features/inventory/relic-names'
import { RelicList } from '@/features/inventory/relic-list'
import { RelicDetail } from '@/features/inventory/relic-detail'
import {
  clearCleanupMemos,
  readCleanupMemos,
  setCleanupMemo,
  subscribeCleanupMemos,
  type FilterTemplate,
} from '@/storage/preferences'
import '@/features/inventory/cleanup.css'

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
  active?: boolean
  sourceHash: string
  originalNativePresets: SaveSlot['presets']
  pendingNativeReferenceIds: readonly string[]
  illegalFilterRequest?: number
  queryRequest?: { query: string; nonce: number }
  templates: FilterTemplate[]
  onSaveFilter: (name: string, filter: InventoryFilter) => boolean
  onDeleteFilter?: (id: string) => void
  onOpenPresetHero?: (heroId: number) => void
  onTryRelic?: (relic: Relic) => void
  onPinRequiredRelic?: (relic: Relic) => void
}
export function Inventory({
  slot,
  active = true,
  sourceHash,
  originalNativePresets,
  pendingNativeReferenceIds,
  illegalFilterRequest,
  queryRequest,
  templates,
  onSaveFilter,
  onDeleteFilter,
  onOpenPresetHero,
  onTryRelic,
  onPinRequiredRelic,
}: InventoryProps) {
  const [filter, setFilter] = useState(emptyFilter)
  const [filterVersion, setFilterVersion] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const [view, setView] = useState<'all' | 'illegal' | 'cleanup'>('all')
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const memoContext = useMemo(
    () => ({ sourceHash, slotId: slot.slotId }),
    [sourceHash, slot.slotId],
  )
  const [cleanupMemos, setCleanupMemos] = useState(() => readCleanupMemos(memoContext))
  const [memoError, setMemoError] = useState(false)

  useEffect(() => {
    const refresh = () => setCleanupMemos(readCleanupMemos(memoContext))
    refresh()
    return subscribeCleanupMemos(refresh)
  }, [memoContext])

  useEffect(() => {
    if (illegalFilterRequest === undefined) return
    setFilter(emptyFilter())
    setSelectedId(undefined)
    setFilterVersion((version) => version + 1)
    setView('illegal')
  }, [illegalFilterRequest])

  useEffect(() => {
    if (!queryRequest) return
    setFilter({ ...emptyFilter(), query: queryRequest.query })
    setSelectedId(undefined)
    setFilterVersion((version) => version + 1)
    setView('all')
  }, [queryRequest])

  const illegalIds = useMemo(
    () =>
      new Set(
        slot.relics
          .filter((item) => !checkRelicLegality(item).legal)
          .map((r) => r.stableInstanceId),
      ),
    [slot.relics],
  )
  const referenced = useMemo(
    () =>
      new Set([
        ...pendingNativeReferenceIds,
        ...[
          ...(slot.activeLoadouts ?? []),
          ...(slot.planningLoadouts ?? []),
          ...(slot.presets ?? []),
          ...(originalNativePresets ?? []),
        ].flatMap((record) => record.orderedSlotAssignments.flatMap((id) => id ?? [])),
      ]),
    [
      slot.activeLoadouts,
      slot.planningLoadouts,
      slot.presets,
      originalNativePresets,
      pendingNativeReferenceIds,
    ],
  )
  const presetRefsByRelic = useMemo(() => {
    const map = new Map<string, { heroId: number; name: string; recordIndex: number }[]>()
    if (!slot.presets) return map
    for (const preset of slot.presets) {
      const seen = new Set<string>()
      for (const id of preset.orderedSlotAssignments) {
        if (!id || seen.has(id)) continue
        seen.add(id)
        const list = map.get(id) ?? []
        list.push({
          heroId: preset.heroId,
          name: preset.name || `记录 #${preset.recordIndex}`,
          recordIndex: preset.recordIndex,
        })
        map.set(id, list)
      }
    }
    return map
  }, [slot.presets])
  const selectedColors = useMemo(
    () => (filter.colors?.length ? filter.colors : filter.color ? [filter.color] : []),
    [filter.color, filter.colors],
  )
  const toggleColor = (value: Exclude<RelicColor, 'unknown'>) => {
    const next = selectedColors.includes(value)
      ? selectedColors.filter((item) => item !== value)
      : [...selectedColors, value]
    setFilter({ ...filter, color: undefined, colors: next.length ? next : undefined })
  }
  const names = useMemo(() => indexRelicNames(slot.relics), [slot.relics])
  const effectOptions = useMemo(() => relicEffectOptions(slot.relics), [slot.relics])
  const referencesKnown = slot.activeLoadouts !== null && slot.presets !== null
  const cleanupReferencesKnown = useMemo(() => {
    if (!referencesKnown || originalNativePresets === null) return false
    const counts = new Map<string, number>()
    for (const { stableInstanceId } of slot.relics)
      counts.set(stableInstanceId, (counts.get(stableInstanceId) ?? 0) + 1)
    return [...referenced].every((id) => counts.get(id) === 1)
  }, [originalNativePresets, referencesKnown, referenced, slot.relics])
  const cleanupCandidates = useMemo(
    () =>
      findCleanupCandidates(slot.relics, {
        referencesKnown: active && cleanupReferencesKnown,
        protectedIds: referenced,
      }),
    [active, cleanupReferencesKnown, referenced, slot.relics],
  )
  const cleanupById = useMemo(
    () =>
      new Map(cleanupCandidates.map((candidate) => [candidate.relic.stableInstanceId, candidate])),
    [cleanupCandidates],
  )
  const onlyIllegal = view === 'illegal' && illegalIds.size > 0
  const onlyCleanup = view === 'cleanup' && cleanupReferencesKnown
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
    selectedColors.length +
    (filter.favorite ? 1 : 0) +
    (onlyIllegal || onlyCleanup ? 1 : 0)
  const relics = useMemo(() => {
    const matched = filterInventory(
      slot.relics,
      referencesKnown ? filter : { ...filter, referenced: undefined },
      {
        definitions: gameRules.effects,
        names,
        referenced,
      },
    )
    if (onlyIllegal) return matched.filter((item) => illegalIds.has(item.stableInstanceId))
    if (onlyCleanup) {
      const matchedIds = new Set(matched.map((item) => item.stableInstanceId))
      return cleanupCandidates.flatMap(({ relic }) =>
        matchedIds.has(relic.stableInstanceId) ? [relic] : [],
      )
    }
    return matched
  }, [
    slot.relics,
    filter,
    names,
    referencesKnown,
    referenced,
    onlyIllegal,
    illegalIds,
    onlyCleanup,
    cleanupCandidates,
  ])
  const selected = relics.find((item) => item.stableInstanceId === selectedId)
  const resetFilter = () => {
    setFilter(emptyFilter())
    setView('all')
    setFilterVersion((v) => v + 1)
  }

  function updateMemo(relic: Relic, checked: boolean) {
    try {
      setCleanupMemo(memoContext, relic.stableInstanceId, checked)
      setMemoError(false)
    } catch {
      setMemoError(true)
    }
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
            <button
              type="button"
              className="cleanup-pill"
              aria-pressed={onlyCleanup}
              disabled={!cleanupReferencesKnown}
              aria-describedby={!cleanupReferencesKnown ? 'cleanup-unavailable' : undefined}
              onClick={() => setView(onlyCleanup ? 'all' : 'cleanup')}
            >
              可清理冗余（{cleanupCandidates.length}）
            </button>
            {illegalIds.size > 0 && (
              <button
                type="button"
                className="illegal-pill"
                aria-pressed={onlyIllegal}
                onClick={() => setView(onlyIllegal ? 'all' : 'illegal')}
              >
                ⚠ 仅看非法（{illegalIds.size}）
              </button>
            )}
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
        {!cleanupReferencesKnown && (
          <p id="cleanup-unavailable" className="cleanup-hint muted">
            原生预设或装备引用待确认，暂不可筛查冗余。
          </p>
        )}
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
        <div className="color-pills" role="group" aria-label="遗物颜色（支持多选）">
          {quickColors.map(({ value, label, shape }) => {
            const active = selectedColors.includes(value)
            return (
              <button
                key={value}
                type="button"
                className="color-pill"
                data-color={value}
                aria-pressed={active}
                onClick={() => toggleColor(value)}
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
          onDeleteTemplate={onDeleteFilter}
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
              {onlyCleanup ? (
                <span className="muted">按获取顺序</span>
              ) : (
                <Select
                  className="sort-inline"
                  label="排序"
                  value={filter.order}
                  onChange={(order) => setFilter({ ...filter, order })}
                  options={[
                    { value: 'matches', label: '词条命中数' },
                    { value: 'effects', label: '词条数' },
                    { value: 'favorite', label: '收藏优先' },
                    { value: 'curses', label: '负面最少' },
                    { value: 'acquired', label: '获得记录顺序（可识别时）' },
                  ]}
                />
              )}
            </div>
          </div>
          {onlyCleanup && (
            <div className="cleanup-memo-controls">
              <p className="muted">已回游戏卖掉可勾选，备忘仅保存于本浏览器。</p>
              {cleanupMemos.size > 0 && (
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    try {
                      clearCleanupMemos(memoContext)
                      setMemoError(false)
                    } catch {
                      setMemoError(true)
                    }
                  }}
                >
                  清除本槽备忘
                </button>
              )}
              {memoError && (
                <p role="status" className="cleanup-memo-error">
                  未能更新备忘，请检查浏览器存储后重试。
                </p>
              )}
            </div>
          )}
          {!slot.relics.length ? (
            <p className="empty">此存档槽没有已读取的遗物。</p>
          ) : (
            <RelicList
              key={view}
              relics={relics}
              selectedId={selectedId}
              onSelect={(relic) => setSelectedId(relic.stableInstanceId)}
              onReset={activeFilterCount > 0 ? resetFilter : undefined}
              cleanupMemo={
                onlyCleanup ? { checkedIds: cleanupMemos, onChange: updateMemo } : undefined
              }
            />
          )}
        </section>
        <RelicDetail
          relic={selected}
          cleanupCandidate={
            onlyCleanup && selected ? cleanupById.get(selected.stableInstanceId) : undefined
          }
          referenced={
            selected && referencesKnown ? referenced.has(selected.stableInstanceId) : undefined
          }
          presetRefs={selected ? presetRefsByRelic.get(selected.stableInstanceId) : undefined}
          onOpenPresetHero={onOpenPresetHero}
          onTryRelic={onTryRelic}
          onPinRequiredRelic={onPinRequiredRelic}
        />
      </div>
    </>
  )
}
