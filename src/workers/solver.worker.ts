import { solve } from '../domain/solver'
import type { SolverRequest, SolverResponse } from '../domain/solver/types'

let running: { requestId: string; cancelled: boolean } | undefined

const reply = (response: SolverResponse) => self.postMessage(response)

self.onmessage = async ({ data }: MessageEvent<SolverRequest>) => {
  if (!data || typeof data.requestId !== 'string') return
  const { requestId } = data
  if (data.type === 'cancel') {
    if (running?.requestId === requestId) running.cancelled = true
    return
  }
  if (data.type !== 'solve') return

  if (running) running.cancelled = true
  const active = { requestId, cancelled: false }
  running = active

  const result = await solve(data.input, {
    isCancelled: () => active.cancelled,
    onProgress: (progress) => reply({ type: 'progress', requestId, progress }),
    yieldToMessages: () => new Promise((resolve) => setTimeout(resolve, 0)),
  })
  if (running === active) running = undefined
  reply({ type: 'complete', requestId, result })
}
