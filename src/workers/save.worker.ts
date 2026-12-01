import { useComparatorModule } from '../domain/integrity/first-difference'
import { MAX_SAVE_BYTES, parseSave, SaveError } from '../domain/save'
import {
  exportPresetTransaction,
  TransactionError,
  type TransactionRequest,
} from '../domain/save/transaction'

type SaveRequest = { requestId: string; bytes: ArrayBuffer } & (
  | { type: 'parse' }
  | { type: 'export'; comparatorModule: WebAssembly.Module; transaction: TransactionRequest }
)

let busy = false
self.onmessage = async ({ data }: MessageEvent<SaveRequest>) => {
  if ((data?.type !== 'parse' && data?.type !== 'export') || typeof data.requestId !== 'string')
    return
  const { requestId, bytes } = data
  if (busy) {
    self.postMessage({ type: 'error', requestId, code: 'busy', message: '已有存档操作正在进行。' })
    return
  }
  busy = true
  try {
    if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > MAX_SAVE_BYTES)
      throw new SaveError('size', '文件类型或大小无效。')
    if (data.type === 'export') {
      useComparatorModule(data.comparatorModule)
      const output = await exportPresetTransaction(new Uint8Array(bytes), data.transaction)
      const buffer = output.bytes.buffer
      self.postMessage(
        {
          type: output.kind === 'unchanged' ? 'export-unchanged' : 'export-modified',
          requestId,
          changes: output.changes,
          sourceHash: output.sourceHash,
          verifiedHash: output.verifiedHash,
          bytes: buffer,
        },
        { transfer: [buffer] },
      )
      return
    }
    const document = await parseSave(new Uint8Array(bytes), (completed, total) => {
      self.postMessage({ type: 'progress', requestId, completed, total })
    })
    self.postMessage({ type: 'complete', requestId, document })
  } catch (error) {
    const known = error instanceof SaveError || error instanceof TransactionError
    self.postMessage({
      type: 'error',
      requestId,
      code: known ? error.code : 'unsupported',
      message: known ? error.message : '存档结构或字符编码不受支持。',
    })
  } finally {
    busy = false
  }
}
