import { firstDifference } from '../../integrity/first-difference'
import { MAX_SAVE_BYTES, parseSave, type SaveDocument } from '..'
import { encodeContainerEntry, openContainer } from '../container'
import { requirePresetExport } from './add-eligibility'
import { auditNativeEdit } from './audit-edit'
import { auditBytes, auditReread } from './audit'
import { check, checkNativeBatch, type TransactionPatch, type TransactionRequest } from './plan'
import { planAddFields } from './profile/add'
import { planRenameFields } from './profile/rename'
import { planRemoveFields } from './profile/remove'

export { presetAddError, presetExportError } from './add-eligibility'
export { MAX_NATIVE_EDITS, TransactionError } from './plan'
export type { TransactionRequest, TransactionPatch } from './plan'

export interface TransactionOutput {
  kind: 'unchanged' | 'modified'
  sourceHash: string
  verifiedHash: string
  changes: number
  bytes: Uint8Array<ArrayBuffer>
}

async function applyEdit(
  raw: Uint8Array<ArrayBuffer>,
  before: SaveDocument,
  requested: TransactionPatch,
) {
  // The full request has already been checked against the original fingerprint.
  // Bind this internal operation to the immediately preceding verified snapshot.
  const fingerprint = before.sourceHash
  const patch =
    requested.action === 'add'
      ? {
          ...requested,
          sourceSaveFingerprint: fingerprint,
          build: { ...requested.build, sourceSaveFingerprint: fingerprint },
        }
      : { ...requested, sourceSaveFingerprint: fingerprint }
  const plan = requirePresetExport(before, { sourceHash: fingerprint, patches: [patch] })
  const slot = before.slots.find((s) => plan.has(s.slotId))!
  const index = Number(slot.slotId.slice('USERDATA_'.length))
  check(Number.isInteger(index) && index >= 0 && index < 10, 'verification', '目标槽编号无效。')
  const content = await (await openContainer(raw))(index)
  const filetime = (BigInt(Date.now()) + 11_644_473_600_000n) * 10_000n
  let edit
  switch (patch.action) {
    case 'add':
      edit = planAddFields(content, before, patch, filetime)
      break
    case 'rename':
      edit = planRenameFields(content, slot, [patch])
      break
    case 'delete':
      edit = planRemoveFields(content, before, patch)
      break
    default:
      check(false, 'profile', '未支持的原生预设操作。')
  }
  const encoded = await encodeContainerEntry(edit.content)
  const header = 64 + 32 * index
  const directory = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const offset = directory.getUint32(header + 16, true)
  check(
    encoded.length === directory.getUint32(header + 8, true),
    'verification',
    '编码后的条目长度不符。',
  )
  const candidate = raw.slice()
  candidate.set(encoded, offset)
  await auditBytes(raw, candidate, new Map([[index, edit.fields]]))
  await auditNativeEdit(raw, candidate, index, slot, patch, filetime)
  const document = await parseSave(candidate)
  auditReread(before, document, plan)
  check(document.sourceHash !== fingerprint, 'verification', '编辑预设后文件指纹未变化。')
  return { raw: candidate, document }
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
  checkNativeBatch(changeRequest?.patches)
  check(typeof changeRequest.sourceHash === 'string', 'request', '导出请求缺少存档指纹。')
  const raw = new Uint8Array(input)
  const request: TransactionRequest = structuredClone(changeRequest)
  const before = await parseSave(raw)
  const plan = requirePresetExport(before, request)
  let current = { raw, document: before }
  for (const patch of request.patches)
    current = await applyEdit(current.raw, current.document, patch)
  if (request.patches.length) auditReread(before, current.document, plan)
  check((await firstDifference(raw, input)) === -1, 'stale', '原始存档在校验期间改变。')
  return {
    kind: request.patches.length ? 'modified' : 'unchanged',
    sourceHash: before.sourceHash,
    verifiedHash: current.document.sourceHash,
    changes: request.patches.length,
    bytes: current.raw,
  }
}
