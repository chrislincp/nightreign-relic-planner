import type { KnownRelicKind } from '../relic/types'

export interface Build {
  sourceSaveFingerprint: string
  slotId: string
  heroId: number
  vesselId: number
  mode: KnownRelicKind
  /** Preserve all six assignments, even when only the normal slots count toward the plan. */
  orderedSlotAssignments: readonly (string | null)[]
  name?: string
}

export type PresetPatch =
  | { action: 'add'; sourceSaveFingerprint: string; build: Build; name: string }
  | ({
      action: 'delete' | 'rename' | 'overwrite'
      sourceSaveFingerprint: string
      slotId: string
      recordIndex: number
      expected: {
        heroId: number
        vesselId: number
        name: string
        orderedSlotAssignments: readonly (string | null)[]
      }
    } & (
      | { action: 'delete'; confirmed: true }
      | { action: 'rename'; name: string }
      | { action: 'overwrite'; confirmed: true; build: Build }
    ))
