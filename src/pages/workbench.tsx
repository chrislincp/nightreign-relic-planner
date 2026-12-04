import { useEffect, useMemo, useRef, useState } from 'react'
import type { SaveSession } from '@/app/types'
import { summarizeSaveHealth } from '@/domain/save/health'
import { PRESET_LIMIT } from '@/domain/save/preset-limits'
import type { SaveSlot } from '@/domain/save'
import { heroPortrait } from '@/features/heroes/portraits'
import { planningAccess } from '@/features/manual-builder/access'
import { heroIds, heroLabel } from '@/i18n/labels'
import { importSave } from '@/services/import-save'
import type { Draft } from '@/storage/preferences'

interface WorkbenchProps {
  session?: SaveSession
  slot?: SaveSlot
  drafts?: readonly Draft[]
  pendingCount?: number
  onImport: (session: SaveSession) => boolean | Promise<boolean>
  onDownloadBackup?: () => void
  onInventory: () => void
  onIllegalRelics: () => void
  onManual?: () => void
  onOptimizer?: () => void
  onPresets?: () => void
  onExport?: () => void
  onSelectHero?: (heroId: number) => void
}

const welcomeHeroIds = [1, 4, 7] as const

export function Workbench({
  session,
  slot,
  drafts = [],
  pendingCount = 0,
  onImport,
  onDownloadBackup,
  onInventory,
  onIllegalRelics,
  onManual,
  onOptimizer,
  onPresets,
  onExport,
  onSelectHero,
}: WorkbenchProps) {
  const request = useRef<AbortController | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ completed: number; total: number }>()
  const [message, setMessage] = useState<{ text: string; status?: 'success' | 'error' }>()
  const [dragging, setDragging] = useState(false)

  useEffect(() => () => request.current?.abort(), [])

  const access = useMemo(() => (slot ? planningAccess(slot) : undefined), [slot])

  const health = useMemo(
    () => (session && slot ? summarizeSaveHealth(session.document, slot) : undefined),
    [session, slot],
  )

  async function load(file: File) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setMessage(undefined)
    setProgress({ completed: 0, total: 0 })
    try {
      const document = await importSave(file, {
        signal: controller.signal,
        onProgress: (completed, total) => {
          if (request.current === controller) setProgress({ completed, total })
        },
      })
      if (request.current !== controller || controller.signal.aborted) return
      const opened = await onImport({ file, document })
      setMessage(
        opened ? { text: '存档导入成功。', status: 'success' } : { text: '已保留当前存档。' },
      )
    } catch (error) {
      if (request.current !== controller) return
      setMessage(
        controller.signal.aborted
          ? { text: '已取消导入。' }
          : { text: error instanceof Error ? error.message : '解析失败。', status: 'error' },
      )
    } finally {
      if (request.current === controller) {
        request.current = undefined
        setProgress(undefined)
      }
    }
  }

  const fileInput = (
    <input
      ref={input}
      type="file"
      tabIndex={-1}
      aria-hidden="true"
      accept=".sl2"
      aria-label="选择存档"
      className="sr-only file-input"
      onChange={(event) => {
        const file = event.target.files?.[0]
        event.currentTarget.value = ''
        if (file) void load(file)
      }}
    />
  )

  const dropHandlers = {
    onDragOver: (event: React.DragEvent) => {
      event.preventDefault()
      setDragging(true)
    },
    onDragLeave: (event: React.DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
    },
    onDrop: (event: React.DragEvent) => {
      event.preventDefault()
      setDragging(false)
      const file = event.dataTransfer.files[0]
      if (file) void load(file)
    },
  }

  // Empty state: ceremonial dropzone + local privacy commitment
  if (!session) {
    return (
      <>
        <header className="page-header">
          <p className="eyebrow">Local-First Relic Rites Workbench</p>
          <h1>存档工作台</h1>
          <p>导入 PC Steam 存档副本，查看遗物、规划配装并保存本地预设。</p>
        </header>
        <section className="workbench-grid" aria-label="导入和隐私">
          <div
            className={dragging ? 'panel dropzone dragging' : 'panel dropzone'}
            {...dropHandlers}
          >
            <div className="drop-mark-row" aria-hidden="true">
              <span className="drop-mark">◇</span>
              <span className="drop-chibis">
                {welcomeHeroIds.map((id) => {
                  const src = heroPortrait(id)
                  return src ? <img key={id} src={src} alt="" draggable={false} /> : null
                })}
              </span>
            </div>
            <h2>导入存档副本</h2>
            <p>拖放 NR0000.sl2，或从本机选择文件。最大 64 MiB。</p>
            <div className="actions">
              {fileInput}
              <button className="primary" onClick={() => input.current?.click()}>
                选择存档
              </button>
              {progress && <button onClick={() => request.current?.abort()}>取消导入</button>}
            </div>
            {progress && (
              <div className="progress">
                <progress
                  aria-label="存档解析进度"
                  max={progress.total || 1}
                  value={progress.total ? progress.completed : undefined}
                />
                <span>
                  {progress.total
                    ? `验证存档条目 ${progress.completed} / ${progress.total}`
                    : '正在读取副本'}
                </span>
              </div>
            )}
            {message && (
              <p role="status" data-status={message.status}>
                {message.text}
              </p>
            )}
          </div>
          <aside className="panel privacy">
            <div>
              <p className="eyebrow">本地处理</p>
              <h2>存档留在浏览器中</h2>
              <p>
                文件在本页的独立线程内读取。主动保存的筛选模板和本地预设存放在本浏览器，可在预设管理中清理。
              </p>
              <ul className="check-list">
                <li>退出或刷新后，需重新导入文件</li>
                <li>可随时下载导入时的原始副本</li>
                <li>原生预设的读取状态随存档显示</li>
              </ul>
            </div>
            <div className="save-path-hint">
              Steam 存档常见路径：
              <code>%APPDATA%\Nightreign\&lt;SteamID&gt;\NR0000.sl2</code>
            </div>
          </aside>
        </section>
      </>
    )
  }

  const normalCount = slot?.relics.filter((item) => item.kind === 'normal').length ?? 0
  const deepCount = slot?.relics.filter((item) => item.kind === 'deep').length ?? 0
  const unknownCount = slot?.relics.filter((item) => item.kind === 'unknown').length ?? 0
  const presetCount = slot?.presets?.length
  const shortHash =
    session.document.sourceHash.length > 14
      ? `${session.document.sourceHash.slice(0, 8)}…${session.document.sourceHash.slice(-6)}`
      : session.document.sourceHash

  // Loaded state: compact action bar in header + full-stage Dashboard & Chibi Roster!
  return (
    <div
      className={dragging ? 'workbench-loaded dropzone dragging' : 'workbench-loaded dropzone'}
      {...dropHandlers}
    >
      {fileInput}
      <header className="page-header">
        <div className="page-header-row">
          <div>
            <p className="eyebrow">当前存档已就绪</p>
            <h1>存档工作台</h1>
            <p className="workbench-file-meta">
              当前文件：<code>{session.file.name}</code> · SHA-256 <code>{shortHash}</code> ·
              拖入新文件可直接替换会话
            </p>
          </div>
          <div className="actions workbench-header-actions">
            {onDownloadBackup && (
              <button type="button" onClick={onDownloadBackup}>
                下载原始备份
              </button>
            )}
            <button type="button" onClick={() => input.current?.click()}>
              重新导入存档
            </button>
            {progress && (
              <button type="button" onClick={() => request.current?.abort()}>
                取消导入
              </button>
            )}
            {slot && onOptimizer && (
              <button type="button" className="primary" onClick={onOptimizer}>
                开始智能配装 →
              </button>
            )}
          </div>
        </div>
        {progress && (
          <div className="progress">
            <progress
              aria-label="存档解析进度"
              max={progress.total || 1}
              value={progress.total ? progress.completed : undefined}
            />
            <span>
              {progress.total
                ? `验证存档条目 ${progress.completed} / ${progress.total}`
                : '正在读取副本'}
            </span>
          </div>
        )}
        {message && (
          <p className="workbench-status-line" role="status" data-status={message.status}>
            {message.text}
          </p>
        )}
        {health && (
          <section
            className="save-health"
            aria-label="存档健康"
            data-alert={health.issues.length > 0}
          >
            {health.issues.length ? (
              <>
                <strong>存档检查发现异常</strong>
                <ul>
                  {health.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
                {health.illegalCount > 0 && (
                  <button type="button" onClick={onIllegalRelics}>
                    查看非法遗物
                  </button>
                )}
              </>
            ) : (
              <span>
                ✓ 存档健康 · {health.total}/{health.total} 遗物合法 · 表头一致 ·{' '}
                {health.writable ? '支持预设编辑' : '仅供只读浏览'}
              </span>
            )}
          </section>
        )}
      </header>

      <section className="panel panel-altar" aria-label="导入结果">
        <div className="section-heading">
          <h2>导入结果</h2>
          {slot && (
            <button type="button" onClick={onInventory}>
              查看遗物仓库
            </button>
          )}
        </div>
        <dl className="metrics">
          <div>
            <dt>存档槽</dt>
            <dd>{session.document.slots.length}</dd>
          </div>
          <div>
            <dt>普通遗物</dt>
            <dd>{normalCount}</dd>
          </div>
          <div data-metric="deep">
            <dt>深夜遗物</dt>
            <dd>{deepCount}</dd>
          </div>
          {unknownCount > 0 && (
            <div>
              <dt>待识别遗物</dt>
              <dd>{unknownCount}</dd>
            </div>
          )}
          <div>
            <dt>原生预设</dt>
            <dd className={presetCount !== undefined ? undefined : 'small-stat'}>
              {presetCount !== undefined ? `${presetCount} / ${PRESET_LIMIT}` : '未识别'}
            </dd>
          </div>
          <div>
            <dt>写入能力</dt>
            <dd className="small-stat">
              {slot?.nativePresetExport === 'edit' ? '可导出预设变更' : '只读'}
            </dd>
          </div>
        </dl>
        {slot === undefined && <p>存档内没有已识别的活动存档槽。</p>}
      </section>

      <div className="workbench-dashboard">
        {slot && access && onSelectHero && (
          <section className="panel panel-altar workbench-roster-panel" aria-label="渡夜者名册">
            <div className="section-heading">
              <div>
                <h2>渡夜者名册</h2>
                <p className="muted">点击任意 Q 版角色，直接进入该角色的手动配装星坛</p>
              </div>
              {onPresets && (
                <button type="button" className="quiet" onClick={onPresets}>
                  管理全部预设 →
                </button>
              )}
            </div>
            <div className="roster-grid">
              {heroIds.map((id) => {
                const state = access.heroState(id)
                const portrait = heroPortrait(id)
                const nativeCount = slot.presets?.filter((p) => p.heroId === id).length ?? 0
                const localCount = drafts.filter(
                  (d) =>
                    d.heroId === id &&
                    d.slotId === slot.slotId &&
                    d.sourceSaveFingerprint === session.document.sourceHash,
                ).length
                return (
                  <button
                    key={id}
                    type="button"
                    className="roster-card"
                    data-state={state}
                    onClick={() => onSelectHero(id)}
                  >
                    <span className="roster-dot" aria-hidden="true" />
                    {portrait && (
                      <img className="hero-portrait" src={portrait} alt="" draggable={false} />
                    )}
                    <span className="hero-pedestal" aria-hidden="true" />
                    <span className="hero-name">{heroLabel(id)}</span>
                    <span className="roster-sub">
                      {state === 'unlocked'
                        ? `预设 ${nativeCount} · 本地 ${localCount}`
                        : state === 'locked'
                          ? '未解锁'
                          : '待确认'}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        <aside className="workbench-side stack">
          <section className="panel">
            <h2>快捷工作流</h2>
            <div className="workflow-links">
              <button type="button" className="workflow-card" onClick={onInventory}>
                <div>
                  <strong>浏览遗物仓库</strong>
                  <span>检索当前存档槽内的 {slot?.relics.length ?? 0} 件遗物与词条</span>
                </div>
                <span aria-hidden="true">→</span>
              </button>
              {onManual && (
                <button type="button" className="workflow-card" onClick={onManual}>
                  <div>
                    <strong>手动调校 6 槽配装</strong>
                    <span>可视化星坛选槽、锁定核心遗物并查看词条叠加</span>
                  </div>
                  <span aria-hidden="true">→</span>
                </button>
              )}
              {onExport && (
                <button
                  type="button"
                  className={pendingCount > 0 ? 'workflow-card is-brass' : 'workflow-card'}
                  onClick={onExport}
                >
                  <div>
                    <strong>
                      {pendingCount > 0 ? `核对并导出变更（${pendingCount} 项）` : '查看备份与导出'}
                    </strong>
                    <span>下载原始备份、核对变更 Diff 与独立重读校验</span>
                  </div>
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </div>
          </section>

          <details
            className="panel workbench-diagnostics"
            open={
              (session.document.parseDiagnostics.length > 0 && slot === undefined) ||
              session.document.parseDiagnostics.some((item) => item.includes('降级为只读'))
            }
          >
            <summary>
              格式与完整性诊断（{session.document.parseDiagnostics.length || '无异常'}）
            </summary>
            {session.document.parseDiagnostics.length ? (
              <ul className="diagnostics-list">
                {session.document.parseDiagnostics.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">BND4 容器与活动存档槽均已通过读取验证，原始文件保持只读。</p>
            )}
          </details>
        </aside>
      </div>
    </div>
  )
}
