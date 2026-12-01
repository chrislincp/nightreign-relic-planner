import { firstDifference } from '../../integrity/first-difference'
import { openContainer } from '../container'
import type { SaveDocument } from '..'
import { check, samePreset, type SlotPlan } from './plan'

/** Ranges in the normalized plaintext of a single target character entry.
 * A version profile derives these from the original records, before encoding.
 * No range is accepted from Worker messages or UI state. */
export interface FieldRange {
  start: number
  end: number
}

export async function auditBytes(
  original: Uint8Array<ArrayBuffer>,
  candidate: Uint8Array<ArrayBuffer>,
  allowed: ReadonlyMap<number, readonly FieldRange[]>,
) {
  check(original.length === candidate.length, 'verification', '导出容器长度发生变化。')
  const before = await openContainer(original)
  const after = await openContainer(candidate)
  const view = new DataView(original.buffer, original.byteOffset, original.byteLength)
  for (const index of allowed.keys())
    check(
      Number.isInteger(index) && index >= 0 && index < 10,
      'verification',
      '变更范围不属于角色槽。',
    )
  const encrypted = []
  // All directory bytes, intervening padding and non-target ciphertext must
  // remain identical. Only the preapproved entries may have fresh IVs/digests.
  for (const index of allowed.keys()) {
    const entry = 64 + index * 32
    const start = view.getUint32(entry + 16, true)
    encrypted.push({ start, end: start + view.getUint32(entry + 8, true) })
  }
  encrypted.sort((a, b) => a.start - b.start)
  let end = 0
  for (const span of [...encrypted, { start: original.length, end: original.length }]) {
    check(
      (await firstDifference(
        original.subarray(end, span.start),
        candidate.subarray(end, span.start),
      )) === -1,
      'verification',
      '检测到非目标密文或容器元数据变化。',
    )
    end = span.end
  }
  for (const [index, fields] of allowed) {
    const a = await before(index)
    const b = await after(index)
    check(a.length === b.length, 'verification', '规范化数据长度发生变化。')
    let cursor = 0
    for (const { start, end: fieldEnd } of fields) {
      check(
        Number.isInteger(start) &&
          Number.isInteger(fieldEnd) &&
          start >= 4 &&
          start >= cursor &&
          start < fieldEnd &&
          fieldEnd <= a.length,
        'verification',
        '允许区间重叠或越界。',
      )
      check(
        (await firstDifference(a.subarray(cursor, start), b.subarray(cursor, start))) === -1,
        'verification',
        '目标预设以外的数据已改变。',
      )
      cursor = fieldEnd
    }
    check(
      (await firstDifference(a.subarray(cursor), b.subarray(cursor))) === -1,
      'verification',
      '目标预设以外的数据已改变。',
    )
  }
}

export function auditReread(
  before: SaveDocument,
  after: SaveDocument,
  plan: ReadonlyMap<string, SlotPlan>,
) {
  check(
    before.format === after.format &&
      before.supportedVersion === after.supportedVersion &&
      before.slots.length === after.slots.length &&
      before.writeCapability === after.writeCapability,
    'verification',
    '导出文件重读后的格式或角色槽发生变化。',
  )
  for (const slot of before.slots) {
    const other = after.slots.find((s) => s.slotId === slot.slotId)
    check(other, 'verification', '导出文件缺少原存档槽。')
    // Confirm all known domain fields other than presets. Unknown fields are
    // protected by auditBytes; structured equality alone cannot protect them.
    const target = plan.get(slot.slotId)
    const { presets, nativePresetLayout: layout, ...context } = slot
    const { presets: received, nativePresetLayout: rereadLayout, ...reloaded } = other
    const expectedLayout =
      layout && target?.nativeRows ? { ...layout, rows: target.nativeRows } : layout
    check(
      JSON.stringify(context) === JSON.stringify(reloaded) &&
        JSON.stringify(expectedLayout) === JSON.stringify(rereadLayout),
      'verification',
      '遗物、解锁状态或当前装备发生变化。',
    )
    if (!target) {
      check(
        JSON.stringify(presets) === JSON.stringify(received),
        'verification',
        '非目标槽的预设发生变化。',
      )
      continue
    }
    check(
      received && received.length === target.existing.size + target.additions.length,
      'verification',
      '导出预设总数不符。',
    )
    const additions = [...target.additions]
    const selected = new Set(presets?.filter((p) => p.selected).map((p) => p.recordIndex))
    const ids = new Set<number>()
    for (const preset of received) {
      check(!ids.has(preset.recordIndex), 'verification', '预设物理记录重复。')
      ids.add(preset.recordIndex)
      const expected = target.existing.get(preset.recordIndex)
      check(
        Boolean(preset.selected) === (expected !== undefined && selected.has(preset.recordIndex)),
        'verification',
        '导出后的角色预设选择发生变化。',
      )
      if (expected)
        check(samePreset(preset, expected), 'verification', '原生预设重读内容与变更清单不符。')
      else {
        const pos = additions.findIndex((row) => samePreset(row, preset))
        check(pos >= 0, 'verification', '检测到额外的预设。')
        additions.splice(pos, 1)
      }
    }
    check(
      !additions.length && [...target.existing.keys()].every((id) => ids.has(id)),
      'verification',
      '导出文件缺少目标预设。',
    )
  }
}
