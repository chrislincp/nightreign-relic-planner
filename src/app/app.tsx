import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Build } from '@/domain/build/types'
import { gameRules } from '@/domain/effect/catalog'
import type { InventoryFilter } from '@/domain/inventory/filter'
import type { NightlordFilters } from '@/domain/reference/predictor'
import type { Relic } from '@/domain/relic/types'
import type { ActiveLoadout, NativePreset } from '@/domain/save'
import { presetExportError } from '@/domain/save/transaction'
import { checkSlotEligibility } from '@/domain/vessel/eligibility'
import { ConfirmDialog, type ConfirmDialogProps } from '@/features/controls/confirm-dialog'
import { Select } from '@/features/controls/select'
import { vesselAccess } from '@/features/manual-builder/access'
import {
  editPresetList,
  stagePresetEdit,
  undoPendingEdit,
  type EditorPatch,
  type PendingEdit,
} from '@/features/presets/session-edits'
import { initialPlanner, vesselOptions, type Planner } from '@/features/manual-builder/planner'
import { downloadFile } from '@/features/presets/download-file'
import { ReferencePage } from '@/pages/reference'
import { AutoBuilder } from '@/pages/auto-builder'
import { ExportSave } from '@/pages/export-save'
import { Inventory } from '@/pages/inventory'
import { ManualBuilder } from '@/pages/manual-builder'
import { Presets } from '@/pages/presets'
import { Workbench } from '@/pages/workbench'
import {
  clearCleanupMemos,
  readPreferences,
  savePreferences,
  type Draft,
  type FilterTemplate,
} from '@/storage/preferences'
import type { SaveSession } from './types'

