import { withFileDeadline, readLocalFile } from '../../../services/file-operation'
import SaveWorker from '../../../workers/save.worker?worker&inline'
import { loadComparatorModule } from '../../integrity/first-difference'
import { MAX_SAVE_BYTES } from '../container'
import type { TransactionRequest } from './plan'

/** Re-read an immutable File and compare its content with the imported session.
 * The caller owns the download gesture and may cancel on navigation/reimport. */
export async function exportVerifiedCopy(
  file: File,
  sourceHash: string,
  signal?: AbortSignal,
): Promise<Blob> {
  return exportVerifiedTransaction(file, { sourceHash, patches: [] }, signal)
}

export async function exportVerifiedTransaction(
  file: File,
  request: TransactionRequest,
  signal?: AbortSignal,
): Promise<Blob> {
  if (file.size <= 0 || file.size > MAX_SAVE_BYTES) throw new Error('存档副本大小无效。')
  if (!Array.isArray(request?.patches) || request.patches.length > 4096)
    throw new Error('预设变更列表无效或超过处理预算。')
  const transaction = structuredClone(request)
  return withFileDeadline(signal, 60_000, '导出校验超时。', async (activeSignal) => {
    const comparatorModule = await loadComparatorModule()
    activeSignal.throwIfAborted()
    const bytes = await readLocalFile(file, activeSignal)
    activeSignal.throwIfAborted()
    const requestId = crypto.randomUUID()
    const worker = new SaveWorker()
    return new Promise<Blob>((resolve, reject) => {
      const finish = () => {
        activeSignal.removeEventListener('abort', abort)
        worker.terminate()
      }
      function fail(error: Error) {
        finish()
        reject(error)
      }
      function abort() {
        fail(new DOMException('已取消导出。', 'AbortError'))
      }
      activeSignal.addEventListener('abort', abort, { once: true })
      worker.onerror = () => fail(new Error('导出校验线程运行失败。'))
      worker.onmessageerror = () => fail(new Error('无法读取导出校验结果。'))
      worker.onmessage = async ({ data }) => {
        if (data?.requestId !== requestId) return
        if (data.type === 'error') return fail(new Error(data.message))
        if (
          data.type !== (transaction.patches.length ? 'export-modified' : 'export-unchanged') ||
          data.sourceHash !== transaction.sourceHash ||
          data.changes !== transaction.patches.length ||
          !(data.bytes instanceof ArrayBuffer) ||
          data.bytes.byteLength !== file.size
        )
          return fail(new Error('导出结果与请求的变更不一致。'))
        try {
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data.bytes))
          const receivedHash = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
          if (
            receivedHash !== data.verifiedHash ||
            (receivedHash === transaction.sourceHash) !== (transaction.patches.length === 0)
          )
            throw new Error('下载数据与独立重读后的指纹不一致。')
          activeSignal.throwIfAborted()
          finish()
          resolve(new Blob([data.bytes], { type: 'application/octet-stream' }))
        } catch (error) {
          fail(error instanceof Error ? error : new Error('下载数据校验失败。'))
        }
      }
      try {
        worker.postMessage(
          {
            type: 'export',
            requestId,
            bytes,
            comparatorModule,
            transaction,
          },
          [bytes],
        )
      } catch {
        fail(new Error('无法启动本地导出校验。'))
      }
    })
  })
}
