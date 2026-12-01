import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import type { Build } from '@/domain/build/types'
import type { SaveSlot, ActiveLoadout, NativePreset } from '@/domain/save'
import {
  PRESET_LIMIT,
  PRESET_NAME_HINT,
  PRESET_NAME_LIMIT,
  fitsPresetNameInput,
  presetNameError,
} from '@/domain/save/preset-limits'
import { HeroCard } from '@/features/heroes/hero-card'
import { heroIds as rosterIds, heroLabel, vesselLabel } from '@/i18n/labels'
import type { Draft, FilterTemplate } from '@/storage/preferences'

interface HeroPresetsProps {
  slot?: SaveSlot
  fingerprint?: string
  build?: Build
  drafts: Draft[]
  onLoadDraft: (draft: Draft) => void
  onLoadNative: (loadout: ActiveLoadout, name?: string) => void
  onDeleteDraft: (id: string) => void
  onAddPreset: (name: string) => void
  onRenamePreset: (recordIndex: number, name: string) => void
  onDeletePreset: (recordIndex: number) => void
}

interface PresetsProps extends HeroPresetsProps {
  filters: FilterTemplate[]
  onDeleteFilter: (id: string) => void
  onClear: () => void
}

interface PresetNameFormProps {
  initialName?: string
  onSubmit: (name: string) => void
  onCancel?: () => void
}

function PresetNameForm({ initialName = '', onSubmit, onCancel }: PresetNameFormProps) {
  const id = useId()
  const [name, setName] = useState(initialName)
  const [inputError, setInputError] = useState('')
  const error = inputError || presetNameError(name)
  const showError = !!error && (!!inputError || name.length > 0)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (error) return
    onSubmit(name)
    setName('')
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
          {onCancel ? '保存' : '新增原生预设'}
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
    if (element && !element.open) element.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="panel"
      aria-labelledby={heading}
      onClose={onClose}
      style={{ width: 'min(32rem, calc(100% - 2rem))', color: 'var(--text)' }}
    >
      <h3 id={heading}>{title}</h3>
      {children(() => dialog.current?.close())}
    </dialog>
  )
}

function PresetRecord({
  preset,
  onLoadNative,
  onRenamePreset,
  onDeletePreset,
}: Pick<HeroPresetsProps, 'onLoadNative' | 'onRenamePreset' | 'onDeletePreset'> & {
  preset: NativePreset
}) {
  const [action, setAction] = useState<'rename' | 'delete'>()
  const details = useId()
  const name = preset.name || '未命名预设'
  const title = `${name}（记录 #${preset.recordIndex}）`

  return (
    <article className="record" aria-labelledby={details}>
      <div id={details}>
        <strong>{name}</strong>
        <p>
          {vesselLabel(preset.vesselId)} · 已填{' '}
          {preset.orderedSlotAssignments.filter(Boolean).length} 槽 · 记录 #{preset.recordIndex}
          {preset.selected && ' · 游戏当前选中'}
        </p>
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
              onSubmit={(name) => {
                onRenamePreset(preset.recordIndex, name)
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
              <p>确认后会将这条记录加入待删除清单。下载修改版存档前仍可核对清单。</p>
              <div className="actions">
                <button type="button" onClick={close}>
                  取消
                </button>
                <button
                  type="button"
                  className="primary"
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

function HeroPresets({
  slot,
  fingerprint,
  build,
  drafts,
  onLoadDraft,
  onLoadNative,
  onDeleteDraft,
  onAddPreset,
  onRenamePreset,
  onDeletePreset,
}: HeroPresetsProps) {
  const id = useId()
  const presets = slot?.presets ?? []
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
                <div className="section-heading">
                  <h2>游戏原生预设</h2>
                  {Array.isArray(slot?.presets) && (
                    <span>
                      此存档槽全部角色 {presets.length}/{PRESET_LIMIT}
                    </span>
                  )}
                </div>
                <p className="muted">
                  编辑后前往「备份与导出」核对并下载修改副本。要删除游戏当前选中的预设，请先在游戏中切换到另一套，保存后重新导入。
                </p>
                {Array.isArray(slot?.presets) && (
                  <div className="effect-section">
                    {canAddPreset ? (
                      <>
                        <p className="muted">
                          将当前配装新增为原生预设 · {heroLabel(currentBuild.heroId)} ·{' '}
                          {vesselLabel(currentBuild.vesselId)}
                        </p>
                        <PresetNameForm
                          onSubmit={(name) => {
                            if (canAddPreset) onAddPreset(name)
                          }}
                        />
                      </>
                    ) : (
                      <p className="muted">
                        {presets.length >= PRESET_LIMIT
                          ? '此存档槽的预设已达上限。删除一条预设后可以新增。'
                          : '请先在手动配装中选择角色和容器，或应用智能配装结果。'}
                      </p>
                    )}
                  </div>
                )}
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
                    <PresetRecord
                      key={preset.recordIndex}
                      preset={preset}
                      onLoadNative={onLoadNative}
                      onRenamePreset={onRenamePreset}
                      onDeletePreset={(recordIndex) => {
                        onDeletePreset(recordIndex)
                        document.getElementById(panelId(id))?.focus({ preventScroll: true })
                      }}
                    />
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
        <p>管理本次会话的原生预设，并查看游戏配装和网站草稿。</p>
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
