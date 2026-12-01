import wylder from '@/assets/heroes/wylder.webp?inline'
import guardian from '@/assets/heroes/guardian.webp?inline'
import ironeye from '@/assets/heroes/ironeye.webp?inline'
import duchess from '@/assets/heroes/duchess.webp?inline'
import raider from '@/assets/heroes/raider.webp?inline'
import revenant from '@/assets/heroes/revenant.webp?inline'
import recluse from '@/assets/heroes/recluse.webp?inline'
import executor from '@/assets/heroes/executor.webp?inline'
import scholar from '@/assets/heroes/scholar.webp?inline'
import undertaker from '@/assets/heroes/undertaker.webp?inline'

const portraits: Readonly<Record<number, string>> = {
  1: wylder,
  2: guardian,
  3: ironeye,
  4: duchess,
  5: raider,
  6: revenant,
  7: recluse,
  8: executor,
  9: scholar,
  10: undertaker,
}

export function heroPortrait(heroId: number): string | undefined {
  return portraits[heroId]
}
