import { describe, expect, it } from 'vitest'
import { classifyRelic } from './classify'
import { getRelicLabel, getRelicSearchNames } from './names'

const item = (itemId: number) => ({ itemId, ...classifyRelic(itemId) })

describe('relic names', () => {
  it('reflects the known deep kind, color, tier and random template in both languages', () => {
    const relic = item(2_010_111)

    expect(getRelicLabel(relic)).toBe('蓝色打磨深夜遗物 · 随机模板 #2010111')
    expect(getRelicLabel(relic, 'en')).toBe('Blue Polished Deep relic · Random template #2010111')
    expect(getRelicSearchNames(relic)).toEqual(
      expect.arrayContaining([
        '蓝色打磨深夜遗物 · 随机模板',
        'Blue Polished Deep relic · Random template',
        '深夜遗物',
        'Polished',
      ]),
    )
  })

  it('supplies authored identity descriptors and still searches by color and kind', () => {
    const relic = item(10_001)

    expect(getRelicLabel(relic)).toBe('污损画框 #10001')
    expect(getRelicLabel(relic, 'en')).toBe('Grimy picture frame #10001')
    expect(getRelicSearchNames(relic)).toEqual(
      expect.arrayContaining([
        '污损画框',
        'Grimy picture frame',
        '蓝色',
        'Normal relic',
        'Fixed template',
      ]),
    )
  })

  it('uses explicit unknown tags while exposing the original item ID', () => {
    const relic = item(4_990_001)

    expect(getRelicLabel(relic)).toBe('类型未知的遗物 #4990001')
    expect(getRelicSearchNames(relic)).toEqual(
      expect.arrayContaining(['Unknown relic #4990001', '颜色未知', 'Unknown quality']),
    )
    expect(getRelicSearchNames(relic)).not.toContain('Random template')
  })
})
