import type { UnlockState } from '../vessel/types'
import { ENTRY_COUNT, MAX_SAVE_BYTES, openContainer } from './container'
import { locate, requireSave, SaveError } from './errors'
import { readInventory, type ParsedRelic } from './inventory'
import { readLoadouts, type ActiveLoadout, type NativePreset } from './loadouts'

export { MAX_SAVE_BYTES, SaveError }
export type { NativePreset, ActiveLoadout, ParsedRelic }

export interface SaveSlot {
  slotId: string
  name: string
  relics: ParsedRelic[]
  unlockedHeroes: number[] | null
  unlockedVessels: number[] | null
  /** Positive goods evidence from this slot; older snapshots may omit this field. */
  ownedVesselIds?: number[]
  deepUnlockState: UnlockState
  presets: NativePreset[] | null
  activeLoadouts: ActiveLoadout[] | null
}
export interface SaveDocument {
  format: 'pc-steam-bnd4'
  supportedVersion: null
  sourceHash: string
  slots: SaveSlot[]
  parseDiagnostics: string[]
  writeCapability: 'read-only'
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
  const parseDiagnostics = [
    '已核对 BND4 条目校验和。游戏版本和解锁状态仍待离线备份比对，原生预设仅供读取。',
  ]
  let completed = 1
  onProgress?.(completed, ENTRY_COUNT)
  for (let i = 0; i < ENTRY_COUNT; i++) {
    if (i === 10) continue
    const bytes = await decrypt(i)
    if (i < 10 && flags[i] === 1) {
      const slotId = 'USERDATA_' + String(i).padStart(2, '0')
      const { name, relics, tableEnd, ownedVesselIds } = readInventory(bytes, slotId)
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
      slots.push({
        slotId,
        name,
        relics,
        unlockedHeroes: null,
        unlockedVessels: null,
        ownedVesselIds,
        deepUnlockState: 'unknown',
        presets: layouts?.presets ?? null,
        activeLoadouts: layouts?.activeLoadouts ?? null,
      })
    }
    onProgress?.(++completed, ENTRY_COUNT)
  }
  return {
    format: 'pc-steam-bnd4',
    supportedVersion: null,
    sourceHash,
    slots,
    parseDiagnostics,
    writeCapability: 'read-only',
  }
}
