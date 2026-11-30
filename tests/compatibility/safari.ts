import { loadComparatorModule } from '../../src/domain/integrity/first-difference'
import { emptyFilter, filterInventory } from '../../src/domain/inventory/filter'
import { exportVerifiedCopy } from '../../src/domain/save/transaction/download'
import type { SolverResponse } from '../../src/domain/solver'
import type { SolveInput } from '../../src/domain/solver/types'
import type { Vessel, VesselSlot } from '../../src/domain/vessel/types'
import { importSave } from '../../src/services/import-save'
import SolverWorker from '../../src/workers/solver.worker?worker&inline'

const status = document.querySelector<HTMLParagraphElement>('#status')!
const checks: string[] = []

function verify(ok: boolean, label: string) {
  if (!ok) throw new Error(label)
  checks.push(label)
}

function solveFromWorker(input: SolveInput): Promise<SolverResponse> {
  return new Promise((resolve, reject) => {
    const worker = new SolverWorker()
    const requestId = crypto.randomUUID()
    const finish = () => {
      worker.terminate()
      clearTimeout(timer)
    }
    const fail = () => {
      finish()
      reject(new Error('Dedicated solver Worker failed'))
    }
    const timer = setTimeout(fail, 10_000)
    worker.onerror = fail
    worker.onmessage = ({ data }: MessageEvent<SolverResponse>) => {
      if (data.requestId !== requestId || data.type !== 'complete') return
      finish()
      resolve(data)
    }
    worker.postMessage({ type: 'solve', requestId, input })
  })
}

async function checkWithoutNetwork() {
  verify(isSecureContext && Boolean(crypto.subtle), 'loopback Web Crypto')
  const response = await fetch('/synthetic.sl2')
  if (!response.ok) throw new Error('Synthetic fixture unavailable')
  const raw = new Uint8Array(await response.arrayBuffer())
  await loadComparatorModule()
  verify((await fetch('/ready')).ok, 'all assets received before network restriction')

  // Narrow the test document policy after loading static assets. This does
  // not alter device connectivity, browser configuration, or another tab.
  const restrictivePolicy = document.createElement('meta')
  restrictivePolicy.httpEquiv = 'Content-Security-Policy'
  restrictivePolicy.content = "connect-src 'none'"
  document.head.append(restrictivePolicy)
  let blocked = false
  try {
    await fetch('/probe')
  } catch {
    blocked = true
  }
  verify(blocked, 'document network access blocked after preload')

  const file = new File([raw], 'synthetic.sl2')
  const signal = new AbortController().signal
  const parsed = await importSave(file, { signal })
  const slot = parsed.slots[0]
  verify(
    parsed.slots.length === 1 && slot.relics.length === 6,
    'save import via FileReader and Worker',
  )
  verify(
    slot.relics.filter((relic) => relic.kind === 'deep').length === 2,
    'normal and deep relics',
  )
  verify(slot.presets?.length === 1, 'native preset read')
  const matched = filterInventory(
    slot.relics,
    { ...emptyFilter(), query: '90100' },
    {
      definitions: new Map(),
      referenced: new Set(),
    },
  )
  verify(matched.length === 1, 'effect identifier filtering')

  const normalSlots: VesselSlot[] = [0, 1, 2].map((index) => ({
    id: String(index),
    kind: 'normal',
    colors: 'any',
    unlockState: 'unlocked',
  }))
  const vessel: Vessel = {
    vesselId: 1,
    heroEligibility: [1],
    unlockState: 'unlocked',
    normalSlots,
    deepSlots: [],
  }
  const solved = await solveFromWorker({
    sourceSaveFingerprint: parsed.sourceHash,
    slotId: slot.slotId,
    heroId: 1,
    heroUnlockState: 'unlocked',
    mode: 'normal',
    relics: slot.relics,
    vessels: [vessel],
    definitions: [],
    dataVersion: 'synthetic',
    locks: [],
    requiredInstanceIds: [],
    targets: [],
    banCurses: false,
    curseWeight: 0,
    wasteWeight: 0,
    k: 10,
    budgetMs: 3000,
  })
  verify(
    solved.type === 'complete' &&
      solved.result.status === 'exact' &&
      solved.result.results.length === 10 &&
      new Set(solved.result.results[0].build.orderedSlotAssignments).size === 3,
    'exact solve via inline Worker',
  )

  const downloaded = await exportVerifiedCopy(file, parsed.sourceHash, signal)
  const copy = new Uint8Array(await downloaded.arrayBuffer())
  verify(
    copy.length === raw.length && copy.every((byte, index) => byte === raw[index]),
    'WASM verified copy',
  )
  const reimported = await importSave(new File([copy], 'copy.sl2'), { signal })
  verify(reimported.sourceHash === parsed.sourceHash, 'verified copy reimport')
}

function report(outcome: 'pass' | 'fail', message = '') {
  status.textContent = outcome === 'pass' ? '合成测试通过。' : '合成测试失败。'
  const parameters = new URLSearchParams({
    result: outcome,
    count: String(checks.length),
    message,
  })
  // Reports only test status and a fixed step label to the loopback harness.
  const beacon = document.createElement('img')
  beacon.hidden = true
  beacon.alt = ''
  beacon.src = '/report?' + parameters.toString()
  document.body.append(beacon)
}

void checkWithoutNetwork().then(
  () => report('pass'),
  (error: unknown) =>
    report('fail', error instanceof Error ? error.message : 'Unknown harness failure'),
)
