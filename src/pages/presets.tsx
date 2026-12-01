import { useId, useState, type KeyboardEvent } from 'react'
import type { SaveSlot, ActiveLoadout } from '@/domain/save'
import { HeroCard } from '@/features/heroes/hero-card'
import { heroes, vesselLabel } from '@/i18n/labels'
import type { Draft, FilterTemplate } from '@/storage/preferences'

interface HeroPresetsProps {
  slot?: SaveSlot
  fingerprint?: string
  drafts: Draft[]
  onLoadDraft: (draft: Draft) => void
  onLoadNative: (loadout: ActiveLoadout, name?: string) => void
  onDeleteDraft: (id: string) => void
}

interface PresetsProps extends HeroPresetsProps {
  filters: FilterTemplate[]
  onDeleteFilter: (id: string) => void
  onClear: () => void
}

function HeroPresets({
  slot,
  fingerprint,
  drafts,
  onLoadDraft,
  onLoadNative,
  onDeleteDraft,
}: HeroPresetsProps) {
  const id = useId()
  const presets = slot?.presets ?? []
  const active =
    slot?.activeLoadouts?.filter((record) => record.orderedSlotAssignments.some(Boolean)) ?? []
  const heroIds = [
    ...new Set([
      ...heroes.map((_, index) => index + 1),
      ...presets.map((preset) => preset.heroId),
      ...active.map((record) => record.heroId),
      ...drafts.map((draft) => draft.heroId),
    ]),
  ].sort((a, b) => a - b)
  const matchesSlot = (draft: Draft) =>
    draft.sourceSaveFingerprint === fingerprint && draft.slotId === slot?.slotId
  const defaultHeroId =
    heroIds.find((id) => presets.some((preset) => preset.heroId === id)) ??
    drafts.find(matchesSlot)?.heroId ??
    active[0]?.heroId ??
    drafts[0]?.heroId ??
    heroIds[0]
  const [chosenHeroId, setChosenHeroId] = useState(defaultHeroId)
  const heroId = heroIds.includes(chosenHeroId) ? chosenHeroId : defaultHeroId
  const heroPresets = presets
    .filter((preset) => preset.heroId === heroId)
    .sort((a, b) => a.vesselId - b.vesselId || a.recordIndex - b.recordIndex)
  const heroActive = active.filter((record) => record.heroId === heroId)
  const heroDrafts = drafts.filter((draft) => draft.heroId === heroId)

  function tabId(heroId: number) {
    return `${id}-tab-${heroId}`
  }

  function panelId(heroId: number) {
    return `${id}-panel-${heroId}`
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    let nextIndex: number
    switch (event.key) {
      case 'ArrowLeft':
        nextIndex = (index - 1 + heroIds.length) % heroIds.length
        break
      case 'ArrowRight':
        nextIndex = (index + 1) % heroIds.length
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = heroIds.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    const nextHeroId = heroIds[nextIndex]
    setChosenHeroId(nextHeroId)
    document.getElementById(tabId(nextHeroId))?.focus()
  }

  return (
    <>
      <div className="hero-grid preset-hero-tabs" role="tablist" aria-label="出击角色">
        {heroIds.map((id, index) => (
          <button
            key={id}
            id={tabId(id)}
            className="hero-tab"
            type="button"
            role="tab"
            aria-selected={id === heroId}
            aria-controls={panelId(id)}
            tabIndex={id === heroId ? 0 : -1}
            onClick={() => setChosenHeroId(id)}
            onKeyDown={(event) => handleTabKey(event, index)}
          >
            <HeroCard heroId={id} />
          </button>
        ))}
      </div>
      {heroIds.map((id) => (
        <div
          key={id}
          id={panelId(id)}
          className="builder-grid preset-hero-panel"
          role="tabpanel"
          aria-labelledby={tabId(id)}
          hidden={id !== heroId}
          tabIndex={0}
        >
          {id === heroId && (
            <>
              <section className="panel">
                <h2>游戏原生预设</h2>
                {!slot ? (
                  <p className="empty">导入存档后显示原生预设。</p>
                ) : slot.presets === null ? (
                  <p className="notice">预设目录未识别，可在工作台查看诊断。</p>
                ) : !slot.presets.length ? (
                  <p className="empty">此存档槽没有预设。</p>
                ) : !heroPresets.length ? (
                  <p className="empty">此角色在当前存档槽没有预设。</p>
                ) : (
                  heroPresets.map((preset) => (
                    <article key={preset.recordIndex} className="record">
                      <div>
                        <strong>{preset.name || '未命名预设'}</strong>
                        <p>
                          {vesselLabel(preset.vesselId)} · 已填{' '}
                          {preset.orderedSlotAssignments.filter(Boolean).length} 槽
                        </p>
                      </div>
                      <button onClick={() => onLoadNative(preset, preset.name)}>载入配装</button>
                    </article>
                  ))
                )}
                {!!heroActive.length && (
                  <details>
                    <summary>当前装备</summary>
                    {heroActive.map((record) => (
                      <article key={record.heroId} className="record">
                        <span>{vesselLabel(record.vesselId)}</span>
                        <button onClick={() => onLoadNative(record)}>查看装备</button>
                      </article>
                    ))}
                  </details>
                )}
                <p className="muted">
                  原生预设目前只读。修改功能将在格式、名称、容量与独立校验得到验证后开放。
                </p>
              </section>
              <section className="panel">
                <h2>网站草稿</h2>
                {!heroDrafts.length && (
                  <p className="empty">
                    {drafts.length ? '此角色还没有保存的草稿。' : '还没有保存的草稿。'}
                  </p>
                )}
                {heroDrafts.map((draft) => {
                  const compatible = matchesSlot(draft)
                  return (
                    <article className="record" key={draft.id}>
                      <div>
                        <strong>{draft.name}</strong>
                        <p>
                          {vesselLabel(draft.vesselId)} ·{' '}
                          {compatible ? '当前存档' : '需重新导入对应存档'}
                        </p>
                      </div>
                      <div className="actions">
                        <button disabled={!compatible} onClick={() => onLoadDraft(draft)}>
                          载入草稿
                        </button>
                        <button
                          aria-label={`删除草稿 ${draft.name}`}
                          onClick={() => onDeleteDraft(draft.id)}
                        >
                          删除
                        </button>
                      </div>
                    </article>
                  )
                })}
              </section>
            </>
          )}
        </div>
      ))}
    </>
  )
}

export function Presets({ filters, onDeleteFilter, onClear, ...heroPresets }: PresetsProps) {
  const { slot, fingerprint, drafts } = heroPresets
  return (
    <>
      <header className="page-header">
        <p className="eyebrow">配装管理</p>
        <h1>预设管理</h1>
        <p>查看游戏配装、载入本地编辑器，并管理已保存的草稿。</p>
      </header>
      <HeroPresets key={`${fingerprint ?? ''}/${slot?.slotId ?? ''}`} {...heroPresets} />
      <section className="panel preset-filters">
        <h2>筛选模板</h2>
        {!filters.length && <p className="muted">还没有保存的模板。</p>}
        {filters.map((filter) => (
          <article key={filter.id} className="record">
            <span>{filter.name}</span>
            <button
              aria-label={`删除模板 ${filter.name}`}
              onClick={() => onDeleteFilter(filter.id)}
            >
              删除
            </button>
          </article>
        ))}
        <button disabled={!drafts.length && !filters.length} onClick={onClear}>
          清除此浏览器的草稿和模板
        </button>
      </section>
    </>
  )
}
