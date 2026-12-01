import type { PresetPatch } from '../../../build/types'
import type { NativePreset, ParsedRelic, SaveDocument } from '../..'
import { readInventory } from '../../inventory'
import { readLoadouts } from '../../loadouts'
import { presetNameError } from '../../preset-limits'
import type { FieldRange } from '../audit'
import { check, planPatches, samePreset } from '../plan'
import { inspectAddLayout } from './add-layout'
import { encodeName, recordBytes } from './record-layout'

type Delete = Extract<PresetPatch, { action: 'delete' }>
const emptyRow = new Uint8Array(recordBytes)
emptyRow.fill(0xff, 44, 48)

// Reconstruct all 80 bytes from the known empty template and the fields an
// append can introduce. In particular, never take padding from the input as
// evidence that it may be erased.
function appendedRow(row: NativePreset, owned: ReadonlyMap<string, ParsedRelic>, time: bigint) {
  check(presetNameError(row.name) === null, 'profile', '目标名称超出已验证的新增名称范围。')
  const bytes = emptyRow.slice()
  const view = new DataView(bytes.buffer)
  bytes[0] = 1
  bytes[1] = row.heroId
  bytes.set(encodeName(row.name), 4)
  view.setUint32(44, row.vesselId, true)
  for (const [i, id] of row.orderedSlotAssignments.entries()) {
    if (id === null) continue
    const relic = owned.get(id)
    check(
      relic && relic.kind === (i < 3 ? 'normal' : 'deep'),
      'reference',
      '目标行实例与槽位类型不符。',
    )
    view.setUint32(48 + 4 * i, relic.rawReference.handle, true)
  }
  view.setBigUint64(72, time, true)
  return bytes
}

/** Invert one append in normalized plaintext. The caller binds the entry to the source container. */
export function planRemoveFields(content: Uint8Array, document: SaveDocument, patch: Delete) {
  check(patch?.action === 'delete', 'request', '此候选只支持删除单条预设。')
  planPatches(document, { sourceHash: document.sourceHash, patches: [patch] })
  const slot = document.slots.find((s) => s.slotId === patch.slotId)!
  const copy = new Uint8Array(content)
  const view = new DataView(copy.buffer)
  const { tableEnd, name, relics, ownedVesselIds } = readInventory(copy, slot.slotId)
  const { heroStart, base } = inspectAddLayout(copy, tableEnd, slot.presets!.length)
  const owned = new Map(relics.map((r) => [r.stableInstanceId, r]))
  const { presets, activeLoadouts } = readLoadouts(
    copy,
    slot.slotId,
    tableEnd,
    new Set(owned.keys()),
  )
  check(
    name === slot.name &&
      JSON.stringify(relics) === JSON.stringify(slot.relics) &&
      (!slot.ownedVesselIds ||
        JSON.stringify(ownedVesselIds) === JSON.stringify(slot.ownedVesselIds)) &&
      JSON.stringify(activeLoadouts) === JSON.stringify(slot.activeLoadouts) &&
      presets.length === slot.presets!.length &&
      presets.every(
        (row, i) =>
          row.recordIndex === slot.presets![i].recordIndex && samePreset(row, slot.presets![i]),
      ),
    'stale',
    '目标明文与导入时的角色槽、持有物品或配装不符。',
  )
  for (let i = 0; i < 10; i++) {
    const hero = heroStart + 120 * i
    check(view.getUint16(hero + 2, true) === 0, 'profile', '角色选择器的保留字节未知。')
    const selected = copy[hero + 1]
    check(
      selected !== patch.recordIndex,
      'request',
      '该预设正被角色选中，删除后的选择器行为尚未核实。',
    )
  }
  const target = presets.at(-1)
  check(
    target && target.recordIndex === patch.recordIndex,
    'request',
    '只能删除物理最后一条预设，中间行的移动规则尚未核实。',
  )
  const p = base + recordBytes * target.recordIndex
  check(copy[p + 3] === 0, 'request', '末行的 rank 必须为 0 才能反推新增前的顺序。')
  const survivors = presets.slice(0, -1)
  for (const row of survivors) {
    const start = base + recordBytes * row.recordIndex
    check(
      view.getUint32(start + 40, true) === 0 &&
        encodeName(row.name).every((b, i) => copy[start + 4 + i] === b),
      'profile',
      '旧预设行含未知的保留字节或名称尾部，无法核实其布局。',
    )
  }
  // The forward candidate requires evidence for this hero/vessel pair in the
  // preceding snapshot. The row being removed cannot supply its own evidence.
  check(
    [...activeLoadouts, ...survivors].some(
      (row) => row.heroId === target.heroId && row.vesselId === target.vesselId,
    ),
    'reference',
    '目标行以外缺少该角色与容器组合的新增依据。',
  )
  const expected = appendedRow(target, owned, view.getBigUint64(p + 72, true))
  check(
    expected.every((b, i) => copy[p + i] === b),
    'profile',
    '目标行含无法恢复的名称尾部、保留字节或其他未知字段。',
  )

  const fields: FieldRange[] = []
  for (let i = 0; i < target.recordIndex; i++) {
    const rank = base + recordBytes * i + 3
    copy[rank]--
    fields.push({ start: rank, end: rank + 1 })
  }
  // Report only changed bytes. Even within the target, equal bytes and opaque
  // regions receive no write authorization.
  for (let i = 0; i < recordBytes; i++) {
    if (expected[i] === emptyRow[i]) continue
    const at = p + i
    copy[at] = emptyRow[i]
    const previous = fields.at(-1)
    if (previous?.end === at) previous.end++
    else fields.push({ start: at, end: at + 1 })
  }
  return { content: copy, fields }
}
