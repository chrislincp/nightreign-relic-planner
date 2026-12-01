import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readLocalFile } from '../../../services/file-operation'
import { loadComparatorModule } from '../../integrity/first-difference'
import { exportVerifiedTransaction } from './download'
import type { TransactionPatch, TransactionRequest } from './plan'

interface Receipt {
  type: 'export-unchanged' | 'export-modified'
  sourceHash: string
  verifiedHash: string
  changes: number
  bytes: ArrayBuffer
}

const workerStarted = vi.fn()
const workerTerminated = vi.fn()
const workerReply = vi.fn<() => Receipt>()

vi.mock('../../../workers/save.worker?worker&inline', () => ({
  default: class {
    onmessage?: (event: { data: Receipt & { requestId: string } }) => void
    terminate = workerTerminated

    constructor() {
      workerStarted()
    }

    postMessage({ requestId }: { requestId: string }) {
      const data = { ...workerReply(), requestId }
      queueMicrotask(() => this.onmessage?.({ data }))
    }
  },
}))

vi.mock('../../../services/file-operation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/file-operation')>()),
  readLocalFile: vi.fn((file: File) => file.arrayBuffer()),
}))

vi.mock('../../integrity/first-difference', () => ({ loadComparatorModule: vi.fn() }))

const comparator = new WebAssembly.Module(readFileSync('src/domain/integrity/compare.wasm'))
const source = Uint8Array.of(1, 2, 3, 4)
const modified = Uint8Array.of(1, 2, 8, 4)
const corrupted = Uint8Array.of(1, 2, 9, 4)
const file = new File([source], 'synthetic.sl2')
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const sourceHash = sha256(source)
const patch: TransactionPatch = {
  action: 'rename',
  slotId: 'USERDATA_00',
  recordIndex: 0,
  sourceSaveFingerprint: sourceHash,
  expected: {
    name: 'Synthetic original',
    heroId: 1,
    vesselId: 1000,
    orderedSlotAssignments: [null, null, null, null, null, null],
  },
  name: 'Synthetic rename',
}
const cases = [
  { type: 'export-unchanged', patches: [], reread: source },
  { type: 'export-modified', patches: [patch], reread: modified },
] as const satisfies readonly {
  type: Receipt['type']
  patches: TransactionRequest['patches']
  reread: Uint8Array<ArrayBuffer>
}[]

function receiptFor({ type, patches, reread }: (typeof cases)[number]): Receipt {
  return {
    type,
    sourceHash,
    verifiedHash: sha256(reread),
    changes: patches.length,
    bytes: reread.slice().buffer,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  workerReply.mockReset()
  vi.mocked(loadComparatorModule).mockResolvedValue(comparator)
})

afterEach(() => vi.restoreAllMocks())

it.each(cases)('accepts $type bytes matching the independently reread hash', async (scenario) => {
  workerReply.mockReturnValueOnce(receiptFor(scenario))

  const download = await exportVerifiedTransaction(file, { sourceHash, patches: scenario.patches })

  expect(new Uint8Array(await download.arrayBuffer())).toEqual(scenario.reread)
  expect(workerTerminated).toHaveBeenCalledOnce()
})

it.each(cases)('rejects same-length $type bytes that differ from the reread', async (scenario) => {
  // Only the transferred bytes change. The verified hash still comes from the reread.
  workerReply.mockReturnValueOnce({ ...receiptFor(scenario), bytes: corrupted.slice().buffer })

  await expect(
    exportVerifiedTransaction(file, { sourceHash, patches: scenario.patches }),
  ).rejects.toThrow('下载数据与独立重读后的指纹不一致')
  expect(workerTerminated).toHaveBeenCalledOnce()
})

it.each(cases)(
  'rejects $type with a hash inconsistent with the requested mode',
  async (scenario) => {
    const otherBytes = scenario.type === 'export-unchanged' ? modified : source
    workerReply.mockReturnValueOnce({
      ...receiptFor(scenario),
      verifiedHash: sha256(otherBytes),
      bytes: otherBytes.slice().buffer,
    })

    await expect(
      exportVerifiedTransaction(file, { sourceHash, patches: scenario.patches }),
    ).rejects.toThrow('下载数据与独立重读后的指纹不一致')
    expect(workerTerminated).toHaveBeenCalledOnce()
  },
)

it.each<{ field: string; invalid: Partial<Receipt> }>([
  { field: 'kind', invalid: { type: 'export-unchanged' } },
  { field: 'source hash', invalid: { sourceHash: sha256(modified) } },
  { field: 'change count', invalid: { changes: 2 } },
])('rejects a modified receipt with an incorrect $field', async ({ invalid }) => {
  const scenario = cases[1]
  workerReply.mockReturnValueOnce({ ...receiptFor(scenario), ...invalid })

  await expect(
    exportVerifiedTransaction(file, { sourceHash, patches: scenario.patches }),
  ).rejects.toThrow('导出结果与请求的变更不一致')
  expect(workerTerminated).toHaveBeenCalledOnce()
})

it('rejects 4097 patches before cloning the request or starting download work', async () => {
  const clone = vi.spyOn(globalThis, 'structuredClone')
  const patches = Array.from({ length: 4097 }, () => patch)

  await expect(exportVerifiedTransaction(file, { sourceHash, patches })).rejects.toThrow(
    '预设变更列表无效或超过处理预算',
  )
  expect(clone).not.toHaveBeenCalled()
  expect(loadComparatorModule).not.toHaveBeenCalled()
  expect(readLocalFile).not.toHaveBeenCalled()
  expect(workerStarted).not.toHaveBeenCalled()
})
