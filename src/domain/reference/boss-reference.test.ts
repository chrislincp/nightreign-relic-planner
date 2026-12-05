import { describe, expect, it } from 'vitest'
import { bossReferences, filterBosses, findBoss, getBossTargetEffectIds } from './boss-reference'

describe('boss reference', () => {
  it('finds a boss by its community alias and by normalized English text', () => {
    const matches = filterBosses('三头犬', 'nightlord')
    expect(matches).toHaveLength(1)
    const [gladius] = matches
    expect(gladius.englishName).toMatch(/Gladius/i)
    expect(findBoss(gladius.id)).toBe(gladius)
    expect(filterBosses('  ＧＬＡＤＩＵＳ  ', 'nightlord')).toEqual(matches)
    expect(filterBosses('三头犬', 'night-and-field')).toEqual([])
    expect(findBoss('not-a-boss')).toBeUndefined()
  })

  it('includes nightlords and night/field bosses from both the base game and DLC', () => {
    const nightlords = filterBosses('', 'nightlord')
    expect(nightlords.filter(({ dlc }) => !dlc)).toHaveLength(8)
    expect(nightlords.filter(({ dlc }) => dlc)).toHaveLength(2)
    const otherBosses = filterBosses('', 'night-and-field')
    for (const category of ['night1', 'night2', 'field'] as const) {
      expect(otherBosses.some((boss) => !boss.dlc && boss.categories.includes(category))).toBe(true)
      expect(otherBosses.some((boss) => boss.dlc && boss.categories.includes(category))).toBe(true)
    }
    expect(new Set(bossReferences.bosses.map(({ id }) => id)).size).toBe(
      bossReferences.bosses.length,
    )
    expect(
      bossReferences.bosses.every(
        ({ weaknesses }) => !weaknesses.some((text) => text.includes('按动作找输出窗口')),
      ),
    ).toBe(true)
  })

  it('forwards unique solver-supported positive effects, including the known holy attack seed', () => {
    const [gladius] = filterBosses('三头犬', 'nightlord')
    const recommendations = getBossTargetEffectIds(gladius)
    expect(recommendations).toContain(7_001_800)
    expect(
      getBossTargetEffectIds({
        ...gladius,
        recommendedEffectIds: [7_001_800, 6_820_000, 7_001_800, Number.MAX_SAFE_INTEGER],
      }),
    ).toEqual([7_001_800])
  })
})
