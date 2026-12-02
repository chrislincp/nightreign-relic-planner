import { useEffect, useMemo, useRef, useState } from 'react'
import type { Build } from '@/domain/build/types'
import { gameRules } from '@/domain/effect/catalog'
import type { InventoryFilter } from '@/domain/inventory/filter'
import type { ActiveLoadout, NativePreset } from '@/domain/save'
import { presetExportError } from '@/domain/save/transaction'
import { Select } from '@/features/controls/select'
import {
  editPresetList,
  stagePresetEdit,
  type EditorPatch,
  type PendingEdit,
} from '@/features/presets/session-edits'
import { initialPlanner, type Planner } from '@/features/manual-builder/planner'
import { downloadFile } from '@/features/presets/download-file'
import { AutoBuilder } from '@/pages/auto-builder'
import { ExportSave } from '@/pages/export-save'
import { Inventory } from '@/pages/inventory'
import { ManualBuilder } from '@/pages/manual-builder'
import { Presets } from '@/pages/presets'
import { Workbench } from '@/pages/workbench'
import {
  readPreferences,
  savePreferences,
  type Draft,
  type FilterTemplate,
} from '@/storage/preferences'
import type { SaveSession } from './types'

const navigation = [
  { path: '/', label: '工作台', icon: '◈' },
  { path: '/inventory', label: '遗物仓库', icon: '▤' },
  { path: '/manual', label: '手动配装', icon: '◇' },
  { path: '/optimizer', label: '智能配装', icon: '✧' },
  { path: '/presets', label: '预设管理', icon: '▧' },
  { path: '/export', label: '备份与导出', icon: '↧' },
] as const
type Path = (typeof navigation)[number]['path']
const currentPage = () => navigation.find((item) => item.path === location.pathname)?.path ?? '/'

