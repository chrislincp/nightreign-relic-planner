import { afterEach, expect, it, vi } from 'vitest'
import { importSave } from './import-save'

const abortRead = vi.fn()
class SlowReader {
  static readonly LOADING = 1
  readyState = 1
  readAsArrayBuffer() {}
  abort = abortRead
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  abortRead.mockClear()
})
it.each(['cancel', 'timeout'])('interrupts a pending file read on %s', async (cause) => {
  vi.useFakeTimers()
  vi.stubGlobal('FileReader', SlowReader)
  const controller = new AbortController()
  const result = importSave(new File(['synthetic'], 'fixture'), {
    signal: controller.signal,
    timeoutMs: 500,
  })
  const rejection = expect(result).rejects.toThrow(cause === 'cancel' ? '取消' : '超时')
  if (cause === 'cancel') controller.abort()
  else await vi.advanceTimersByTimeAsync(500)
  await rejection
  expect(abortRead).toHaveBeenCalledOnce()
})
