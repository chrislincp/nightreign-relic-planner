import { withFileDeadline, readLocalFile } from '../../../services/file-operation'
import SaveWorker from '../../../workers/save.worker?worker&inline'
import { loadComparatorModule } from '../../integrity/first-difference'
import { MAX_SAVE_BYTES } from '../container'

/** Re-read an immutable File and compare its content with the imported session.
 * The caller owns the download gesture and may cancel on navigation/reimport. */
export async function exportVerifiedCopy(
  file: File,
  sourceHash: string,
  signal?: AbortSignal,
): Promise<Blob> {
  if (file.size <= 0 || file.size > MAX_SAVE_BYTES) throw new Error('存档副本大小无效。')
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
      worker.onmessage = ({ data }) => {
        if (data?.requestId !== requestId) return
        if (data.type === 'error') return fail(new Error(data.message))
        if (
          data.type !== 'export-unchanged' ||
          data.sourceHash !== sourceHash ||
          data.changes !== 0 ||
          !(data.bytes instanceof ArrayBuffer) ||
          data.bytes.byteLength !== file.size
        )
          return fail(new Error('原样导出校验失败。'))
        finish()
        resolve(new Blob([data.bytes], { type: 'application/octet-stream' }))
      }
      try {
        worker.postMessage(
          {
            type: 'export',
            requestId,
            bytes,
            comparatorModule,
            transaction: { sourceHash, patches: [] },
          },
          [bytes],
        )
      } catch {
        fail(new Error('无法启动本地导出校验。'))
      }
    })
  })
}
