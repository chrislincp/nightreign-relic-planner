/** One deadline covers FileReader, module readiness and worker replies. */
export async function withFileDeadline<T>(
  signal: AbortSignal | undefined,
  timeoutMs: number,
  timeoutMessage: string,
  operation: (signal: AbortSignal) => Promise<T>,
) {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort(signal?.reason)
  const timeout = setTimeout(() => controller.abort(new Error(timeoutMessage)), timeoutMs)
  signal?.addEventListener('abort', cancel, { once: true })
  let rejectOnAbort: () => void = () => {}
  const interrupted = new Promise<never>((_, reject) => {
    rejectOnAbort = () => reject(controller.signal.reason)
    controller.signal.addEventListener('abort', rejectOnAbort, { once: true })
  })
  try {
    return await Promise.race([interrupted, operation(controller.signal)])
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', cancel)
    controller.signal.removeEventListener('abort', rejectOnAbort)
    controller.abort()
  }
}

export function readLocalFile(file: File, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    const finish = () => {
      signal.removeEventListener('abort', abort)
      reader.onload = null
      reader.onerror = null
    }
    const abort = () => {
      finish()
      if (reader.readyState === FileReader.LOADING) reader.abort()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    reader.onload = () => {
      const bytes = reader.result
      finish()
      if (bytes instanceof ArrayBuffer) resolve(bytes)
      else reject(new Error('文件读取结果无效。'))
    }
    reader.onerror = () => {
      finish()
      reject(new Error('无法读取存档副本。'))
    }
    try {
      reader.readAsArrayBuffer(file)
    } catch (error) {
      finish()
      reject(error)
    }
  })
}
