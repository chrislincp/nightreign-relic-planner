import type { BossReference } from '@/domain/reference/boss-reference'

type FieldPortraitTone = 'blue' | 'purple' | 'mixed' | 'unknown'
export type BossPortraitTone = FieldPortraitTone | 'gold'

// The current field-only roster was checked against normal and red-bordered map markers.
// Keep entries explicit so newly added bosses stay unknown until checked.
const fieldPortraitTones = new Map<string, FieldPortraitTone>([
  ['Ancestor Spirit', 'mixed'],
  ['Ancient Hero of Zamor', 'blue'],
  ['Astel', 'purple'],
  ['Black Blade Kindred', 'purple'],
  ['Black Knife Assassin', 'blue'],
  ['Bloodbane Giant Crows', 'blue'],
  ['Chief Bloodfiend', 'blue'],
  ['Chief Purple Fiend', 'blue'],
  ['Cleanrot Knights', 'blue'],
  ['Crucible Knights', 'blue'],
  ['Curseblade', 'blue'],
  ['Demi-Human Queen', 'blue'],
  ['Demi-Human Swordmaster', 'blue'],
  ['Divine Beast Warrior', 'blue'],
  ['Draconic Tree Sentinel', 'purple'],
  ['Elder Inquisitor', 'blue'],
  ['Elder Lion', 'blue'],
  ['Erdtree Avatar', 'purple'],
  ['Fire Knights', 'unknown'],
  ['Fire Prelates', 'blue'],
  ['Flying Dragon', 'mixed'],
  ['Ghostflame Dragon', 'blue'],
  ['Giant Crabs', 'blue'],
  ['Giant Crows', 'blue'],
  ['Golden Hippopotamus', 'blue'],
  ['Grafted Scion', 'blue'],
  ['Headless Troll', 'blue'],
  ['Hornsent', 'unknown'],
  ['Inquisitor', 'blue'],
  ['Leonine Misbegotten', 'blue'],
  ['Magma Wyrm', 'purple'],
  ['Mimic Tears', 'blue'],
  ['Miranda Blossom', 'blue'],
  ['Mountaintop Ice Dragon', 'purple'],
  ["Night's Cavalry", 'blue'],
  ['Putrid Avatar', 'blue'],
  ['Red Wolf', 'blue'],
  ['Royal Carian Knight', 'purple'],
  ['Snowfield Trolls', 'blue'],
  ['Spider Scorpions', 'blue'],
  ['Spiritcaller Snail', 'blue'],
  ['Tree Sentinel', 'purple'],
])

export function resolveBossPortraitTone(
  boss?: Pick<BossReference, 'id' | 'categories'>,
): BossPortraitTone {
  if (boss?.categories.includes('nightlord')) return 'gold'
  if (boss?.categories.some((category) => category === 'night1' || category === 'night2')) {
    return 'purple'
  }
  if (boss?.categories.includes('field')) return fieldPortraitTones.get(boss.id) ?? 'unknown'
  return 'unknown'
}
