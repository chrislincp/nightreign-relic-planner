import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { ParsedRelic, SaveSlot } from '@/domain/save'
import { initialPlanner } from '@/features/manual-builder/planner'
import { AutoBuilder } from '@/pages/auto-builder'
import { ManualBuilder } from '@/pages/manual-builder'
import '@/app/styles.css'

// This component is only a test entry point. The product loads unlock status from its parser.
const slotId = 'USERDATA_00'
const fingerprint = 'a'.repeat(64)
const items = [
  { itemId: 2071, effects: [11000] },
  { itemId: 101, effects: [] },
  { itemId: 109, effects: [] },
  { itemId: 30000, effects: [7033200] },
  { itemId: 30001, effects: [] },
  { itemId: 30009, effects: [6001400] },
  { itemId: 30010, effects: [6001401, 7001000] },
]
const coverageItems = [
  { itemId: 2071, effects: [11000] },
  { itemId: 101, effects: [] },
  { itemId: 109, effects: [] },
  { itemId: 30000, effects: [7060200] },
  { itemId: 30001, effects: [7060200, 7090000] },
  { itemId: 30002, effects: [6610400] },
  { itemId: 30009, effects: [6090000, 6001401, 6610400], curses: [6850500] },
  { itemId: 30010, effects: [6001400, 6610400] },
  { itemId: 30011, effects: [7060200, 6001400, 6610400] },
]
const strategyItems = [
  { itemId: 2071, effects: [] },
  { itemId: 101, effects: [] },
  { itemId: 109, effects: [] },
  { itemId: 30000, effects: [6090000, 6001400, 6610400] },
  { itemId: 30001, effects: [6090000, 6001400] },
  { itemId: 30009, effects: [6090000, 6001400, 7001000] },
  { itemId: 30010, effects: [7001000, 7060200] },
]
const scenario = new URLSearchParams(window.location.search).get('scenario')
const fixtures: Record<string, { itemId: number; effects: number[]; curses?: number[] }[]> = {
  coverage: coverageItems,
  strategy: strategyItems,
}
const fixture = fixtures[scenario ?? ''] ?? items
const relics: ParsedRelic[] = fixture.map(({ itemId, effects, curses = [] }, index) => ({
  stableInstanceId: `${slotId}/test-${index + 1}`,
  itemId,
  kind: index < 3 ? 'normal' : 'deep',
  color: itemId === 109 || itemId >= 30009 ? 'blue' : 'red',
  quality: 'delicate',
  favorite: false,
  acquisitionId: index + 1,
  rawReference: { slotId, handle: index + 1, stateIndex: index, entryIndex: index },
  positiveEffects: effects,
  negativeEffects: curses,
  effectSlots: effects.map((positive, offset) => ({ positive, negative: curses[offset] ?? null })),
  unclassifiedWords: [],
}))

const slot: SaveSlot = {
  slotId,
  name: '合成深夜存档槽',
  relics,
  unlockedHeroes: [1],
  unlockedVessels: [1000],
  deepUnlockState: scenario === 'locked-depth' ? 'locked' : 'unlocked',
  presets: [],
  activeLoadouts: [],
}

function DeepBuilderFixture() {
  const [planner, setPlanner] = useState(() => initialPlanner(slot, fingerprint))
  const [solve, setSolve] = useState(false)
  return (
    <main>
      {solve ? (
        <AutoBuilder
          slot={slot}
          planner={planner}
          conditions={{}}
          onManual={() => setSolve(false)}
          onApply={(build) => {
            setPlanner({ ...planner, build })
            setSolve(false)
          }}
        />
      ) : (
        <ManualBuilder
          slot={slot}
          planner={planner}
          onPlanner={setPlanner}
          onSaveDraft={() => false}
          onPresets={() => {}}
          onSolve={() => setSolve(true)}
        />
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<DeepBuilderFixture />)
