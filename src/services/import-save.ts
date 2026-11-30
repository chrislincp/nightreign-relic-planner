import type { SaveDocument } from '../domain/save'

export interface ImportOptions {
  signal: AbortSignal
  onProgress?: (completed: number, total: number) => void
  timeoutMs?: number
}

export async function importSave(
  file: File,
  { signal, onProgress, timeoutMs = 30_000 }: ImportOptions,
): Promise<SaveDocument> {
  if (file.size === 0 || file.size > 64 * 1024 * 1024)
    throw new Error('请选择 64 MiB 以内的非空存档副本。')
  signal.throwIfAborted()
  const bytes = await file.arrayBuffer()
  signal.throwIfAborted()
  const requestId = crypto.randomUUID()
  const worker = new Worker(new URL('../workers/save.worker.ts', import.meta.url), {
    type: 'module',
  })
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    const fail = (error: Error) => {
      finish()
      reject(error)
    }
    const abort = () => fail(new DOMException('已取消导入。', 'AbortError'))
    const timer = setTimeout(() => fail(new Error('解析超时，当前存档仍保留。')), timeoutMs)
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = () => fail(new Error('解析线程启动或运行失败。'))
    worker.onmessageerror = () => fail(new Error('解析线程返回了无效消息。'))
    worker.onmessage = ({ data }) => {
      if (data.requestId !== requestId) return
      if (data.type === 'progress') return onProgress?.(data.completed, data.total)
      if (data.type === 'complete') {
        finish()
        resolve(data.document)
      } else fail(new Error(data.message ?? '解析失败。'))
    }
    try {
      worker.postMessage({ type: 'parse', requestId, bytes }, [bytes])
    } catch {
      fail(new Error('无法读取存档副本。'))
    }
  })
}
