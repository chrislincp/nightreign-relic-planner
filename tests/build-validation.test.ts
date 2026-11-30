import { describe, expect, it } from 'vitest'
import type { Build } from '../src/domain/build/types'
import { validateBuild } from '../src/domain/build/validate'
import { parseSave } from '../src/domain/save'
import type { VesselSlot } from '../src/domain/vessel/types'
import { plannerSave } from './fixtures/planner-save'

describe('manual build validation', async () => {
  const {
    sourceHash,
    slots: [slot],
  } = await parseSave(plannerSave())
  const { vesselId, heroId, orderedSlotAssignments } = slot.presets![0]
  const normal = {
    sourceSaveFingerprint: sourceHash,
    slotId: slot.slotId,
    heroId,
    vesselId,
    mode: 'normal',
    orderedSlotAssignments,
  } satisfies Build
  const slotsFor = (kind: VesselSlot['kind']): VesselSlot[] =>
    (['red', 'red', 'blue'] as const).map((color, index) => ({
      id: kind + index,
      kind,
      colors: [color],
      unlockState: 'unlocked',
    }))
  const context = {
    sourceSaveFingerprint: sourceHash,
    slotId: slot.slotId,
    heroUnlockState: 'unlocked' as const,
    relics: slot.relics,
    vessel: {
      vesselId,
      heroEligibility: [heroId],
      unlockState: 'unlocked' as const,
      normalSlots: slotsFor('normal'),
      deepSlots: slotsFor('deep'),
    },
  }

  it('admits matching distinct instances in order and preserves deep references in a normal build', () => {
    expect(validateBuild(normal, context)).toEqual([])
    expect(validateBuild({ ...normal, mode: 'deep' }, context)).toEqual([])
    expect(normal.orderedSlotAssignments).toEqual(
      slot.relics.map(({ stableInstanceId }) => stableInstanceId),
    )
  })

  it('rejects stale saves, cross-slot references, repeated handles and deep instance in normal slot', () => {
    const [first, , third, fourth] = orderedSlotAssignments
    expect(validateBuild({ ...normal, sourceSaveFingerprint: 'stale' }, context)).toHaveLength(1)
    expect(validateBuild({ ...normal, slotId: 'USERDATA_00' }, context)).toHaveLength(1)
    expect(
      validateBuild({ ...normal, orderedSlotAssignments: [first, first, third] }, context),
    ).toHaveLength(1)
    expect(
      validateBuild({ ...normal, orderedSlotAssignments: [fourth, first, third] }, context),
    ).toHaveLength(1)
  })

  it('withholds an otherwise complete build when active deep slots have unknown access', () => {
    expect(
      validateBuild(
        { ...normal, mode: 'deep' },
        {
          ...context,
          vessel: {
            ...context.vessel,
            deepSlots: context.vessel.deepSlots.map((entry) => ({
              ...entry,
              unlockState: 'unknown',
            })),
          },
        },
      ),
    ).toHaveLength(3)
  })
})
