import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import type { Build } from '@/domain/build/types'
import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import type { Relic } from '@/domain/relic/types'
import type { SaveSlot, ActiveLoadout, NativePreset } from '@/domain/save'
import {
  PRESET_LIMIT,
  PRESET_NAME_HINT,
  PRESET_NAME_LIMIT,
  fitsPresetNameInput,
  presetNameError,
} from '@/domain/save/preset-limits'
import { HeroCard } from '@/features/heroes/hero-card'
import { heroPortrait } from '@/features/heroes/portraits'
import { heroIds as rosterIds, heroLabel, vesselLabel } from '@/i18n/labels'
import type { Draft, FilterTemplate } from '@/storage/preferences'
import '@/features/presets/preset-list.css'

interface HeroPresetsProps {
  slot?: SaveSlot
  fingerprint?: string
  build?: Build
  drafts: Draft[]
  filters: FilterTemplate[]
  renamedIndexes?: ReadonlySet<number>
  focusHero?: { heroId: number; nonce: number }
  revealPreset?: { id: string; heroId: number }
  onLoadDraft: (draft: Draft) => void
  onLoadNative: (loadout: ActiveLoadout, name?: string) => void
  onDeleteDraft: (id: string) => void
  onDeleteFilter: (id: string) => void
  onClear: () => void
  onAddPreset: (name: string) => void
  onAddLocalPreset?: (draft: Draft, name: string) => string | null
  onRenamePreset: (recordIndex: number, name: string) => void
  onDeletePreset: (recordIndex: number) => void
}

interface PresetsProps extends HeroPresetsProps {
  pendingCount?: number
  onExport?: () => void
}

interface PresetNameFormProps {
  initialName?: string
  submitLabel?: string
  onSubmit: (name: string) => void | boolean
  onCancel?: () => void
}

function PresetNameForm({
  initialName = '',
  submitLabel,
  onSubmit,
  onCancel,
}: PresetNameFormProps) {
  const id = useId()
  const [name, setName] = useState(initialName)
  const [inputError, setInputError] = useState('')
  const error = inputError || presetNameError(name)
  const showError = !!error && (!!inputError || name.length > 0)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (error) return
    if (onSubmit(name) !== false) setName('')
  }

  return (
    <form onSubmit={submit}>
      <label>
        {onCancel ? '预设名称' : '原生预设名称'}
        <input
          autoComplete="off"
          spellCheck={false}
          value={name}
          aria-describedby={`${id}-hint ${id}-length`}
          aria-invalid={showError || undefined}
          onChange={(event) => {
            const next = event.currentTarget.value
            if (
              fitsPresetNameInput(next) ||
              (!fitsPresetNameInput(name) && next.length < name.length)
            ) {
              setName(next)
              setInputError('')
            } else {
              setInputError(PRESET_NAME_HINT)
            }
          }}
          onPaste={(event) => {
            if (/[\r\n]/.test(event.clipboardData.getData('text'))) {
              event.preventDefault()
              setInputError('预设名称须为单行文本，请重新粘贴或编辑。')
            }
          }}
        />
      </label>
      <div id={`${id}-hint`} className="muted" role={showError ? 'alert' : undefined}>
        {showError ? error : PRESET_NAME_HINT}
      </div>
      <div id={`${id}-length`} className="muted">
        名称长度 {name.length}/{PRESET_NAME_LIMIT}
      </div>
      <div className="actions">
        <button type="submit" className="primary" disabled={!!error}>
          {submitLabel ?? (onCancel ? '保存' : '新增原生预设')}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            取消
          </button>
        )}
      </div>
    </form>
  )
}

