import { describe, expect, it } from 'vitest'
import type { Relic } from '../relic/types'
import { checkSlotEligibility, resolveVessel, vesselSlots } from './eligibility'
import type { VesselDefinition } from './types'

const vessel: VesselDefinition = {
  vesselId: 42,
  heroEligibility: [4],
  normalSlots: [{ id: 'slot-1', kind: 'normal', colors: 'any' }],
  deepSlots: [{ id: 'slot-2', kind: 'deep', colors: ['blue'] }],
}

const playerRelic: Relic = {
  itemId: 100,
  stableInstanceId: 'save-1/0000007b',
  kind: 'normal',
  color: 'red',
  quality: 'delicate',
  positiveEffects: [12],
  negativeEffects: [],
  rawReference: { slotId: 'save-1', handle: 123, entryIndex: 1, stateIndex: 2 },
}

describe('vessel eligibility', () => {
  it('derives per-slot access from hero, vessel and deep mode', () => {
    const resolved = resolveVessel(vessel, {
      heroId: 4,
      vesselUnlockState: 'unlocked',
      deepUnlockState: 'unknown',
    })
    expect(vesselSlots(resolved, 'normal').map((slot) => slot.unlockState)).toEqual(['unlocked'])
    expect(vesselSlots(resolved, 'deep').map((slot) => slot.unlockState)).toEqual([
      'unlocked',
      'unknown',
    ])
    expect(
      resolveVessel(vessel, {
        heroId: 5,
        vesselUnlockState: 'unlocked',
        deepUnlockState: 'unlocked',
      }).deepSlots[0]?.unlockState,
    ).toBe('locked')
  })

  it('checks color, kind, instance and parent save slot with a wildcard slot', () => {
    const resolved = resolveVessel(vessel, {
      heroId: 4,
      vesselUnlockState: 'unlocked',
      deepUnlockState: 'unlocked',
    })
    const normal = resolved.normalSlots[0]!
    const deep = resolved.deepSlots[0]!
    const used = new Set<string>()
    expect(checkSlotEligibility(playerRelic, normal, 'save-1', used)).toBe('eligible')
    expect(checkSlotEligibility(playerRelic, normal, 'save-2', used)).toBe('different-save-slot')
    expect(
      checkSlotEligibility(playerRelic, normal, 'save-1', new Set([playerRelic.stableInstanceId])),
    ).toBe('duplicate-instance')
    expect(
      checkSlotEligibility(
        { ...playerRelic, stableInstanceId: 'copy-2' },
        normal,
        'save-1',
        new Set([playerRelic.stableInstanceId]),
      ),
    ).toBe('eligible')
    expect(checkSlotEligibility({ ...playerRelic, kind: 'unknown' }, normal, 'save-1', used)).toBe(
      'kind-unknown',
    )
    expect(checkSlotEligibility(playerRelic, deep, 'save-1', used)).toBe('different-kind')
    expect(checkSlotEligibility({ ...playerRelic, kind: 'deep' }, deep, 'save-1', used)).toBe(
      'different-color',
    )
    expect(checkSlotEligibility({ ...playerRelic, color: 'unknown' }, normal, 'save-1', used)).toBe(
      'color-unknown',
    )
  })
})
