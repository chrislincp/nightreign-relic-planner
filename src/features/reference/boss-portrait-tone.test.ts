import { bossReferences } from '@/domain/reference/boss-reference'
import { expect, test } from 'vitest'
import { resolveBossPortraitTone, type BossPortraitTone } from './boss-portrait-tone'

test('matches the reviewed field-only roster', () => {
  const fieldBosses = bossReferences.bosses.filter(
    ({ categories }) => categories.length === 1 && categories[0] === 'field',
  )
  const idsForTone = (tone: BossPortraitTone) =>
    fieldBosses
      .filter((boss) => resolveBossPortraitTone(boss) === tone)
      .map(({ id }) => id)
      .sort()

  expect(idsForTone('purple')).toEqual([
    'Astel',
    'Black Blade Kindred',
    'Draconic Tree Sentinel',
    'Erdtree Avatar',
    'Magma Wyrm',
    'Mountaintop Ice Dragon',
    'Royal Carian Knight',
    'Tree Sentinel',
  ])
  expect(idsForTone('mixed')).toEqual(['Ancestor Spirit', 'Flying Dragon'])
  expect(idsForTone('unknown')).toEqual(expect.arrayContaining(['Fire Knights', 'Hornsent']))
  expect(idsForTone('blue')).toHaveLength(30)
  expect(idsForTone('blue')).toContain('Black Knife Assassin')
})

test('prioritizes nightlords and both guard nights, and defaults unreviewed field entries to unknown', () => {
  const id = 'Black Knife Assassin'
  expect(resolveBossPortraitTone({ id, categories: ['field', 'night1', 'nightlord'] })).toBe('gold')
  expect(resolveBossPortraitTone({ id, categories: ['field', 'night1'] })).toBe('purple')
  expect(resolveBossPortraitTone({ id, categories: ['field', 'night2'] })).toBe('purple')
  expect(resolveBossPortraitTone({ id: 'Future Boss', categories: ['field'] })).toBe('unknown')
  expect(resolveBossPortraitTone()).toBe('unknown')
})
