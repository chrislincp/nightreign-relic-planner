import { describe, expect, it } from 'vitest'
import { classifyRelic } from './classify'

describe('classifyRelic', () => {
  it.each([
    [100, 'normal', 'red', 'delicate'],
    [235, 'normal', 'green', 'grand'],
    [20022, 'normal', 'yellow', 'polished'],
    [1_009_322, 'normal', 'green', 'grand'],
    [30017, 'deep', 'blue', 'grand'],
    [2_010_111, 'deep', 'blue', 'polished'],
    [2_013_320, 'deep', 'green', 'delicate'],
  ])('interprets a documented item pattern for %i', (itemId, kind, color, quality) => {
    expect(classifyRelic(itemId)).toMatchObject({ kind, color, quality })
  })

  it('keeps fixed rolls and known generation pools distinct', () => {
    expect(classifyRelic(10_001)).toEqual({
      kind: 'normal',
      color: 'blue',
      quality: 'unknown',
      source: 'fixed',
    })
    expect(classifyRelic(1_000_001).source).toBe('random')
    expect(classifyRelic(2_003_001).source).toBe('random')
    expect(classifyRelic(30_001).source).toBeUndefined()
  })

  it.each([11, -1, 100.5, 136, 2_013_323, 2_014_000, 2_020_000, 0xffffffff])(
    'retains an unknown classification outside documented patterns for %i',
    (itemId) => {
      expect(classifyRelic(itemId)).toEqual({
        kind: 'unknown',
        color: 'unknown',
        quality: 'unknown',
      })
    },
  )
})
