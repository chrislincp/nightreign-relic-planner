import type { UnlockState } from '../vessel/types'
import { ENTRY_COUNT, MAX_SAVE_BYTES, openContainer } from './container'
import { locate, requireSave, SaveError } from './errors'
import { readInventory, type ParsedRelic } from './inventory'
import { readLoadouts, type ActiveLoadout, type NativePreset } from './loadouts'
import {
  inspectAddLayout,
  PRESET_ADD_LAYOUT_ID,
  type PresetRowState,
} from './transaction/profile/add-layout'
import { TransactionError } from './transaction/plan'
import { encodeName, recordBytes } from './transaction/profile/record-layout'

export { MAX_SAVE_BYTES, SaveError }
export type { NativePreset, ActiveLoadout, ParsedRelic }

export interface SaveSlot {
  slotId: string
  name: string
  /** Null when the scanned inventory count equals the header, absent on old snapshots. */
  countMismatch?: { scanned: number; header: number } | null
  presetLayoutIssue?: string
  relics: ParsedRelic[]
  unlockedHeroes: number[] | null
  unlockedVessels: number[] | null
  /** Positive goods evidence from this slot; older snapshots may omit this field. */
  ownedVesselIds?: number[]
  deepUnlockState: UnlockState
  presets: NativePreset[] | null
  activeLoadouts: ActiveLoadout[] | null
  /** Nonempty, attributable vessel rows. These may be inactive and are for planning only. */
  planningLoadouts?: ActiveLoadout[]
  nativePresetExport?: 'edit'
  nativePresetLayout?: {
    id: typeof PRESET_ADD_LAYOUT_ID
    vessels: ReturnType<typeof readLoadouts>['vesselTable']
    rows: PresetRowState[]
  }
}
export interface SaveDocument {
  format: 'pc-steam-bnd4'
  supportedVersion: null
  verifiedContainerEntries?: number
  sourceHash: string
  slots: SaveSlot[]
  parseDiagnostics: string[]
  writeCapability: 'read-only' | 'preset-edit'
}

function activeSlots(profile: Uint8Array) {
  const marker = [39, 0, 0, 70, 65, 67, 69]
  // The occupancy vector precedes the first profile card. Subsequent FACE
  // markers belong to other cards, whose preceding bytes are not this field.
  const p = locate(profile, marker)
  requireSave(p >= 65, 'unsupported', '个人资料中缺少可识别的存档槽目录。')
  const flags = profile.subarray(p - 61, p - 51)
  requireSave(
    flags.every((b) => b <= 1),
    'unsupported',
    '存档槽占用标志未识别。',
  )
  return flags
}

export async function parseSave(
  input: Uint8Array,
  onProgress?: (completed: number, total: number) => void,
): Promise<SaveDocument> {
  requireSave(
    input instanceof Uint8Array && input.byteLength > 0 && input.byteLength <= MAX_SAVE_BYTES,
    'size',
    '请选择 64 MiB 以内的非空存档副本。',
  )
  // Own this snapshot across async boundaries, even if the caller changes its view.
  const raw = new Uint8Array(input)
  const decrypt = await openContainer(raw)
  const fingerprint = new Uint8Array(await crypto.subtle.digest('SHA-256', raw))
  const sourceHash = Array.from(fingerprint, (b) => b.toString(16).padStart(2, '0')).join('')
  const flags = activeSlots(await decrypt(10))
  const slots: SaveSlot[] = []
  const parseDiagnostics = ['已核对 BND4 条目校验和。原生预设编辑能力按存档槽布局和操作判断。']
  let completed = 1
  onProgress?.(completed, ENTRY_COUNT)
  for (let i = 0; i < ENTRY_COUNT; i++) {
    if (i === 10) continue
    const bytes = await decrypt(i)
    if (i < 10 && flags[i] === 1) {
      const slotId = 'USERDATA_' + String(i).padStart(2, '0')
      const { name, relics, tableEnd, ownedVesselIds, countMismatch } = readInventory(bytes, slotId)
      if (countMismatch) {
        const delta = countMismatch.scanned - countMismatch.header
        const deltaText = delta > 0 ? `多出 ${delta} 条` : `少了 ${-delta} 条`
        parseDiagnostics.push(
          `存档槽 ${i + 1}：持有物品数与表头不一致（实际扫描 ${countMismatch.scanned} 条，表头记录 ${countMismatch.header} 条，实际比表头${deltaText}），已自动降级为只读模式（可正常浏览与配装，不可导出原生预设）。`,
        )
      }
      let layouts = null
      try {
        layouts = readLoadouts(
          bytes,
          slotId,
          tableEnd,
          new Set(relics.map((r) => r.stableInstanceId)),
        )
      } catch (error) {
        if (!(error instanceof SaveError) || error.code !== 'presets') throw error
        parseDiagnostics.push('存档槽 ' + (i + 1) + '：' + error.message)
      }
      let presetLayoutIssue: string | undefined
      let nativePresetLayout: SaveSlot['nativePresetLayout']
      if (layouts && !layouts.activeLoadouts) {
        parseDiagnostics.push('存档槽 ' + (i + 1) + '：当前装备的容器同时出现在角色表与附加表。')
      } else if (layouts && !countMismatch) {
        try {
          const { base, selectedRows, rows } = inspectAddLayout(
            bytes,
            tableEnd,
            layouts.presets.length,
          )
          for (const row of layouts.presets) {
            const p = base + row.recordIndex * recordBytes
            if (selectedRows.has(row.recordIndex)) row.selected = true
            if (!encodeName(row.name).every((b, i) => b === bytes[p + 4 + i]))
              row.opaqueNameTail = true
            if (bytes.subarray(p + 40, p + 44).some((b) => b !== 0)) row.opaqueDeletePadding = true
          }
          nativePresetLayout = { id: PRESET_ADD_LAYOUT_ID, vessels: layouts.vesselTable, rows }
        } catch (error) {
          if (!(error instanceof TransactionError)) throw error
          presetLayoutIssue = error.message
          parseDiagnostics.push('存档槽 ' + (i + 1) + '：' + error.message)
        }
      }
      slots.push({
        slotId,
        name,
        countMismatch: countMismatch ?? null,
        ...(presetLayoutIssue && { presetLayoutIssue }),
        relics,
        unlockedHeroes: null,
        unlockedVessels: null,
        ownedVesselIds,
        deepUnlockState: 'unknown',
        presets: layouts?.presets ?? null,
        activeLoadouts: layouts?.activeLoadouts ?? null,
        ...(layouts && { planningLoadouts: layouts.planningLoadouts }),
        ...(nativePresetLayout && { nativePresetLayout, nativePresetExport: 'edit' as const }),
      })
    }
    completed++
    onProgress?.(completed, ENTRY_COUNT)
  }
  return {
    format: 'pc-steam-bnd4',
    supportedVersion: null,
    verifiedContainerEntries: completed,
    sourceHash,
    slots,
    parseDiagnostics,
    writeCapability: slots.some((slot) => slot.nativePresetExport === 'edit')
      ? 'preset-edit'
      : 'read-only',
  }
}
