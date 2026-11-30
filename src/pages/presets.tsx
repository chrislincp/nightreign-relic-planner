import type { SaveSlot, ActiveLoadout } from '@/domain/save'
import { heroLabel, vesselLabel } from '@/i18n/labels'
import type { Draft, FilterTemplate } from '@/storage/preferences'

interface PresetsProps {
  slot?: SaveSlot
  fingerprint?: string
  drafts: Draft[]
  filters: FilterTemplate[]
  onLoadDraft: (draft: Draft) => void
  onLoadNative: (loadout: ActiveLoadout, name?: string) => void
  onDeleteDraft: (id: string) => void
  onDeleteFilter: (id: string) => void
  onClear: () => void
}

export function Presets({
  slot,
  fingerprint,
  drafts,
  filters,
  onLoadDraft,
  onLoadNative,
  onDeleteDraft,
  onDeleteFilter,
  onClear,
}: PresetsProps) {
  const active = slot?.activeLoadouts?.filter((record) =>
    record.orderedSlotAssignments.some(Boolean),
  )
  const presetsByHero = new Map<number, NonNullable<SaveSlot['presets']>>()
  for (const preset of slot?.presets ?? []) {
    const existing = presetsByHero.get(preset.heroId)
    if (existing) existing.push(preset)
    else presetsByHero.set(preset.heroId, [preset])
  }
  return (
    <>
      <header className="page-header">
        <p className="eyebrow">配装管理</p>
        <h1>预设管理</h1>
        <p>查看游戏配装、载入本地编辑器，并管理已保存的草稿。</p>
      </header>
      <div className="builder-grid">
        <section className="panel">
          <h2>游戏原生预设</h2>
          {!slot ? (
            <p className="empty">导入存档后显示原生预设。</p>
          ) : slot.presets === null ? (
            <p className="notice">预设目录未识别，可在工作台查看诊断。</p>
          ) : !slot.presets.length ? (
            <p className="empty">此存档槽没有预设。</p>
          ) : (
            <div className="presets-list">
              {[...presetsByHero]
                .sort(([a], [b]) => a - b)
                .map(([heroId, presets]) => (
                  <section key={heroId}>
                    <h3>{heroLabel(heroId)}</h3>
                    {presets
                      .sort((a, b) => a.vesselId - b.vesselId || a.recordIndex - b.recordIndex)
                      .map((preset) => (
                        <article key={preset.recordIndex} className="record">
                          <div>
                            <strong>{preset.name || '未命名预设'}</strong>
                            <p>
                              {vesselLabel(preset.vesselId)} · 已填{' '}
                              {preset.orderedSlotAssignments.filter(Boolean).length} 槽
                            </p>
                          </div>
                          <button onClick={() => onLoadNative(preset, preset.name)}>
                            载入配装
                          </button>
                        </article>
                      ))}
                  </section>
                ))}
            </div>
          )}
          {!!active?.length && (
            <details>
              <summary>当前装备</summary>
              {active.map((record) => (
                <article key={record.heroId} className="record">
                  <span>
                    {heroLabel(record.heroId)} · {vesselLabel(record.vesselId)}
                  </span>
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
          {!drafts.length && <p className="empty">还没有保存的草稿。</p>}
          {drafts.map((draft) => {
            const compatible =
              draft.sourceSaveFingerprint === fingerprint && draft.slotId === slot?.slotId
            return (
              <article className="record" key={draft.id}>
                <div>
                  <strong>{draft.name}</strong>
                  <p>
                    {heroLabel(draft.heroId)} · {vesselLabel(draft.vesselId)} ·{' '}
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
          <h3>筛选模板</h3>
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
      </div>
    </>
  )
}
