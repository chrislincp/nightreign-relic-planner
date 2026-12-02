import { useEffect, useMemo, useRef, useState } from 'react'
import type { SaveSession } from '@/app/types'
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
  onImport: (session: SaveSession) => boolean
  onInventory: () => void
  onSelectHero?: (heroId: number) => void
}

const welcomeHeroIds = [1, 4, 7] as const

export function Workbench({
  session,
  slot,
  drafts = [],
  onImport,
  onInventory,
  onSelectHero,
}: WorkbenchProps) {
  const request = useRef<AbortController | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ completed: number; total: number }>()
  const [message, setMessage] = useState<{ text: string; status?: 'success' | 'error' }>()
  const [dragging, setDragging] = useState(false)

  useEffect(() => () => request.current?.abort(), [])

  const access = useMemo(() => (slot ? planningAccess(slot) : undefined), [slot])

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
      const opened = onImport({ file, document })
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

  return (
    <>
      <header className="page-header">
        <p className="eyebrow">Local-First Relic Rites Workbench</p>
        <h1>存档工作台</h1>
        <p>导入 PC Steam 存档副本，查看遗物、规划配装并保存本地预设。</p>
      </header>
      <section
        className={session ? 'workbench-grid is-loaded' : 'workbench-grid'}
        aria-label="导入和隐私"
      >
        <div
          className={dragging ? 'panel dropzone dragging' : 'panel dropzone'}
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setDragging(false)
          }}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            const file = event.dataTransfer.files[0]
            if (file) void load(file)
          }}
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
          <h2>{session ? '重新导入存档' : '导入存档副本'}</h2>
          <p>拖放 NR0000.sl2，或从本机选择文件。最大 64 MiB。</p>
          <div className="actions">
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
          {!session && (
            <div className="save-path-hint">
              Steam 存档常见路径：
              <code>%APPDATA%\Nightreign\&lt;SteamID&gt;\NR0000.sl2</code>
            </div>
          )}
        </aside>
      </section>
      {session && (
        <section className="panel panel-altar">
          <div className="section-heading">
            <h2>导入结果</h2>
            {slot && (
              <button className="primary" onClick={onInventory}>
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
              <dd>{slot?.relics.filter((item) => item.kind === 'normal').length ?? 0}</dd>
            </div>
            <div data-metric="deep">
              <dt>深夜遗物</dt>
              <dd>{slot?.relics.filter((item) => item.kind === 'deep').length ?? 0}</dd>
            </div>
            <div>
              <dt>待识别遗物</dt>
              <dd>{slot?.relics.filter((item) => item.kind === 'unknown').length ?? 0}</dd>
            </div>
            <div>
              <dt>原生预设</dt>
              <dd className={slot?.presets ? undefined : 'small-stat'}>
                {slot?.presets?.length ?? '未识别'}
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
          {session.document.parseDiagnostics.map((item, index) => (
            <p key={index} className="muted">
              {item}
            </p>
          ))}
        </section>
      )}
      {session && slot && access && onSelectHero && (
        <section className="panel workbench-roster" aria-label="渡夜者名册">
          <div className="section-heading">
            <h2>渡夜者名册</h2>
            <span>点击角色进入手动配装</span>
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
    </>
  )
}
