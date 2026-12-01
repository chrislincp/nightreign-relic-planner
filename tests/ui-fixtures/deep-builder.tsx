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
const relics: ParsedRelic[] = items.map(({ itemId, effects }, index) => ({
  stableInstanceId: `${slotId}/test-${index + 1}`,
  itemId,
  kind: index < 3 ? 'normal' : 'deep',
  color: index === 2 || index >= 5 ? 'blue' : 'red',
  quality: 'delicate',
  favorite: false,
  acquisitionId: index + 1,
  rawReference: { slotId, handle: index + 1, stateIndex: index, entryIndex: index },
  positiveEffects: effects,
  negativeEffects: [],
  effectSlots: effects.map((positive) => ({ positive, negative: null })),
  unclassifiedWords: [],
}))

const slot: SaveSlot = {
  slotId,
  name: '合成深夜存档槽',
  relics,
  unlockedHeroes: [1],
  unlockedVessels: [1000],
  deepUnlockState: 'unlocked',
  presets: [],
  activeLoadouts: [],
}

function DeepBuilderFixture() {
  const [planner, setPlanner] = useState(() => initialPlanner(slot, fingerprint))
  const [solve, setSolve] = useState(false)
  const [conditions, setConditions] = useState<Record<string, boolean>>({})
  return (
    <main>
      {solve ? (
        <AutoBuilder
          slot={slot}
          planner={planner}
          conditions={conditions}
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
          conditions={conditions}
          onConditions={setConditions}
          onPlanner={setPlanner}
          onSaveDraft={() => false}
          onSolve={() => setSolve(true)}
        />
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<DeepBuilderFixture />)