function PresetDialog({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: (close: () => void) => ReactNode
}) {
  const heading = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    element.querySelector<HTMLButtonElement>('[data-cancel]')?.focus()
    const closeOnNavigation = () => element.close()
    window.addEventListener('popstate', closeOnNavigation)
    return () => window.removeEventListener('popstate', closeOnNavigation)
  }, [])

  return (
    <dialog ref={dialog} className="panel" aria-labelledby={heading} onClose={onClose}>
      <h3 id={heading}>{title}</h3>
      {children(() => dialog.current?.close())}
    </dialog>
  )
}

function PresetSlotDots({
  vesselId,
  assignments,
}: {
  vesselId: number
  assignments: readonly (string | null)[]
}) {
  const definition = gameRules.vessels.get(vesselId)
  if (!definition) return null
  const colorOf = (slot?: { readonly colors: readonly string[] | 'any' }) =>
    slot?.colors === 'any' ? 'any' : slot?.colors.length === 1 ? slot.colors[0] : 'unknown'
  const showDeep = assignments.slice(3).some(Boolean)
  return (
    <span className="slot-dots" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <span
          key={`n-${index}`}
          className="slot-dot"
          data-kind="normal"
          data-color={colorOf(definition.normalSlots[index])}
          data-filled={Boolean(assignments[index])}
        />
      ))}
      {showDeep && (
        <>
          <span className="slot-dots-sep" />
          {[0, 1, 2].map((offset) => (
            <span
              key={`d-${offset}`}
              className="slot-dot"
              data-kind="deep"
              data-color={colorOf(definition.deepSlots[offset])}
              data-filled={Boolean(assignments[offset + 3])}
            />
          ))}
        </>
      )}
    </span>
  )
}

