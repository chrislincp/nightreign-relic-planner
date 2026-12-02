import { useEffect, useRef, useState } from 'react'
import type { SaveSession } from '@/app/types'
import type { SaveSlot } from '@/domain/save'
import { importSave } from '@/services/import-save'

interface WorkbenchProps {
  session?: SaveSession
  slot?: SaveSlot
  onImport: (session: SaveSession) => boolean
  onInventory: () => void
}

export function Workbench({ session, slot, onImport, onInventory }: WorkbenchProps) {
  const request = useRef<AbortController | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ completed: number; total: number }>()
  const [message, setMessage] = useState<{ text: string; status?: 'success' | 'error' }>()
  const [dragging, setDragging] = useState(false)

  useEffect(() => () => request.current?.abort(), [])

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
        <h1>存档工作台</h1>
        <p>导入 PC Steam 存档副本，查看遗物、规划配装并保存本地预设。</p>
      </header>
      <section className="workbench-grid" aria-label="导入和隐私">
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
          <span className="drop-mark" aria-hidden="true">
            ◇
          </span>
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
        </aside>
      </section>
      {session && (
        <section className="panel">
          <div className="section-heading">
            <h2>导入结果</h2>
            {slot && <button onClick={onInventory}>查看遗物仓库</button>}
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
            <div>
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
    </>
  )
}
