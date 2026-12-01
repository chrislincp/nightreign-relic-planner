import { firstDifference } from '../../integrity/first-difference'
import { MAX_SAVE_BYTES, parseSave, type SaveDocument } from '..'
import { auditBytes, auditReread, type FieldRange } from './audit'
import { check, planPatches, type SlotPlan, type TransactionRequest } from './plan'
import { validateNativeRules, type NativeRules } from './profile-rules'

export { TransactionError } from './plan'
export type { TransactionRequest, TransactionPatch } from './plan'

interface VerifiedProfile {
  supportedVersion: string
  matches: (file: Uint8Array, doc: SaveDocument) => boolean
  rules: NativeRules
  allowedRanges: (
    file: Uint8Array,
    request: TransactionRequest,
  ) => Promise<ReadonlyMap<number, readonly FieldRange[]>>
  encode: (
    copy: Uint8Array<ArrayBuffer>,
    request: TransactionRequest,
  ) => Promise<Uint8Array<ArrayBuffer>>
  // Separate record reader, not the production parser or encoder.
  verifyNativeRecords: (
    original: Uint8Array,
    candidate: Uint8Array,
    plan: ReadonlyMap<string, SlotPlan>,
  ) => Promise<void>
}

// Adding a profile is a reviewed code change tied to offline game evidence.
// No runtime, user, fixture or localStorage registration mechanism exists.
const verifiedProfiles: readonly VerifiedProfile[] = []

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
  const plan = planPatches(before, request)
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
  const profiles = verifiedProfiles.filter(
    (p) => p.supportedVersion === before.supportedVersion && p.matches(raw, before),
  )
  check(profiles.length === 1, 'profile', '此存档尚无经过离线实机验证的原生预设写入规则。')
  const profile = profiles[0]
  validateNativeRules(before, plan, profile.rules)
  const allowed = await profile.allowedRanges(raw, request)
  const targets = new Set(
    [...plan.keys()].map((slotId) => Number(slotId.replace(/^USERDATA_/, ''))),
  )
  check(
    allowed.size === targets.size && [...allowed.keys()].every((index) => targets.has(index)),
    'verification',
    '写入区间与目标存档槽不符。',
  )
  const candidate = await profile.encode(raw.slice(), request)
  await auditBytes(raw, candidate, allowed)
  const after = await parseSave(candidate)
  auditReread(before, after, plan)
  await profile.verifyNativeRecords(raw, candidate, plan)
  check((await firstDifference(raw, input)) === -1, 'stale', '原始存档在校验期间改变。')
  const changed = before.sourceHash !== after.sourceHash
  return {
    kind: changed ? 'modified' : 'unchanged',
    sourceHash: before.sourceHash,
    verifiedHash: after.sourceHash,
    changes: changed ? request.patches.length : 0,
    bytes: candidate,
  }
}
