import { useEffect, useRef, useState } from 'react'
import type { SaveSession } from '@/app/types'
import type { EditorPatch } from '@/features/presets/session-edits'
import { exportVerifiedTransaction } from '@/domain/save/transaction/download'
import { presetAddError } from '@/domain/save/transaction/add-eligibility'
import { downloadFile } from '@/features/presets/download-file'

export function ExportSave({
  session,
  active,
  patches,
}: {
  session: SaveSession
  active: boolean
  patches: EditorPatch[]
}) {
  const task = useRef<AbortController | undefined>(undefined)
  const [validating, setValidating] = useState(false)
  const [message, setMessage] = useState<{ text: string; status?: 'success' | 'error' }>()
  const exportIssue = patches.length
    ? presetAddError(session.document, { sourceHash: session.document.sourceHash, patches })
    : '添加一条原生预设后，可在这里检查并导出。'

  useEffect(() => () => task.current?.abort(), [active, session])

  async function validate(changes: EditorPatch[]) {
    if (task.current) return
    const controller = new AbortController()
    task.current = controller
    setValidating(true)
    setMessage(undefined)
    try {
      const copy = await exportVerifiedTransaction(
        session.file,
        { sourceHash: session.document.sourceHash, patches: changes },
        controller.signal,
      )
      controller.signal.throwIfAborted()
      downloadFile(copy, changes.length ? 'NR0000-预设变更副本.sl2' : 'NR0000-已校验副本.sl2')
      setMessage({
        text: changes.length
          ? `已校验并导出 ${changes.length} 项预设变更。`
          : '校验通过 · 容器与来源 SHA-256 一致，变更 0 项。',
        status: 'success',
      })
    } catch (error) {
      setMessage(
        controller.signal.aborted
          ? { text: '已取消导出校验。' }
          : {
              text: error instanceof Error ? error.message : '存档导出校验失败。',
              status: 'error',
            },
      )
    } finally {
      task.current = undefined
      setValidating(false)
    }
  }

  return (
    <>
      <header className="page-header">
        <p className="eyebrow">存档管控</p>
        <h1>备份与导出</h1>
        <p>备份导入时的原始副本，并查看当前存档的写入能力。</p>
      </header>
      <div className="builder-grid">
        <section className="panel">
          <h2>原始备份</h2>
          <p>下载内容与选定文件的原始字节一致。</p>
          <button
            className="primary"
            onClick={() => downloadFile(session.file, 'NR0000-原始备份.sl2')}
          >
            下载原始备份
          </button>
          <dl className="metadata">
            <div>
              <dt>容器</dt>
              <dd>PC Steam BND4</dd>
            </div>
            <div>
              <dt>来源校验</dt>
              <dd>
                <code>{session.document.sourceHash}</code>
              </dd>
            </div>
            <div>
              <dt>预设导出能力</dt>
              <dd>
                {session.document.writeCapability === 'preset-add'
                  ? '已识别可新增预设的存档槽'
                  : '仅原样导出'}
              </dd>
            </div>
          </dl>
        </section>
        <section className="panel">
          <h2>待导出的变更</h2>
          {!!patches.length && (
            <ul>
              {patches.map((patch, index) => (
                <li key={index}>
                  {patch.action === 'add'
                    ? `${patch.build.slotId} · 新增 ${patch.name}`
                    : patch.action === 'rename'
                      ? `${patch.slotId} · 记录 #${patch.recordIndex} · ${patch.expected.name} → ${patch.name}`
                      : `${patch.slotId} · 记录 #${patch.recordIndex} · 删除 ${patch.expected.name}`}
                </li>
              ))}
            </ul>
          )}
          <p className="notice">
            {exportIssue ?? '本次新增符合导出条件。下载前会重新读取副本，核对新增记录和当前装备。'}
          </p>
          <button
            disabled={validating || exportIssue !== null}
            onClick={() => void validate(patches)}
          >
            导出游戏存档
          </button>
          <div className="actions">
            <button disabled={validating} onClick={() => void validate([])}>
              {validating ? '正在校验' : '校验并下载未修改存档'}
            </button>
            {validating && <button onClick={() => task.current?.abort()}>取消校验</button>}
          </div>
          {message && (
            <p role="status" data-status={message.status}>
              {message.text}
            </p>
          )}
          <h3>恢复副本</h3>
          <ol className="recovery-list">
            <li>先退出游戏，再在独立目录保留原始存档的备份。</li>
            <li>查看 Steam 云同步状态，避免较旧副本覆盖较新的游戏进度。</li>
            <li>在离线环境使用副本验证，遇到问题时退出游戏并恢复原始备份。</li>
          </ol>
          <p className="muted">
            浏览器无法检测游戏后来保存的进度。使用磁盘文件前，请重新导入最新备份并核对。
          </p>
        </section>
      </div>
    </>
  )
}
