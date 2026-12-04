import { checkRelicLegality } from '../relic/legality'
import type { SaveDocument, SaveSlot } from './index'
import { ENTRY_COUNT } from './container'

export function summarizeSaveHealth(document: SaveDocument, slot: SaveSlot) {
  const issues: string[] = []
  const illegalCount = slot.relics.reduce(
    (count, relic) => count + Number(!checkRelicLegality(relic).legal),
    0,
  )
  if (document.verifiedContainerEntries !== ENTRY_COUNT) issues.push('容器完整性未确认。')
  if (slot.countMismatch) {
    const { header, scanned } = slot.countMismatch
    const delta = scanned - header
    issues.push(
      `持有物品表头记录 ${header} 件，扫描得到 ${scanned} 件（差值 ${delta > 0 ? '+' : ''}${delta}）。`,
    )
  } else if (slot.countMismatch === undefined) {
    issues.push('持有物品表头尚未核对。')
  }
  if (slot.presetLayoutIssue) issues.push(slot.presetLayoutIssue)
  if (illegalCount) issues.push(`${illegalCount} 件遗物未通过 1.03.5 合法性检查。`)
  if (!slot.presets || !slot.activeLoadouts) {
    issues.push('原生预设或当前装备引用未能确认。')
  } else {
    const owned = new Set(slot.relics.map((relic) => relic.stableInstanceId))
    const missingReference = [...slot.presets, ...slot.activeLoadouts].some((row) =>
      row.orderedSlotAssignments.some((id) => id !== null && !owned.has(id)),
    )
    if (missingReference) issues.push('有原生预设或当前装备引用了未持有的遗物。')
  }
  const writable = document.writeCapability === 'preset-edit' && slot.nativePresetExport === 'edit'
  return { issues, illegalCount, total: slot.relics.length, writable }
}
