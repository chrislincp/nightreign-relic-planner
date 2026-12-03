import { useLayoutEffect, useRef, useState } from 'react'
import type { SaveSession } from '@/app/types'
import type { EditorPatch } from '@/features/presets/session-edits'
import { exportVerifiedTransaction } from '@/domain/save/transaction/download'
import { presetExportError } from '@/domain/save/transaction'
import { downloadFile } from '@/features/presets/download-file'

export function ExportSave({
  session,
  active,
  patches,
  onUndoPatch,
  onClearPatches,
  onPresets,
}: {
  session: SaveSession
  active: boolean
  patches: EditorPatch[]
  onUndoPatch?: (index: number) => void
  onClearPatches?: () => void
  onPresets?: () => void
}) {
  const task = useRef<AbortController | undefined>(undefined)
  const [validating, setValidating] = useState(false)
  const [message, setMessage] = useState<{ text: string; status?: 'success' | 'error' }>()
  const exportIssue = patches.length
    ? presetExportError(session.document, { sourceHash: session.document.sourceHash, patches })
    : session.document.writeCapability !== 'preset-edit'
      ? '此存档仅支持原样导出。可使用「校验并下载未修改存档」。'
      : '没有待导出的游戏预设变更。可在「预设管理」将本地预设加入游戏预设，或新增、改名、删除游戏预设。'

  useLayoutEffect(() => () => task.current?.abort(), [active, session, patches])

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
      <div className="export-steps" aria-hidden="true">
        <div className="export-step" data-state="ready">
          <span className="export-step-num">1</span>
          <div>
            <strong>留存原始备份</strong>
            <span>原始字节零改动</span>
          </div>
        </div>
        <div className="export-step" data-state={patches.length > 0 ? 'active' : 'idle'}>
          <span className="export-step-num">2</span>
          <div>
            <strong>核对预设变更（{patches.length} 项）</strong>
            <span>仅写入预设允许区间</span>
          </div>
        </div>
        <div
          className="export-step"
          data-state={patches.length > 0 && exportIssue === null ? 'active' : 'idle'}
        >
          <span className="export-step-num">3</span>
          <div>
            <strong>独立重读并导出</strong>
            <span>不变量失败立即拦截</span>
          </div>
        </div>
      </div>
      <div className="export-grid">
        <section className="panel panel-altar">
          <div className="section-heading">
            <h2>待导出的变更</h2>
            <div className="actions" style={{ marginTop: 0 }}>
              {patches.length > 1 && onClearPatches && (
                <button
                  type="button"
                  className="danger"
                  disabled={validating}
                  onClick={onClearPatches}
                >
                  全部撤销
                </button>
              )}
              {onPresets && (
                <button type="button" className="quiet" onClick={onPresets}>
                  返回预设管理
                </button>
              )}
            </div>
          </div>
          {!!patches.length && (
            <ul className="patch-list">
              {patches.map((patch, index) => {
                const actionLabel =
                  patch.action === 'add'
                    ? '新增预设'
                    : patch.action === 'rename'
                      ? '重命名'
                      : '删除预设'
                const summary =
                  patch.action === 'add'
                    ? `${patch.build.slotId} · 新增 ${patch.name}`
                    : patch.action === 'rename'
                      ? `${patch.slotId} · 记录 #${patch.recordIndex} · ${patch.expected.name} → ${patch.name}`
                      : `${patch.slotId} · 记录 #${patch.recordIndex} · 删除 ${patch.expected.name}`
                return (
                  <li key={index} className="patch-item" data-action={patch.action}>
                    <div className="patch-item-body">
                      <span
                        className="patch-action-badge"
                        data-action={patch.action}
                        aria-hidden="true"
                      >
                        {actionLabel}
                      </span>
                      <span>{summary}</span>
                    </div>
                    {onUndoPatch && (
                      <button
                        type="button"
                        className="quiet"
                        aria-label={`撤销变更：${summary}`}
                        disabled={validating}
                        onClick={() => onUndoPatch(index)}
                      >
                        撤销
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <div className="safety-checklist" aria-hidden="true">
            <h3>导出前自动执行的安全不变量核验</h3>
            <ul>
              <li>✓ 仅修改目标存档槽预设允许区间</li>
              <li>✓ 非目标存档槽字节 100% 保持原样</li>
              <li>✓ 游戏当前装备与进度零改动</li>
              <li>✓ 独立参考解析器二次重读一致</li>
            </ul>
          </div>
          <p className="notice" id="export-eligibility">
            {exportIssue ?? '下载前会重新读取副本，逐项核对预设变更和当前装备。'}
          </p>
          <div className="actions">
            <button
              className={patches.length > 0 && exportIssue === null ? 'primary' : undefined}
              aria-describedby="export-eligibility"
              disabled={validating || exportIssue !== null}
              onClick={() => void validate(patches)}
            >
              导出游戏存档
            </button>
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
        </section>
        <div className="stack">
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
                  {session.document.writeCapability === 'preset-edit'
                    ? '已识别可修改预设的存档槽'
                    : '仅原样导出'}
                </dd>
              </div>
            </dl>
          </section>
          <section className="panel">
            <h2>恢复副本</h2>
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
      </div>
    </>
  )
}
