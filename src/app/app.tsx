import { useEffect, useMemo, useRef, useState } from 'react'
import type { Build } from '@/domain/build/types'
import { gameRules } from '@/domain/effect/catalog'
import type { InventoryFilter } from '@/domain/inventory/filter'
import type { ActiveLoadout, NativePreset } from '@/domain/save'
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
  const [notice, setNotice] = useState('')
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
    setNotice('')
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
      setNotice('浏览器存储不可用或空间不足。本次更改未保存。')
      return false
    }
  }
  function editPreset(patch: EditorPatch) {
    if (!editedSlot || !session) return
    try {
      const rows = editPresetList(session.document, editedSlot, patch)
      setPendingEdits(stagePresetEdit(pendingEdits, patch, rows))
      setPresetEdits(new Map(presetEdits).set(slotId, rows))
      setNotice('预设列表已更新。')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '无法更新预设。')
    }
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
    editPreset(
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
    if (success) setNotice('筛选模板已保存。')
    return success
  }
  function saveDraft(name: string, build: Build) {
    if (
      !slot ||
      !session ||
      slot.slotId !== build.slotId ||
      session.document.sourceHash !== build.sourceSaveFingerprint
    )
      return false
    const draft: Draft = {
      ...build,
      id: crypto.randomUUID(),
      name,
      locks: planner?.locks,
      conditions,
    }
    const success = commitPreferences({ ...preferences, drafts: [...preferences.drafts, draft] })
    if (success) setDirty(false)
    return success
  }
  function loadDraft(draft: Draft) {
    if (
      draft.sourceSaveFingerprint !== session?.document.sourceHash ||
      draft.slotId !== slot?.slotId
    ) {
      setNotice('请重新导入与草稿对应的原始备份。')
      return
    }
    if (
      !draft.orderedSlotAssignments.every(
        (id) => id === null || slot.relics.some((relic) => relic.stableInstanceId === id),
      )
    ) {
      setNotice('草稿中的遗物实例无法在当前存档槽中核对。')
      return
    }
    if (!acceptChanges('载入草稿会替换未保存的配装。是否继续？')) return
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
              <label className="slot-select">
                存档槽
                <select
                  aria-label="存档槽"
                  value={slotId}
                  onChange={(event) => {
                    const next = event.target.value
                    if (acceptChanges('切换存档槽会清除未保存的配装。是否继续？')) switchSlot(next)
                  }}
                >
                  {!session.document.slots.length && <option value="">未识别到存档槽</option>}
                  {session.document.slots.map((item, index) => (
                    <option key={item.slotId} value={item.slotId}>
                      {item.name || `存档槽 ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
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
            <div className="global-notice" role="status">
              {notice}
              <button onClick={() => setNotice('')} aria-label="关闭提示">
                ×
              </button>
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
                <Inventory
                  slot={slot}
                  planner={planner}
                  templates={preferences.filters}
                  onSaveFilter={saveFilter}
                />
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
              slot={editedSlot}
              build={planner?.build}
              onAddPreset={(name) => {
                if (planner && session)
                  editPreset({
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
                if (window.confirm('清除此浏览器中的所有遗物草稿和筛选模板？'))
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