const navigation = [
  { path: '/', label: '工作台', iconPath: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z' },
  { path: '/inventory', label: '遗物仓库', iconPath: 'M4 6h16M4 12h16M4 18h10' },
  {
    path: '/manual',
    label: '手动配装',
    iconPath: 'M12 2l3 7h7l-5.5 4 2 7L12 16l-6.5 4 2-7L2 9h7l3-7z',
  },
  {
    path: '/optimizer',
    label: '智能配装',
    iconPath:
      'M12 3v3m0 12v3M3 12h3m12 0h3m-2.6-6.4l-2.1 2.1M7.7 16.3l-2.1 2.1m0-12.8l2.1 2.1m8.6 8.6l2.1 2.1',
  },
  { path: '/presets', label: '预设管理', iconPath: 'M5 5h14v14H5V5zm4 4h6m-6 4h6' },
  { path: '/export', label: '备份与导出', iconPath: 'M12 3v12m0 0l-4-4m4 4l4-4M4 19h16' },
] as const
const referenceRoute = {
  path: '/reference',
  label: '资料图鉴',
  iconPath: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21V5.5zM8 7h8M8 11h6',
} as const
const routes = [...navigation, referenceRoute]
type Path = (typeof routes)[number]['path']
const currentPage = () => routes.find((item) => item.path === location.pathname)?.path ?? '/'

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
    undo?: () => boolean
  }>()
  const [confirmRequest, setConfirmRequest] =
    useState<Omit<ConfirmDialogProps, 'onConfirm' | 'onCancel'>>()
  const confirmResolver = useRef<((confirmed: boolean) => void) | undefined>(undefined)
  const askConfirm = useCallback((options: Omit<ConfirmDialogProps, 'onConfirm' | 'onCancel'>) => {
    confirmResolver.current?.(false)
    return new Promise<boolean>((resolve) => {
      confirmResolver.current = resolve
      setConfirmRequest(options)
    })
  }, [])
  const resolveConfirm = useCallback((confirmed: boolean) => {
    const resolve = confirmResolver.current
    confirmResolver.current = undefined
    setConfirmRequest(undefined)
    resolve?.(confirmed)
  }, [])
  const [revealPreset, setRevealPreset] = useState<Pick<Draft, 'id' | 'heroId'>>()
  const [illegalFilterRequest, setIllegalFilterRequest] = useState<number>()
  const [inventoryQueryRequest, setInventoryQueryRequest] = useState<{
    query: string
    nonce: number
  }>()
  const [predictorFilters, setPredictorFilters] = useState<NightlordFilters>({})
  const [manualSeed, setManualSeed] = useState<{ targetIndex?: number; query?: string }>()
  const [solverSeed, setSolverSeed] = useState<{
    nonce: number
    boss?: { id: string; name: string; effectIds: readonly number[]; portrait?: string }
    requiredIds: string[]
    tab: 'targets' | 'required' | 'advanced'
  }>({ nonce: 0, requiredIds: [], tab: 'targets' })
  const [focusPresetHero, setFocusPresetHero] = useState<{ heroId: number; nonce: number }>()
  useEffect(() => {
    if (!notice || notice.preset) return
    const duration = notice.error ? 8000 : notice.undo ? 6500 : 4000
    const timer = window.setTimeout(() => setNotice(undefined), duration)
    return () => window.clearTimeout(timer)
  }, [notice])
  const main = useRef<HTMLElement>(null)
  const initial = useRef(true)
  const slot = session?.document.slots.find((record) => record.slotId === slotId)
  const editedSlot =
    slot && presetEdits.has(slotId) ? { ...slot, presets: presetEdits.get(slotId)! } : slot
  const patches = useMemo(() => pendingEdits.map((entry) => entry.patch), [pendingEdits])
  const pendingNativeReferenceIds = useMemo(
    () =>
      patches.flatMap((patch) =>
        patch.action === 'add' && patch.build.slotId === slotId
          ? patch.build.orderedSlotAssignments.filter((id): id is string => id !== null)
          : [],
      ),
    [patches, slotId],
  )
  const renamedPresetIndexes = useMemo(
    () =>
      new Set(
        patches.flatMap((patch) =>
          patch.action === 'rename' && patch.slotId === slotId ? [patch.recordIndex] : [],
        ),
      ),
    [patches, slotId],
  )
  function deleteFilter(id: string) {
    const removedIndex = preferences.filters.findIndex((filter) => filter.id === id)
    const removed = removedIndex >= 0 ? preferences.filters[removedIndex] : undefined
    if (!removed) return
    const success = commitPreferences({
      ...preferences,
      filters: preferences.filters.filter((filter) => filter.id !== id),
    })
    if (success) {
      setNotice({
        text: `已删除筛选模板「${removed.name}」。`,
        undo: () => {
          const currentPrefs = readPreferences()
          if (currentPrefs.filters.some((item) => item.id === removed.id)) {
            setPreferences(currentPrefs)
            return true
          }
          const restored = [...currentPrefs.filters]
          restored.splice(Math.min(removedIndex, restored.length), 0, removed)
          return commitPreferences({ ...currentPrefs, filters: restored })
        },
      })
    }
  }
  const getNativeAddError = useCallback(
    (build: Build, name = 'Build') => {
      if (
        !session ||
        build.slotId !== slotId ||
        build.sourceSaveFingerprint !== session.document.sourceHash
      )
        return '请重新导入与此配装对应的存档并选择原存档槽。'
      return presetExportError(session.document, {
        sourceHash: session.document.sourceHash,
        patches: [
          ...patches,
          { action: 'add', name, build, sourceSaveFingerprint: build.sourceSaveFingerprint },
        ],
      })
    },
    [session, slotId, patches],
  )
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
  async function acceptChanges(title: string, message: string) {
    if (!dirty) return true
    return askConfirm({ title, message, confirmLabel: '继续替换', danger: true })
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
    setIllegalFilterRequest(undefined)
    setInventoryQueryRequest(undefined)
    setManualSeed(undefined)
    setSolverSeed({ nonce: 0, requiredIds: [], tab: 'targets' })
  }
  async function openSession(next: SaveSession) {
    if (dirty || patches.length) {
      const confirmed = await askConfirm({
        title: '替换当前存档会话？',
        message: '重新导入会清除本次会话未保存的配装和暂存的预设变更。是否继续？',
        confirmLabel: '替换会话',
        danger: true,
      })
      if (!confirmed) return false
    }
    setPresetEdits(new Map())
    setPendingEdits([])
    setSession(next)
    switchSlot(next.document.slots[0]?.slotId ?? '', next)
    return true
  }
  async function closeSession() {
    if (dirty || patches.length) {
      const confirmed = await askConfirm({
        title: '关闭当前存档？',
        message: '关闭存档会清除本次会话的配装和预设变更。是否继续？',
        confirmLabel: '关闭存档',
        danger: true,
      })
      if (!confirmed) return
    }
    setPresetEdits(new Map())
    setPendingEdits([])
    setSession(undefined)
    setWorkbenchKey((key) => key + 1)
    switchSlot('')
    go('/')
  }
  function undoPatchAt(index: number) {
    if (!session) return
    try {
      const next = undoPendingEdit(session.document, pendingEdits, index)
      setPendingEdits(next.pending)
      setPresetEdits(next.presetEdits)
      setNotice({ text: '已撤销该条待导出预设变更。' })
    } catch (error) {
      setNotice({
        text: error instanceof Error ? error.message : '无法撤销该变更。',
        error: true,
      })
    }
  }
  async function clearPendingEdits() {
    if (!pendingEdits.length) return
    const confirmed = await askConfirm({
      title: '撤销全部待导出变更？',
      message: `将撤销本次会话中的全部 ${pendingEdits.length} 项待导出预设变更，恢复为导入时的游戏原生预设列表。`,
      confirmLabel: '全部撤销',
      danger: true,
    })
    if (!confirmed) return
    setPendingEdits([])
    setPresetEdits(new Map())
    setNotice({ text: '已撤销全部待导出变更。' })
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
    const issue = getNativeAddError(draft, name)
    return (
      issue ??
      editPreset({
        action: 'add',
        name,
        build: draft,
        sourceSaveFingerprint: draft.sourceSaveFingerprint,
      })
    )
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
  async function loadDraft(draft: Draft) {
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
    if (!(await acceptChanges('替换未保存配装？', '载入本地预设会替换未保存的配装。是否继续？')))
      return
    const locks = [...new Set(draft.locks ?? [])].filter((index) =>
      Boolean(draft.orderedSlotAssignments[index]),
    )
    setPlanner({ build: draft, locks })
    setEditorKey((key) => key + 1)
    setDirty(false)
    setConditions(draft.conditions ?? {})
    go('/manual')
  }
  async function loadNative(loadout: ActiveLoadout, name?: string) {
    if (
      !session ||
      !slot ||
      !(await acceptChanges('替换未保存配装？', '载入原生配装会替换未保存的配装。是否继续？'))
    )
      return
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
  async function openHeroInManual(heroId: number) {
    if (!slot || !session) return
    if (planner && planner.build.heroId !== heroId) {
      if (!(await acceptChanges('切换出击角色？', '切换出击角色会清除未保存的配装。是否继续？')))
        return
      setPlanner({
        build: {
          ...planner.build,
          heroId,
          vesselId: vesselOptions(slot, heroId, 0)[0] ?? 0,
          mode: 'normal',
          orderedSlotAssignments: Array<string | null>(6).fill(null),
          name: undefined,
        },
        locks: [],
      })
      setEditorKey((key) => key + 1)
      setDirty(false)
      setConditions({})
    }
    go('/manual')
  }
  function tryRelicInManual(relic: Relic) {
    if (!slot || !planner) return
    const vessel = vesselAccess(slot, planner.build.heroId, planner.build.vesselId)
    const allSlots = vessel ? [...vessel.normalSlots, ...vessel.deepSlots] : []
    const matchIndex = allSlots.findIndex(
      (slotDef, index) =>
        slotDef.unlockState === 'unlocked' &&
        !planner.locks.includes(index) &&
        checkSlotEligibility(relic, slotDef, slot.slotId, new Set()) === 'eligible',
    )
    setManualSeed({
      targetIndex: matchIndex >= 0 ? matchIndex : undefined,
      query: `#${relic.itemId}`,
    })
    setEditorKey((key) => key + 1)
    if (matchIndex < 0) {
      setNotice({ text: '当前容器暂无匹配该遗物颜色与类型的未锁定槽位，可先切换容器。' })
    }
    go('/manual')
  }
  function pinRequiredRelic(relic: Relic) {
    setSolverSeed((prev) => ({
      nonce: prev.nonce + 1,
      requiredIds: prev.requiredIds.includes(relic.stableInstanceId)
        ? prev.requiredIds
        : [...prev.requiredIds, relic.stableInstanceId],
      tab: 'required',
    }))
    setNotice({ text: '已加入智能配装必带遗物列表。' })
    go('/optimizer')
  }
  const solverKey = planner
    ? JSON.stringify([
        slotId,
        planner.build.heroId,
        planner.build.vesselId,
        planner.build.mode,
        planner.locks.map((index) => [index, planner.build.orderedSlotAssignments[index]]),
        conditions,
        solverSeed.nonce,
      ])
    : ''
  const contextKey = (session?.document.sourceHash ?? '') + '/' + slotId
  const needsSlot = !slot && (path === '/inventory' || path === '/manual' || path === '/optimizer')
  const needsSave = !session && path === '/export'
  const current = routes.find((page) => page.path === path)
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        跳转至内容
      </a>
      <aside className="rail">
        <div className="brand">
          <span className="brand-glyph" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <circle
                cx="12"
                cy="12"
                r="8.5"
                stroke="#6C9EE8"
                strokeWidth="1.3"
                strokeDasharray="3 2"
              />
              <path d="M12 4L19 12L12 20L5 12L12 4Z" stroke="#C8B284" strokeWidth="1.4" />
              <circle cx="12" cy="12" r="2.2" fill="#D7E6FB" />
            </svg>
          </span>
          <div>
            <span>黑夜君临</span>
            <strong>遗物工作台</strong>
          </div>
        </div>
        <nav aria-label="主导航">
          {navigation.map(({ path: next, label, iconPath }) => (
            <button
              key={next}
              aria-current={next === path ? 'page' : undefined}
              data-needs-save={!session && next !== '/' && next !== '/presets' ? 'true' : undefined}
              onClick={() => go(next)}
            >
              <span className="nav-icon" aria-hidden="true">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={iconPath} />
                </svg>
              </span>
              {label}
              {next === '/inventory' && slot && (
                <span className="nav-badge nav-badge-count" aria-hidden="true">
                  {slot.relics.length}
                </span>
              )}
              {next === '/export' && patches.length > 0 && (
                <span className="nav-badge nav-badge-pending" aria-hidden="true">
                  {patches.length}
                </span>
              )}
            </button>
          ))}
          <span className="nav-divider" aria-hidden="true" />
          <button
            className="nav-item-reference"
            aria-current={path === referenceRoute.path ? 'page' : undefined}
            onClick={() => go(referenceRoute.path)}
          >
            <span className="nav-icon" aria-hidden="true">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={referenceRoute.iconPath} />
              </svg>
            </span>
            {referenceRoute.label}
            <span className="nav-badge nav-badge-free" aria-hidden="true">
              免存档
            </span>
          </button>
        </nav>
        <footer className="rail-footer">
          <div className="rail-privacy-card">
            <span className="rail-privacy-status">纯本地离线处理</span>
            <span>存档仅留存于本页内存，零网络上传。</span>
          </div>
          <div className="rail-meta">
            PC Steam · NR0000.sl2
            <br />
            本地存档工具
          </div>
        </footer>
      </aside>
      <div className="app-stage">
        <header className="topbar">
          <span className="breadcrumb">
            遗物工作台 <span aria-hidden="true">/</span> {current?.label}
          </span>
          <div className="session-controls">
            <span
              className="tag"
              data-tone={
                session
                  ? session.document.writeCapability === 'preset-edit'
                    ? 'success'
                    : 'muted'
                  : 'muted'
              }
            >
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
                  void acceptChanges(
                    '切换存档槽？',
                    '切换存档槽会清除未保存的配装。是否继续？',
                  ).then((confirmed) => {
                    if (confirmed) switchSlot(next)
                  })
                }}
              />
            )}
            {session && patches.length > 0 && (
              <button className="pending-pill" onClick={() => go('/export')}>
                待导出 {patches.length} 项 →
              </button>
            )}
            {session && (
              <button className="quiet" onClick={() => void closeSession()}>
                关闭存档
              </button>
            )}
          </div>
        </header>
        <main id="main" tabIndex={-1} ref={main}>
          {notice && (
            <div className="global-notice" data-error={notice.error ? 'true' : undefined}>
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
                <div className="actions">
                  {notice.undo && (
                    <button
                      type="button"
                      onClick={() => {
                        if (notice.undo?.()) setNotice({ text: '已撤销删除。' })
                      }}
                    >
                      撤销
                    </button>
                  )}
                  <button onClick={() => setNotice(undefined)} aria-label="关闭提示">
                    ×
                  </button>
                </div>
              )}
            </div>
          )}
          <div hidden={path !== '/'}>
            <Workbench
              key={workbenchKey}
              session={session}
              slot={editedSlot}
              drafts={preferences.drafts}
              pendingCount={patches.length}
              onImport={openSession}
              onDownloadBackup={
                session ? () => downloadFile(session.file, 'NR0000-原始备份.sl2') : undefined
              }
              onInventory={() => go('/inventory')}
              onIllegalRelics={() => {
                setInventoryQueryRequest(undefined)
                setIllegalFilterRequest((request) => (request ?? 0) + 1)
                go('/inventory')
              }}
              onManual={() => go('/manual')}
              onOptimizer={() => go('/optimizer')}
              onPresets={() => go('/presets')}
              onExport={() => go('/export')}
              onSelectHero={openHeroInManual}
            />
          </div>
          {path === '/reference' && (
            <ReferencePage
              hasSave={Boolean(slot && planner)}
              predictorFilters={predictorFilters}
              onChangePredictorFilters={setPredictorFilters}
              onBossTargets={(id, name, effectIds, portrait) => {
                if (!slot || !planner) {
                  setNotice({ text: '先导入 .sl2 存档副本，即可使用推荐词条生成配装。' })
                  return
                }
                setSolverSeed((seed) => ({
                  nonce: seed.nonce + 1,
                  requiredIds: [],
                  tab: 'targets',
                  boss: { id, name, effectIds, portrait },
                }))
                go('/optimizer')
              }}
              onSearchEffect={(effectId) => {
                if (!slot) {
                  setNotice({ text: '先导入 .sl2 存档副本，即可在遗物仓库筛选此词条。' })
                  return
                }
                setIllegalFilterRequest(undefined)
                setInventoryQueryRequest((prev) => ({
                  query: `#${effectId}`,
                  nonce: (prev?.nonce ?? 0) + 1,
                }))
                go('/inventory')
              }}
            />
          )}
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
                  slot={editedSlot ?? slot}
                  sourceHash={planner.build.sourceSaveFingerprint}
                  originalNativePresets={slot.presets}
                  pendingNativeReferenceIds={pendingNativeReferenceIds}
                  active={path === '/inventory'}
                  illegalFilterRequest={illegalFilterRequest}
                  queryRequest={inventoryQueryRequest}
                  templates={preferences.filters}
                  onSaveFilter={saveFilter}
                  onDeleteFilter={deleteFilter}
                  onOpenPresetHero={(heroId) => {
                    setFocusPresetHero((prev) => ({ heroId, nonce: (prev?.nonce ?? 0) + 1 }))
                    go('/presets')
                  }}
                  onTryRelic={tryRelicInManual}
                  onPinRequiredRelic={pinRequiredRelic}
                />
              </div>
              <div hidden={path !== '/manual'}>
                <ManualBuilder
                  key={editorKey}
                  active={path === '/manual'}
                  slot={slot}
                  planner={planner}
                  initialTargetIndex={manualSeed?.targetIndex}
                  initialQuery={manualSeed?.query}
                  nativeAddError={getNativeAddError(planner.build)}
                  onPlanner={(value) => {
                    setPlanner(value)
                    setDirty(true)
                  }}
                  onSaveDraft={saveDraft}
                  onAddNativePreset={(name) => {
                    if (!session) return '请先导入存档副本。'
                    const issue = getNativeAddError(planner.build, name)
                    if (issue) return issue
                    const result = editPreset({
                      action: 'add',
                      name,
                      build: planner.build,
                      sourceSaveFingerprint: session.document.sourceHash,
                    })
                    if (!result) setDirty(false)
                    return result
                  }}
                  onNotice={(text, error) => setNotice({ text, error })}
                  onPresets={() => go('/presets')}
                  onSolve={() => go('/optimizer')}
                />
              </div>
              <div hidden={path !== '/optimizer'}>
                <AutoBuilder
                  key={solverKey}
                  getNativeAddError={getNativeAddError}
                  slot={slot}
                  planner={planner}
                  conditions={conditions}
                  initialRequiredIds={solverSeed.requiredIds}
                  initialConditionTab={solverSeed.tab}
                  initialBoss={solverSeed.boss}
                  onApply={(build) => {
                    const sameVessel =
                      build.heroId === planner.build.heroId &&
                      build.vesselId === planner.build.vesselId
                    setPlanner({ build, locks: sameVessel ? planner.locks : [] })
                    setDirty(true)
                    go('/manual')
                  }}
                  onSaveDraft={saveDraft}
                  onManual={() => go('/manual')}
                />
              </div>
            </div>
          )}
          <div hidden={path !== '/presets'}>
            <Presets
              revealPreset={revealPreset}
              focusHero={focusPresetHero}
              renamedIndexes={renamedPresetIndexes}
              pendingCount={patches.length}
              onExport={session ? () => go('/export') : undefined}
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
              onLoadDraft={(draft) => void loadDraft(draft)}
              onLoadNative={(loadout, name) => void loadNative(loadout, name)}
              onDeleteDraft={(id) => {
                const removedIndex = preferences.drafts.findIndex((draft) => draft.id === id)
                const removed = removedIndex >= 0 ? preferences.drafts[removedIndex] : undefined
                if (!removed) return
                const success = commitPreferences({
                  ...preferences,
                  drafts: preferences.drafts.filter((draft) => draft.id !== id),
                })
                if (success) {
                  setNotice({
                    text: `已删除本地预设「${removed.name}」。`,
                    undo: () => {
                      const currentPrefs = readPreferences()
                      if (currentPrefs.drafts.some((item) => item.id === removed.id)) {
                        setPreferences(currentPrefs)
                        return true
                      }
                      const restored = [...currentPrefs.drafts]
                      restored.splice(Math.min(removedIndex, restored.length), 0, removed)
                      return commitPreferences({ ...currentPrefs, drafts: restored })
                    },
                  })
                }
              }}
              onDeleteFilter={deleteFilter}
              onClear={() => {
                void askConfirm({
                  title: '清除全部本地数据？',
                  message:
                    '将清除此浏览器中保存的全部本地预设、筛选模板和清理核销备忘，且无法恢复。',
                  confirmLabel: '确认清除',
                  danger: true,
                }).then((confirmed) => {
                  if (confirmed && commitPreferences({ drafts: [], filters: [] })) {
                    try {
                      clearCleanupMemos()
                    } catch {
                      setNotice({ text: '核销备忘未能清除，请检查浏览器存储。', error: true })
                    }
                  }
                })
              }}
            />
          </div>
          {session && (
            <div hidden={path !== '/export'} key={contextKey}>
              <ExportSave
                session={session}
                active={path === '/export'}
                patches={patches}
                onUndoPatch={undoPatchAt}
                onClearPatches={() => void clearPendingEdits()}
                onPresets={() => go('/presets')}
              />
            </div>
          )}
          <footer className="build-footer">
            规则目录 · App {gameRules.gameVersion.app} / Regulation{' '}
            {gameRules.gameVersion.regulation} · {gameRules.dataVersion}
          </footer>
        </main>
      </div>
      {confirmRequest && (
        <ConfirmDialog
          {...confirmRequest}
          onConfirm={() => resolveConfirm(true)}
          onCancel={() => resolveConfirm(false)}
        />
      )}
    </div>
  )
}
