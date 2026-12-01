import type { Build, PresetPatch } from '../../build/types'
import type { NativePreset, SaveDocument, SaveSlot } from '..'
import { PRESET_LIMIT, presetNameError } from '../preset-limits'
import type { PresetRowState } from './profile/add-layout'

type Rename = Extract<PresetPatch, { action: 'rename' }>
export type TransactionPatch = PresetPatch | (Omit<Rename, 'action'> & { action: 'duplicate' })
export interface TransactionRequest {
  sourceHash: string
  patches: readonly TransactionPatch[]
}
// Each native edit requires a complete container readback before the next edit.
export const MAX_NATIVE_EDITS = 32
type PresetValue = Rename['expected']
export interface SlotPlan {
  existing: Map<number, PresetValue>
  additions: PresetValue[]
  nativeRows?: PresetRowState[]
}

export type TransactionErrorCode =
  'stale' | 'reference' | 'confirmation' | 'request' | 'profile' | 'verification'
export class TransactionError extends Error {
  constructor(
    readonly code: TransactionErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'TransactionError'
  }
}
export function check(
  condition: unknown,
  code: TransactionErrorCode,
  message: string,
): asserts condition {
  if (!condition) throw new TransactionError(code, message)
}

export function checkNativeBatch(patches: unknown): asserts patches is readonly TransactionPatch[] {
  check(
    Array.isArray(patches) && patches.length <= MAX_NATIVE_EDITS,
    'request',
    `预设变更列表无效或超过处理预算，每批最多 ${MAX_NATIVE_EDITS} 项。`,
  )
}

export function samePreset(a: PresetValue, b: PresetValue): boolean {
  return (
    a.heroId === b.heroId &&
    a.vesselId === b.vesselId &&
    a.name === b.name &&
    a.orderedSlotAssignments.length === b.orderedSlotAssignments.length &&
    a.orderedSlotAssignments.every((id, i) => b.orderedSlotAssignments[i] === id)
  )
}

function checkName(name: string) {
  const error = presetNameError(name)
  if (error !== null) throw new TransactionError('request', error)
}

function appendPreset(target: SlotPlan, value: PresetValue) {
  checkName(value.name)
  check(
    target.existing.size + target.additions.length < PRESET_LIMIT,
    'request',
    `每个存档槽的预设容量为 ${PRESET_LIMIT} 条，所有角色共用。`,
  )
  target.additions.push(value)
}

function fromBuild(build: Build, name: string, slot: SaveSlot, hash: string): PresetValue {
  check(
    build?.sourceSaveFingerprint === hash && build.slotId === slot.slotId,
    'stale',
    '配装与当前导入的存档槽不匹配。',
  )
  check(
    (build.mode === 'normal' || build.mode === 'deep') &&
      Number.isSafeInteger(build.heroId) &&
      Number.isSafeInteger(build.vesselId),
    'request',
    '配装的模式、角色或容器编号无效。',
  )
  const assignments = build.orderedSlotAssignments
  check(
    Array.isArray(assignments) && assignments.length === 6,
    'reference',
    '原生配装必须保留六个有序槽位。',
  )
  const owned = new Map(slot.relics.map((r) => [r.stableInstanceId, r]))
  const used = new Set<string>()
  for (const [position, id] of assignments.entries()) {
    if (id === null) continue
    const relic = owned.get(id)
    check(
      relic && relic.rawReference.slotId === slot.slotId && !used.has(id),
      'reference',
      '遗物实例不在目标仓库中或已在本套配装使用。',
    )
    check(
      relic.kind === (position < 3 ? 'normal' : 'deep'),
      'reference',
      '遗物类型与普通或深夜槽位不符。',
    )
    used.add(id)
  }
  return {
    name,
    heroId: build.heroId,
    vesselId: build.vesselId,
    orderedSlotAssignments: [...assignments],
  }
}

function beginSlot(presets: NativePreset[]) {
  return {
    existing: new Map<number, PresetValue>(presets.map((p) => [p.recordIndex, p])),
    additions: [] as PresetValue[],
  }
}

// A logical preview that passes product limits still requires a verified native profile for export.
export function planPatches(document: SaveDocument, request: TransactionRequest) {
  check(
    request?.sourceHash === document.sourceHash,
    'stale',
    '存档指纹已变化，请重新导入并核对配装。',
  )
  check(
    Array.isArray(request.patches) && request.patches.length <= 4096,
    'request',
    '预设变更列表无效或超过处理预算。',
  )
  const plan = new Map<string, SlotPlan>()
  for (const patch of request.patches as readonly TransactionPatch[]) {
    check(patch?.sourceSaveFingerprint === document.sourceHash, 'stale', '变更来自其他版本的存档。')
    const slotId = patch.action === 'add' ? patch.build?.slotId : patch.slotId
    const slot = document.slots.find((s) => s.slotId === slotId)
    check(
      slot?.presets && slot.activeLoadouts,
      'reference',
      '目标存档槽或原生配装记录未能可靠识别。',
    )
    const target = plan.get(slotId) ?? beginSlot(slot.presets)
    plan.set(slotId, target)
    if (patch.action === 'add') {
      appendPreset(target, fromBuild(patch.build, patch.name, slot, document.sourceHash))
      continue
    }
    const before = target.existing.get(patch.recordIndex)
    check(
      before &&
        patch.expected &&
        Array.isArray(patch.expected.orderedSlotAssignments) &&
        samePreset(before, patch.expected),
      'stale',
      '预设已改变或被移除，请核对本次变更顺序。',
    )
    switch (patch.action) {
      case 'duplicate':
        appendPreset(target, { ...before, name: patch.name })
        break
      case 'rename':
        checkName(patch.name)
        target.existing.set(patch.recordIndex, { ...before, name: patch.name })
        break
      case 'delete':
        check(patch.confirmed === true, 'confirmation', '删除指定预设需要明确确认。')
        target.existing.delete(patch.recordIndex)
        break
      case 'overwrite': {
        check(patch.confirmed === true, 'confirmation', '覆盖指定预设需要明确确认。')
        const { name = before.name } = patch.build ?? {}
        if (name !== before.name) checkName(name)
        target.existing.set(
          patch.recordIndex,
          fromBuild(patch.build, name, slot, document.sourceHash),
        )
        break
      }
      default:
        throw new TransactionError('request', '未知预设变更类型。')
    }
  }
  return plan
}
