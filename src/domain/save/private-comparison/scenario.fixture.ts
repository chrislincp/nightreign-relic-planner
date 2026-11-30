import { makeSyntheticContainer, makeSyntheticSlot, PRESET } from '../format.fixture'

export function makeObservedScenario() {
  const rows = (presets: number) => [{ slot: 3, normal: 2, deep: 1, unknown: 0, presets }]
  const manifest = {
    version: 1,
    appVersion: 'synthetic-app',
    regulationVersion: 'synthetic-regulation',
    targetSlot: 3,
    addedName: 'Observation B',
    renamedName: 'Observation C',
    samples: { A: rows(1), B: rows(2), C: rows(2) },
    build: {
      heroId: 1,
      vesselId: 11,
      assignments: [
        {
          kind: 'normal',
          color: 'red',
          quality: 'delicate',
          favorite: true,
          positiveEffects: [90123],
          negativeEffects: [90124],
        },
        null,
        null,
        { kind: 'deep', color: 'red', favorite: false },
        null,
        null,
      ],
    },
  }
  const a = makeSyntheticContainer()
  const slot = makeSyntheticSlot()
  slot.copy(slot, PRESET + 80, PRESET, PRESET + 80)
  slot.fill(0, PRESET + 84, PRESET + 120)
  slot.write(manifest.addedName, PRESET + 84, 'utf16le')
  const b = makeSyntheticContainer(slot)
  slot.fill(0, PRESET + 84, PRESET + 120)
  slot.write(manifest.renamedName, PRESET + 84, 'utf16le')
  const c = makeSyntheticContainer(slot)
  return { manifest, a, b, c }
}
