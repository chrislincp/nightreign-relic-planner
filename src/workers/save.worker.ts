import { MAX_SAVE_BYTES, parseSave, SaveError } from '../domain/save'

interface SaveRequest {
  type: 'parse'
  requestId: string
  bytes: ArrayBuffer
}

let busy = false
self.onmessage = async ({ data }: MessageEvent<SaveRequest>) => {
  if (data?.type !== 'parse' || typeof data.requestId !== 'string') return
  const { requestId, bytes } = data
  if (busy) {
    self.postMessage({ type: 'error', requestId, code: 'busy', message: '已有存档正在解析。' })
    return
  }
  busy = true
  try {
    if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > MAX_SAVE_BYTES)
      throw new SaveError('size', '文件类型或大小无效。')
    const document = await parseSave(new Uint8Array(bytes), (completed, total) => {
      self.postMessage({ type: 'progress', requestId, completed, total })
    })
    self.postMessage({ type: 'complete', requestId, document })
  } catch (error) {
    self.postMessage({
      type: 'error',
      requestId,
      code: error instanceof SaveError ? error.code : 'unsupported',
      message: error instanceof SaveError ? error.message : '存档结构或字符编码不受支持。',
    })
  } finally {
    busy = false
  }
}
