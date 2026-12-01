import type { SaveSlot } from '../..'
import type { PresetPatch } from '../../../build/types'
import { recordArea, encodeName, nameBytes, recordBytes, recordCount } from './record-layout'
import { instanceKey } from '../../inventory'
import { presetNameError } from '../../preset-limits'
import { check, samePreset, TransactionError } from '../plan'
import type { FieldRange } from '../audit'

type Rename = Extract<PresetPatch, { action: 'rename' }>

/** Plaintext candidate only. The transaction profile must authenticate the version
 * and source before allowing an encrypted export. No offsets come from the caller. */
export function planRenameFields(content: Uint8Array, slot: SaveSlot, patches: readonly Rename[]) {
  check(slot.presets && slot.activeLoadouts, 'profile', '目标存档槽的原生配装不可读。')
  const projected = new Map(slot.presets.map((row) => [row.recordIndex, row]))
  const copy = new Uint8Array(content)
  const view = new DataView(copy.buffer)
  const { base } = recordArea(copy, view)
  const names = new Set<number>()
  for (const patch of patches) {
    check(
      patch.action === 'rename' &&
        patch.slotId === slot.slotId &&
        Number.isInteger(patch.recordIndex) &&
        patch.recordIndex >= 0 &&
        patch.recordIndex < recordCount,
      'request',
      '改名须指向本槽内的有效物理记录。',
    )
    const row = projected.get(patch.recordIndex)
    check(
      row &&
        patch.expected &&
        Array.isArray(patch.expected.orderedSlotAssignments) &&
        samePreset(row, patch.expected),
      'stale',
      '改名目标与当前记录不符。',
    )
    const error = presetNameError(patch.name)
    if (error !== null) throw new TransactionError('request', error)
    const p = base + recordBytes * patch.recordIndex
    const start = p + 4
    check(
      copy[p] === 1 &&
        copy[p + 1] === row.heroId &&
        view.getUint32(p + 44, true) === row.vesselId &&
        row.orderedSlotAssignments.length === 6 &&
        row.orderedSlotAssignments.every((id, i) => {
          const handle = view.getUint32(p + 48 + 4 * i, true)
          return id === (handle === 0 ? null : instanceKey(slot.slotId, handle))
        }),
      'verification',
      '独立读取的目标行与角色、容器或实例引用不符。',
    )
    check(
      row.name.length <= nameBytes / 2 &&
        encodeName(row.name).every((byte, i) => copy[start + i] === byte),
      'verification',
      '原名称字节或尾部填充未能确认。',
    )
    copy.set(encodeName(patch.name), start)
    names.add(start)
    projected.set(row.recordIndex, { ...row, name: patch.name })
  }
  const fields: FieldRange[] = [...names]
    .sort((a, b) => a - b)
    .filter((start) =>
      content.subarray(start, start + nameBytes).some((v, i) => v !== copy[start + i]),
    )
    .map((start) => ({ start, end: start + nameBytes }))
  return { content: copy, fields }
}