export function App() {
  const [path, updatePath] = useState(currentPage)
  const [session, setSession] = useState<SaveSession>()
  const [presetEdits, setPresetEdits] = useState<ReadonlyMap<string, NativePreset[]>>(new Map())
  const [pendingEdits, setPendingEdits] = useState<PendingEdit[]>([])
  const [slotId, setSlotId] = useState('')
  const [planner, setPlanner] = useState<Planner>()
  const [dirty, setDirty] = useState(false)
  const [editorKey, setEditorKey] = useState(0)
  const [workbenchKey, setWorkbenchKey] = useState(0)
  const [conditions, setConditions] = useState<Record<string, boolean>>({})
  const [preferences, setPreferences] = useState(readPreferences)
  const [notice, setNotice] = useState<{
    text: string
    error?: boolean
    preset?: Pick<Draft, 'id' | 'heroId'>
  }>()
  const [revealPreset, setRevealPreset] = useState<Pick<Draft, 'id' | 'heroId'>>()
  useEffect(() => {
    if (!notice || notice.preset) return
    const timer = window.setTimeout(() => setNotice(undefined), notice.error ? 8000 : 4000)
    return () => window.clearTimeout(timer)
  }, [notice])
  const main = useRef<HTMLElement>(null)
  const initial = useRef(true)
  const slot = session?.document.slots.find((record) => record.slotId === slotId)
  const editedSlot =
    slot && presetEdits.has(slotId) ? { ...slot, presets: presetEdits.get(slotId)! } : slot
  const patches = useMemo(() => pendingEdits.map((entry) => entry.patch), [pendingEdits])
  useEffect(() => {
    if (!patches.length) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [patches.length])
  useEffect(() => {
    const onPopState = () => updatePath(currentPage())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  useEffect(() => {
    if (initial.current) {
      initial.current = false
      return
    }
    window.scrollTo({ top: 0 })
    main.current?.focus({ preventScroll: true })
  }, [path])

  function go(next: Path) {
    if (path === next) return
    history.pushState(null, '', next)
    updatePath(next)
  }
  function acceptChanges(message: string) {
    return !dirty || window.confirm(message)
  }
  function switchSlot(next: string, source = session) {
    const selected = source?.document.slots.find((item) => item.slotId === next)
    setSlotId(selected?.slotId ?? '')
    setPlanner(
      selected && source ? initialPlanner(selected, source.document.sourceHash) : undefined,
    )
    setEditorKey((key) => key + 1)
    setConditions({})
    setDirty(false)
    setNotice(undefined)
    setRevealPreset(undefined)
  }
  function openSession(next: SaveSession) {
    if (
      (dirty || patches.length) &&
      !window.confirm('重新导入会清除本次会话的配装和预设变更。是否继续？')
    )
      return false
    setPresetEdits(new Map())
    setPendingEdits([])
    setSession(next)
    switchSlot(next.document.slots[0]?.slotId ?? '', next)
    return true
  }
  function closeSession() {
    if (
      (dirty || patches.length) &&
      !window.confirm('关闭存档会清除本次会话的配装和预设变更。是否继续？')
    )
      return
    setPresetEdits(new Map())
    setPendingEdits([])
    setSession(undefined)
    setWorkbenchKey((key) => key + 1)
    switchSlot('')
    go('/')
  }
  function commitPreferences(next: typeof preferences) {
    try {
      savePreferences(next)
      setPreferences(next)
      return true
    } catch {
      setNotice({ text: '浏览器存储不可用或空间不足。本次更改未保存。', error: true })
      return false
    }
  }
  function editPreset(patch: EditorPatch) {
    if (!editedSlot || !session) return '当前存档槽不可编辑。'
    try {
      const rows = editPresetList(session.document, editedSlot, patch)
      setPendingEdits(stagePresetEdit(pendingEdits, patch, rows))
      setPresetEdits(new Map(presetEdits).set(slotId, rows))
      setNotice({ text: '游戏预设列表已更新，可在「备份与导出」核对变更。' })
      return null
    } catch (error) {
      return error instanceof Error ? error.message : '无法更新预设。'
    }
  }
  function editGamePreset(patch: EditorPatch) {
    const error = editPreset(patch)
    if (error) setNotice({ text: error, error: true })
  }
  function addLocalPreset(draft: Draft, name: string) {
    if (
      !session ||
      draft.slotId !== slot?.slotId ||
      draft.sourceSaveFingerprint !== session.document.sourceHash
    )
      return '请重新导入与此本地预设对应的存档并选择原存档槽。'
    const patch: EditorPatch = {
      action: 'add',
      name,
      build: draft,
      sourceSaveFingerprint: draft.sourceSaveFingerprint,
    }
    const issue = presetExportError(session.document, {
      sourceHash: draft.sourceSaveFingerprint,
      patches: [...patches, patch],
    })
    return issue ?? editPreset(patch)
  }
  function editExisting(recordIndex: number, name?: string) {
    const expected = editedSlot?.presets?.find((row) => row.recordIndex === recordIndex)
    if (!expected || !session) return
    const target = {
      recordIndex,
      expected,
      slotId,
      sourceSaveFingerprint: session.document.sourceHash,
    }
    editGamePreset(
      name === undefined
        ? { ...target, action: 'delete', confirmed: true }
        : { ...target, action: 'rename', name },
    )
  }
  function saveFilter(name: string, filter: InventoryFilter) {
    const template: FilterTemplate = { id: crypto.randomUUID(), name, filter }
    const success = commitPreferences({
      ...preferences,
      filters: [...preferences.filters, template],
    })
    if (success) setNotice({ text: '筛选模板已保存。' })
    return success
  }
  function saveDraft(name: string, build: Build) {
    if (
      !slot ||
      !session ||
      slot.slotId !== build.slotId ||
      session.document.sourceHash !== build.sourceSaveFingerprint
    ) {
      setNotice({ text: '当前配装与存档槽不匹配，请重新载入配装。', error: true })
      return false
    }
    const draft: Draft = {
      ...build,
      id: crypto.randomUUID(),
      name,
      locks: planner?.locks,
      conditions,
    }
    const success = commitPreferences({ ...preferences, drafts: [...preferences.drafts, draft] })
    if (success) {
      setDirty(false)
      setNotice({
        text: `预设「${name}」保存成功，是否前往预设管理查看？`,
        preset: { id: draft.id, heroId: draft.heroId },
      })
    }
    return success
  }
  function loadDraft(draft: Draft) {
    if (
      draft.sourceSaveFingerprint !== session?.document.sourceHash ||
      draft.slotId !== slot?.slotId
    ) {
      setNotice({ text: '请重新导入与本地预设对应的原始备份。', error: true })
      return
    }
    if (
      !draft.orderedSlotAssignments.every(
        (id) => id === null || slot.relics.some((relic) => relic.stableInstanceId === id),
      )
    ) {
      setNotice({ text: '本地预设中的遗物实例无法在当前存档槽中核对。', error: true })
      return
    }
    if (!acceptChanges('载入本地预设会替换未保存的配装。是否继续？')) return
    const locks = [...new Set(draft.locks ?? [])].filter((index) =>
      Boolean(draft.orderedSlotAssignments[index]),
    )
    setPlanner({ build: draft, locks })
    setEditorKey((key) => key + 1)
    setDirty(false)
    setConditions(draft.conditions ?? {})
    go('/manual')
  }
  function loadNative(loadout: ActiveLoadout, name?: string) {
    if (!session || !slot || !acceptChanges('载入原生配装会替换未保存的配装。是否继续？')) return
    setPlanner({
      build: {
        ...loadout,
        mode: loadout.orderedSlotAssignments.slice(3).some(Boolean) ? 'deep' : 'normal',
        sourceSaveFingerprint: session.document.sourceHash,
        slotId: slot.slotId,
        name,
      },
      locks: [],
    })
    setEditorKey((key) => key + 1)
    setDirty(false)
    setConditions({})
    go('/manual')
  }
  const solverKey = planner
    ? JSON.stringify([
        slotId,
        planner.build.heroId,
        planner.build.vesselId,
        planner.build.mode,
        planner.locks.map((index) => [index, planner.build.orderedSlotAssignments[index]]),
        conditions,
      ])
    : ''
  const contextKey = (session?.document.sourceHash ?? '') + '/' + slotId
  const needsSlot = !slot && (path === '/inventory' || path === '/manual' || path === '/optimizer')
  const needsSave = !session && path === '/export'
  const current = navigation.find((page) => page.path === path)
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        跳转至内容
      </a>
      <aside className="rail">
        <div className="brand">
          <span className="brand-glyph" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <div>
            <span>黑夜君临</span>
            <strong>遗物工作台</strong>
          </div>
        </div>
        <nav aria-label="主导航">
          {navigation.map(({ path: next, label, icon }) => (
            <button
              key={next}
              aria-current={next === path ? 'page' : undefined}
              onClick={() => go(next)}
            >
              <span aria-hidden="true">{icon}</span>
              {label}
            </button>
          ))}
        </nav>
        <footer className="rail-footer">
          PC Steam
          <br />
          本地存档工具
        </footer>
      </aside>
      <div className="app-stage">
        <header className="topbar">
          <span className="breadcrumb">
            遗物工作台 <span aria-hidden="true">/</span> {current?.label}
          </span>
          <div className="session-controls">
            <span className="tag">
              {session
                ? session.document.writeCapability === 'preset-edit'
                  ? '支持预设导出'
                  : '只读存档'
                : '未导入'}
            </span>
            {session && (
              <Select
                className="slot-select"
                label="存档槽"
                value={slotId}
                placeholder="未识别到存档槽"
                options={session.document.slots.map((item, index) => ({
                  value: item.slotId,
                  label: item.name || `存档槽 ${index + 1}`,
                }))}
                onChange={(next) => {
                  if (acceptChanges('切换存档槽会清除未保存的配装。是否继续？')) switchSlot(next)
                }}
              />
            )}
            {session && (
              <button className="quiet" onClick={closeSession}>
                关闭存档
              </button>
            )}
          </div>
        </header>
        <main id="main" tabIndex={-1} ref={main}>
          {notice && (
            <div className="global-notice">
              <span role={notice.error ? 'alert' : 'status'}>{notice.text}</span>
              {notice.preset ? (
                <div className="actions">
                  <button
                    className="primary"
                    onClick={() => {
                      setRevealPreset(notice.preset)
                      setNotice(undefined)
                      go('/presets')
                    }}
                  >
                    前往查看
                  </button>
                  <button onClick={() => setNotice(undefined)}>留在此页</button>
                </div>
              ) : (
                <button onClick={() => setNotice(undefined)} aria-label="关闭提示">
                  ×
                </button>
              )}
            </div>
          )}
          <div hidden={path !== '/'}>
            <Workbench
              key={workbenchKey}
              session={session}
              slot={slot}
              onImport={openSession}
              onInventory={() => go('/inventory')}
            />
            {session && (
              <section className="panel actions workbench-download">
                <button onClick={() => downloadFile(session.file, 'NR0000-原始备份.sl2')}>
                  下载原始备份
                </button>
                <button onClick={() => go('/export')}>查看备份与导出</button>
              </section>
            )}
          </div>
          {(needsSlot || needsSave) && (
            <section className="panel empty-page">
              <h1>{current?.label}</h1>
              <p>{session ? '当前文件中没有已识别的活动存档槽。' : '请先导入存档副本。'}</p>
              <button className="primary" onClick={() => go('/')}>
                前往工作台
              </button>
            </section>
          )}
          {slot && planner && (
            <div key={'planner/' + contextKey}>
              <div hidden={path !== '/inventory'}>
                <Inventory slot={slot} templates={preferences.filters} onSaveFilter={saveFilter} />
              </div>
              <div hidden={path !== '/manual'}>
                <ManualBuilder
                  key={editorKey}
                  slot={slot}
                  planner={planner}
                  onPlanner={(value) => {
                    setPlanner(value)
                    setDirty(true)
                  }}
                  onSaveDraft={saveDraft}
                  onNotice={(text, error) => setNotice({ text, error })}
                  onPresets={() => go('/presets')}
                  onSolve={() => go('/optimizer')}
                />
              </div>
              <div hidden={path !== '/optimizer'}>
                <AutoBuilder
                  key={solverKey}
                  slot={slot}
                  planner={planner}
                  conditions={conditions}
                  onApply={(build) => {
                    const sameVessel =
                      build.heroId === planner.build.heroId &&
                      build.vesselId === planner.build.vesselId
                    setPlanner({ build, locks: sameVessel ? planner.locks : [] })
                    setDirty(true)
                    go('/manual')
                  }}
                  onManual={() => go('/manual')}
                />
              </div>
            </div>
          )}
          <div hidden={path !== '/presets'}>
            <Presets
              revealPreset={revealPreset}
              onAddLocalPreset={addLocalPreset}
              slot={editedSlot}
              build={planner?.build}
              onAddPreset={(name) => {
                if (planner && session)
                  editGamePreset({
                    action: 'add',
                    name,
                    build: planner.build,
                    sourceSaveFingerprint: session.document.sourceHash,
                  })
              }}
              onRenamePreset={editExisting}
              onDeletePreset={(index) => editExisting(index)}
              fingerprint={session?.document.sourceHash}
              drafts={preferences.drafts}
              filters={preferences.filters}
              onLoadDraft={loadDraft}
              onLoadNative={loadNative}
              onDeleteDraft={(id) =>
                commitPreferences({
                  ...preferences,
                  drafts: preferences.drafts.filter((draft) => draft.id !== id),
                })
              }
              onDeleteFilter={(id) =>
                commitPreferences({
                  ...preferences,
                  filters: preferences.filters.filter((filter) => filter.id !== id),
                })
              }
              onClear={() => {
                if (window.confirm('清除此浏览器中的所有本地预设和筛选模板？'))
                  commitPreferences({ drafts: [], filters: [] })
              }}
            />
          </div>
          {session && (
            <div hidden={path !== '/export'} key={contextKey}>
              <ExportSave session={session} active={path === '/export'} patches={patches} />
            </div>
          )}
          <footer className="build-footer">
            规则目录 · App {gameRules.gameVersion.app} / Regulation{' '}
            {gameRules.gameVersion.regulation} · {gameRules.dataVersion}
          </footer>
        </main>
      </div>
    </div>
  )
}
