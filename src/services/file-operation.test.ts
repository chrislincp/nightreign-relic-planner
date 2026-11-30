import { afterEach, expect, it, vi } from 'vitest'
import { readLocalFile, withFileDeadline } from './file-operation'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
it.each(['abort', 'timeout'])('releases the pending export read on %s', async (cause) => {
  const abort = vi.fn()
  vi.stubGlobal(
    'FileReader',
    class {
      static LOADING = 1
      readyState = 1
      readAsArrayBuffer() {}
      abort = abort
    },
  )
  vi.useFakeTimers()
  const controller = new AbortController()
  const result = withFileDeadline(controller.signal, 1000, '导出校验超时。', (signal) =>
    Promise.all([readLocalFile(new File(['x'], 'sample'), signal), new Promise(() => {})]),
  )
  const failed = expect(result).rejects.toThrow()
  if (cause === 'abort') controller.abort()
  else await vi.advanceTimersByTimeAsync(1000)
  await failed
  expect(abort).toHaveBeenCalledOnce()
})