function summarizePresetEffects(
  assignments: readonly (string | null)[],
  relicById: ReadonlyMap<string, Relic>,
) {
  const counts = new Map<number, number>()
  for (const id of assignments) {
    if (!id) continue
    const relic = relicById.get(id)
    if (!relic) continue
    for (const effectId of relic.positiveEffects) {
      counts.set(effectId, (counts.get(effectId) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([effectId, count]) => {
      const label = getEffectLabel(effectId).replace(/\s*\n\s*/g, ' ')
      return count > 1 ? `${label} ×${count}` : label
    })
}

function PresetRecord({
  preset,
  renamed = false,
  effectTags = [],
  onLoadNative,
  onRenamePreset,
  onDeletePreset,
}: Pick<HeroPresetsProps, 'onLoadNative' | 'onRenamePreset' | 'onDeletePreset'> & {
  preset: NativePreset
  renamed?: boolean
  effectTags?: readonly string[]
}) {
  const [action, setAction] = useState<'rename' | 'delete'>()
  const details = useId()
  const name = preset.name || '未命名预设'
  const title = `${name}（记录 #${preset.recordIndex}）`
  const pending = preset.recordIndex < 0

  return (
    <article
      className={pending || renamed ? 'record preset-record-pending' : 'record'}
      aria-labelledby={details}
    >
      <div id={details}>
        <div className="preset-record-title">
          <strong>{name}</strong>
          <span className="tag" data-tone={pending ? 'brass' : 'muted'}>
            {pending ? '待导出' : '游戏原生'}
          </span>
          {renamed && (
            <span className="tag" data-tone="brass">
              已改名 · 待导出
            </span>
          )}
          {preset.selected && (
            <span className="tag" data-tone="success" aria-hidden="true">
              已装备
            </span>
          )}
        </div>
        <div className="preset-record-meta">
          <p>
            {vesselLabel(preset.vesselId)} · 已填{' '}
            {preset.orderedSlotAssignments.filter(Boolean).length} 槽 · 记录 #{preset.recordIndex}
            {preset.selected && ' · 游戏当前选中'}
          </p>
          <PresetSlotDots vesselId={preset.vesselId} assignments={preset.orderedSlotAssignments} />
        </div>
        {effectTags.length > 0 && (
          <div className="preset-effect-tags" aria-hidden="true">
            {effectTags.map((tag) => (
              <span key={tag} className="preset-effect-tag">
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="actions">
        <button type="button" onClick={() => onLoadNative(preset, preset.name)}>
          载入配装
        </button>
        <button
          type="button"
          aria-describedby={details}
          aria-haspopup="dialog"
          onClick={() => setAction('rename')}
        >
          编辑名称
        </button>
        <button
          type="button"
          className="danger"
          aria-describedby={details}
          aria-haspopup="dialog"
          disabled={preset.selected}
          onClick={() => setAction('delete')}
        >
          删除
        </button>
      </div>
      {action === 'rename' && (
        <PresetDialog title={`编辑「${title}」的名称`} onClose={() => setAction(undefined)}>
          {(close) => (
            <PresetNameForm
              initialName={preset.name}
              onSubmit={(nextName) => {
                onRenamePreset(preset.recordIndex, nextName)
                close()
              }}
              onCancel={close}
            />
          )}
        </PresetDialog>
      )}
      {action === 'delete' && (
        <PresetDialog title={`删除「${title}」？`} onClose={() => setAction(undefined)}>
          {(close) => (
            <>
              <p>确认后会将这条记录加入待删除清单。下载修改版存档前仍可核对清单或撤销。</p>
              <div className="actions">
                <button type="button" data-cancel="" onClick={close}>
                  取消
                </button>
                <button
                  type="button"
                  className="danger-solid"
                  onClick={() => {
                    close()
                    onDeletePreset(preset.recordIndex)
                  }}
                >
                  确认删除
                </button>
              </div>
            </>
          )}
        </PresetDialog>
      )}
    </article>
  )
}

interface LocalPresetRecordProps extends Pick<
  HeroPresetsProps,
  'onLoadDraft' | 'onDeleteDraft' | 'onAddLocalPreset'
> {
  id: string
  draft: Draft
  exportIssue?: string
}

function LocalPresetRecord({
  id,
  draft,
  exportIssue,
  onLoadDraft,
  onDeleteDraft,
  onAddLocalPreset,
}: LocalPresetRecordProps) {
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const title = id + '-name'
  const canAdd = !exportIssue

  return (
    <article className="record local-preset-record" id={id} aria-labelledby={title} tabIndex={-1}>
      <div>
        <div className="preset-record-title">
          <strong id={title}>{draft.name}</strong>
          <span className="tag">本地</span>
        </div>
        <div className="preset-record-meta">
          <p>
            {vesselLabel(draft.vesselId)} · 已填{' '}
            {draft.orderedSlotAssignments.filter(Boolean).length} 槽
          </p>
          <PresetSlotDots vesselId={draft.vesselId} assignments={draft.orderedSlotAssignments} />
        </div>
        {exportIssue && <p>{exportIssue}</p>}
      </div>
      <div className="actions">
        <button type="button" onClick={() => onLoadDraft(draft)}>
          载入本地预设
        </button>
        {onAddLocalPreset && (
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={!canAdd}
            onClick={() => {
              setError(null)
              setAdding(true)
            }}
          >
            加入游戏预设
          </button>
        )}
        <button
          type="button"
          className="danger"
          aria-label={`删除本地预设 ${draft.name}`}
          onClick={() => onDeleteDraft(draft.id)}
        >
          删除
        </button>
      </div>
      {adding && canAdd && onAddLocalPreset && (
        <PresetDialog title={`将「${draft.name}」加入游戏预设`} onClose={() => setAdding(false)}>
          {(close) => (
            <>
              <p>新增后可在「备份与导出」下载修改副本。本地预设将继续保存在此浏览器。</p>
              <PresetNameForm
                initialName={presetNameError(draft.name) ? '' : draft.name}
                submitLabel="加入游戏预设"
                onSubmit={(name) => {
                  const issue = onAddLocalPreset(draft, name)
                  if (issue) {
                    setError(issue)
                    return false
                  }
                  close()
                  setAdding(false)
                  return true
                }}
                onCancel={close}
              />
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </PresetDialog>
      )}
    </article>
  )
}

function HeroPresets({
  slot,
  fingerprint,
  build,
  drafts: allDrafts,
  filters,
  renamedIndexes,
  focusHero,
  revealPreset,
  onLoadDraft,
  onLoadNative,
  onDeleteDraft,
  onDeleteFilter,
  onClear,
  onAddPreset,
  onAddLocalPreset,
  onRenamePreset,
  onDeletePreset,
}: HeroPresetsProps) {
  const id = useId()
  const [addingCurrent, setAddingCurrent] = useState(false)
  const relicById = useMemo(
    () => new Map((slot?.relics ?? []).map((relic) => [relic.stableInstanceId, relic])),
    [slot?.relics],
  )
  const presets = slot?.presets ?? []
  const drafts =
    slot && fingerprint
      ? allDrafts.filter(
          (draft) => draft.sourceSaveFingerprint === fingerprint && draft.slotId === slot.slotId,
        )
      : []
  const active =
    slot?.activeLoadouts?.filter((record) => record.orderedSlotAssignments.some(Boolean)) ?? []
  const heroIds = [
    ...new Set([
      ...rosterIds,
      ...presets.map((preset) => preset.heroId),
      ...active.map((record) => record.heroId),
      ...drafts.map((draft) => draft.heroId),
    ]),
  ].sort((a, b) => a - b)
  const defaultHeroId =
    heroIds.find((hid) => presets.some((preset) => preset.heroId === hid)) ??
    drafts[0]?.heroId ??
    active[0]?.heroId ??
    heroIds[0]
  const [chosenHeroId, setChosenHeroId] = useState(defaultHeroId)
  const [lastReveal, setLastReveal] = useState<typeof revealPreset>()
  const [lastFocusHero, setLastFocusHero] = useState<typeof focusHero>()
  if (lastReveal !== revealPreset) {
    setLastReveal(revealPreset)
    if (
      revealPreset &&
      drafts.some((draft) => draft.id === revealPreset.id && draft.heroId === revealPreset.heroId)
    ) {
      setChosenHeroId(revealPreset.heroId)
    }
  }
  if (lastFocusHero !== focusHero) {
    setLastFocusHero(focusHero)
    if (focusHero && heroIds.includes(focusHero.heroId)) {
      setChosenHeroId(focusHero.heroId)
    }
  }
  const heroId = heroIds.includes(chosenHeroId) ? chosenHeroId : defaultHeroId
  const heroPresets = presets
    .filter((preset) => preset.heroId === heroId)
    .sort((a, b) => a.vesselId - b.vesselId || a.recordIndex - b.recordIndex)
  const heroActive = active.filter((record) => record.heroId === heroId)
  const heroDrafts = drafts.filter((draft) => draft.heroId === heroId).reverse()
  const currentBuild =
    build &&
    build.slotId === slot?.slotId &&
    build.sourceSaveFingerprint === fingerprint &&
    build.heroId !== 0 &&
    build.vesselId !== 0
      ? build
      : undefined
  const canAddPreset =
    !!currentBuild && Array.isArray(slot?.presets) && presets.length < PRESET_LIMIT
  const localExportIssue =
    slot?.nativePresetExport !== 'edit' || !Array.isArray(slot.presets)
      ? '当前存档槽无法新增可导出的游戏预设。'
      : presets.length >= PRESET_LIMIT
        ? '此存档槽的游戏预设已达上限。'
        : undefined

  useEffect(() => {
    if (!revealPreset) return
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(id + '-local-' + revealPreset.id)
      if (!row?.getClientRects().length) return
      row.focus({ preventScroll: true })
      row.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [id, revealPreset])

  function localRecordId(draftId: string) {
    return id + '-local-' + draftId
  }

  function tabId(hid: number) {
    return `${id}-tab-${hid}`
  }

  function panelId(hid: number) {
    return `${id}-panel-${hid}`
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
      <section className="panel hero-bar-panel">
        <div className="hero-picker">
          <div id={`${id}-heroes-label`} className="hero-picker-label">
            出击角色
          </div>
          <div
            className="hero-grid preset-hero-tabs"
            role="tablist"
            aria-labelledby={`${id}-heroes-label`}
          >
            {heroIds.map((hid, index) => (
              <button
                key={hid}
                id={tabId(hid)}
                className="hero-tab"
                type="button"
                role="tab"
                aria-selected={hid === heroId}
                aria-controls={panelId(hid)}
                tabIndex={hid === heroId ? 0 : -1}
                onClick={() => setChosenHeroId(hid)}
                onKeyDown={(event) => handleTabKey(event, index)}
              >
                <HeroCard
                  heroId={hid}
                  badge={
                    presets.filter((preset) => preset.heroId === hid).length +
                    drafts.filter((draft) => draft.heroId === hid).length
                  }
                />
              </button>
            ))}
          </div>
        </div>
      </section>

      {heroIds.map((hid) => {
        const portrait = heroPortrait(hid)
        return (
          <div
            key={hid}
            id={panelId(hid)}
            className="preset-hero-panel"
            role="tabpanel"
            aria-labelledby={tabId(hid)}
            hidden={hid !== heroId}
            tabIndex={0}
          >
            {hid === heroId && (
              <div className="presets-split">
                {/* Left Column: Game Native Presets */}
                <section className="panel panel-altar">
                  <div className="section-heading">
                    <div className="preset-column-title">
                      {portrait && (
                        <img
                          className="preset-hero-mini"
                          src={portrait}
                          alt=""
                          aria-hidden="true"
                          draggable={false}
                        />
                      )}
                      <div>
                        <h2>游戏原生预设</h2>
                        {Array.isArray(slot?.presets) && (
                          <span className="muted">
                            此存档槽全部角色 {presets.length}/{PRESET_LIMIT}
                          </span>
                        )}
                      </div>
                    </div>
                    {Array.isArray(slot?.presets) && canAddPreset && (
                      <button
                        type="button"
                        className="primary"
                        aria-haspopup="dialog"
                        onClick={() => setAddingCurrent(true)}
                      >
                        新增原生预设
                      </button>
                    )}
                  </div>

                  {!slot ? (
                    <p className="empty">导入存档后显示游戏原生预设。</p>
                  ) : slot.presets === null ? (
                    <p className="notice">预设目录未识别，可在工作台查看诊断。</p>
                  ) : !heroPresets.length ? (
                    <p className="empty">此角色在当前存档槽还没有游戏原生预设。</p>
                  ) : (
                    heroPresets.map((preset) => (
                      <PresetRecord
                        key={preset.recordIndex}
                        preset={preset}
                        renamed={renamedIndexes?.has(preset.recordIndex)}
                        effectTags={summarizePresetEffects(
                          preset.orderedSlotAssignments,
                          relicById,
                        )}
                        onLoadNative={onLoadNative}
                        onRenamePreset={onRenamePreset}
                        onDeletePreset={(recordIndex) => {
                          onDeletePreset(recordIndex)
                          document.getElementById(panelId(hid))?.focus({ preventScroll: true })
                        }}
                      />
                    ))
                  )}

                  {Array.isArray(slot?.presets) && !canAddPreset && (
                    <p className="muted preset-footnote">
                      {presets.length >= PRESET_LIMIT
                        ? '此存档槽的预设已达上限。删除一条预设后可以新增。'
                        : '在手动配装中选择角色和容器，或应用智能配装结果后，可一键新增为原生预设。'}
                    </p>
                  )}

                  {!!heroActive.length && (
                    <details className="active-equipment-details">
                      <summary>当前装备</summary>
                      {heroActive.map((record) => (
                        <article key={record.heroId} className="record">
                          <span>{vesselLabel(record.vesselId)}</span>
                          <button type="button" onClick={() => onLoadNative(record)}>
                            查看装备
                          </button>
                        </article>
                      ))}
                    </details>
                  )}
                </section>

                {/* Right Column: Browser Local Presets + Saved Filter Templates */}
                <div className="stack">
                  <section className="panel">
                    <div className="section-heading">
                      <h2>本地预设</h2>
                      <span>仅显示当前存档槽的本地预设</span>
                    </div>
                    {!heroDrafts.length ? (
                      <p className="empty">
                        {!slot
                          ? '导入对应的存档副本后可查看本地预设。'
                          : drafts.length
                            ? '此角色还没有保存的本地预设。'
                            : '此存档槽还没有保存的本地预设。'}
                      </p>
                    ) : (
                      heroDrafts.map((draft) => (
                        <LocalPresetRecord
                          key={draft.id}
                          id={localRecordId(draft.id)}
                          draft={draft}
                          exportIssue={onAddLocalPreset ? localExportIssue : undefined}
                          onLoadDraft={onLoadDraft}
                          onDeleteDraft={onDeleteDraft}
                          onAddLocalPreset={onAddLocalPreset}
                        />
                      ))
                    )}
                  </section>

                  <section className="panel preset-filters">
                    <div className="section-heading">
                      <h2>筛选模板</h2>
                      <span>跨角色共用</span>
                    </div>
                    {!filters.length && <p className="muted">还没有保存的模板。</p>}
                    {filters.map((filter) => (
                      <article key={filter.id} className="record">
                        <span>{filter.name}</span>
                        <button
                          type="button"
                          className="danger"
                          aria-label={`删除模板 ${filter.name}`}
                          onClick={() => onDeleteFilter(filter.id)}
                        >
                          删除
                        </button>
                      </article>
                    ))}
                    <div className="actions">
                      <button
                        type="button"
                        className="danger"
                        disabled={!allDrafts.length && !filters.length}
                        onClick={onClear}
                      >
                        清除此浏览器的本地预设和模板
                      </button>
                    </div>
                  </section>
                </div>
              </div>
            )}
          </div>
        )
      })}

      {addingCurrent && canAddPreset && currentBuild && (
        <PresetDialog title="将当前配装新增为原生预设" onClose={() => setAddingCurrent(false)}>
          {(close) => (
            <>
              <p className="muted">
                来源配装：{heroLabel(currentBuild.heroId)} · {vesselLabel(currentBuild.vesselId)}
                。新增后可在「备份与导出」核对并下载。
              </p>
              <PresetNameForm
                submitLabel="新增原生预设"
                onSubmit={(name) => {
                  onAddPreset(name)
                  close()
                  setAddingCurrent(false)
                }}
                onCancel={close}
              />
            </>
          )}
        </PresetDialog>
      )}
    </>
  )
}

export function Presets({ pendingCount = 0, onExport, ...heroPresets }: PresetsProps) {
  const { slot, fingerprint } = heroPresets
  const totalNative = slot?.presets?.length
  return (
    <>
      <header className="page-header">
        <div className="page-header-row">
          <div>
            <p className="eyebrow">配装管理</p>
            <h1>预设管理</h1>
            <p>左侧管理游戏原生预设，右侧管理浏览器本地预设与筛选模板。</p>
          </div>
          <div className="actions">
            {totalNative !== undefined && (
              <span className="tag" data-tone="brass">
                全角色容量 {totalNative} / {PRESET_LIMIT}
              </span>
            )}
            {onExport && (
              <button
                type="button"
                className={pendingCount > 0 ? 'primary' : undefined}
                onClick={onExport}
              >
                {pendingCount > 0 ? `核对并导出（${pendingCount}）→` : '前往备份与导出 →'}
              </button>
            )}
          </div>
        </div>
      </header>
      <HeroPresets key={`${fingerprint ?? ''}/${slot?.slotId ?? ''}`} {...heroPresets} />
    </>
  )
}
