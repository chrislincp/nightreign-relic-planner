import { createServer } from 'vite'
import { expect, it } from 'vitest'
import type * as Catalog from '../src/domain/effect/catalog'
import type * as Inventory from '../src/domain/inventory/filter'
import type { Relic } from '../src/domain/relic/types'

it('uses local Chinese text for rule and display-only IDs, including searches across a line break', async () => {
  const labels = { 7000000: '规则\n测试', 7001000: '显示\n测试' }
  const server = await createServer({
    mode: 'test',
    define: { __LOCAL_EFFECT_LABELS__: JSON.stringify(labels) },
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const { gameRules, getEffectLabel, getEffectSearchTerms } = (await server.ssrLoadModule(
      '/src/domain/effect/catalog.ts',
    )) as typeof Catalog
    const { filterInventory, emptyFilter } = (await server.ssrLoadModule(
      '/src/domain/inventory/filter.ts',
    )) as typeof Inventory
    expect(getEffectLabel(7000000)).toBe(labels[7000000])
    expect(getEffectLabel(7001000)).toBe(labels[7001000])
    expect(getEffectSearchTerms(7001000)).toContain('Poise +1')
    expect(gameRules.effects.has(7001000)).toBe(false)
    expect(getEffectLabel(12345)).toBe('#12345')

    const relic: Relic = {
      stableInstanceId: 'sample',
      itemId: 100,
      kind: 'normal',
      color: 'red',
      quality: 'grand',
      positiveEffects: [7000000, 7001000],
      negativeEffects: [],
      rawReference: { slotId: 'slot', handle: 1, stateIndex: 1, entryIndex: 1 },
    }
    for (const query of ['规则测试', '显示测试', 'Poise +1', '#7000000']) {
      expect(
        filterInventory(
          [relic],
          { ...emptyFilter(), query },
          {
            definitions: gameRules.effects,
            referenced: new Set(),
          },
        ),
      ).toEqual([relic])
    }
  } finally {
    await server.close()
  }
})
