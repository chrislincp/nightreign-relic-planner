import { firstDifference } from '../../integrity/first-difference'
import { MAX_SAVE_BYTES, parseSave } from '..'
import { encodeContainerEntry, openContainer } from '../container'
import { requirePresetAdd } from './add-eligibility'
import { auditAddedRecord } from './audit-add'
import { auditBytes, auditReread } from './audit'
import { check, type TransactionRequest } from './plan'
import { planAddFields } from './profile/add'

export { presetAddError } from './add-eligibility'
export { TransactionError } from './plan'
export type { TransactionRequest, TransactionPatch } from './plan'

export interface TransactionOutput {
  kind: 'unchanged' | 'modified'
  sourceHash: string
  verifiedHash: string
  changes: number
  bytes: Uint8Array<ArrayBuffer>
}

export async function exportPresetTransaction(
  input: Uint8Array,
  changeRequest: TransactionRequest,
): Promise<TransactionOutput> {
  check(
    input instanceof Uint8Array && input.byteLength > 0 && input.byteLength <= MAX_SAVE_BYTES,
    'request',
    '存档副本大小无效。',
  )
  check(
    typeof changeRequest?.sourceHash === 'string' &&
      Array.isArray(changeRequest.patches) &&
      changeRequest.patches.length <= 4096,
    'request',
    '导出请求缺少存档指纹或变更列表。',
  )
  const raw = new Uint8Array(input)
  const request: TransactionRequest = structuredClone(changeRequest)
  const before = await parseSave(raw)
  check(request.sourceHash === before.sourceHash, 'stale', '存档指纹已变化，请重新导入。')
  if (request.patches.length === 0) {
    check((await firstDifference(raw, input)) === -1, 'stale', '原始存档在校验期间改变。')
    return {
      kind: 'unchanged',
      sourceHash: before.sourceHash,
      verifiedHash: before.sourceHash,
      changes: 0,
      bytes: raw,
    }
  }
  const { slot, patch, plan } = requirePresetAdd(before, request)
  const index = Number(slot.slotId.slice('USERDATA_'.length))
  check(Number.isInteger(index) && index >= 0 && index < 10, 'verification', '目标槽编号无效。')
  const content = await (await openContainer(raw))(index)
  // Windows FILETIME in UTC, at the observed millisecond resolution.
  const filetime = (BigInt(Date.now()) + 11_644_473_600_000n) * 10_000n
  const edit = planAddFields(content, before, patch, filetime)
  const encoded = await encodeContainerEntry(edit.content)
  const header = 64 + 32 * index
  const directory = new DataView(raw.buffer)
  const offset = directory.getUint32(header + 16, true)
  check(
    encoded.length === directory.getUint32(header + 8, true),
    'verification',
    '编码后的条目长度不符。',
  )
  const candidate = raw.slice()
  candidate.set(encoded, offset)
  await auditBytes(raw, candidate, new Map([[index, edit.fields]]))
  await auditAddedRecord(raw, candidate, index, slot, patch, filetime)
  const after = await parseSave(candidate)
  auditReread(before, after, plan)
  check(after.sourceHash !== before.sourceHash, 'verification', '新增预设后文件指纹未变化。')
  check((await firstDifference(raw, input)) === -1, 'stale', '原始存档在校验期间改变。')
  return {
    kind: 'modified',
    sourceHash: before.sourceHash,
    verifiedHash: after.sourceHash,
    changes: 1,
    bytes: candidate,
  }
}
