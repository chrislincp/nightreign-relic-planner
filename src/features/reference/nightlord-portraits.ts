import gladius from '@/assets/nightlords/gladius.webp?inline'
import adel from '@/assets/nightlords/adel.webp?inline'
import gnoster from '@/assets/nightlords/gnoster.webp?inline'
import maris from '@/assets/nightlords/maris.webp?inline'
import libra from '@/assets/nightlords/libra.webp?inline'
import fulghor from '@/assets/nightlords/fulghor.webp?inline'
import caligo from '@/assets/nightlords/caligo.webp?inline'
import heolstor from '@/assets/nightlords/heolstor.webp?inline'
import harmonia from '@/assets/nightlords/harmonia.webp?inline'
import straghess from '@/assets/nightlords/straghess.webp?inline'

const portraits: Readonly<Record<string, string>> = {
  Gladius: gladius,
  Adel: adel,
  Gnoster: gnoster,
  Maris: maris,
  Libra: libra,
  Fulghor: fulghor,
  Caligo: caligo,
  Heolstor: heolstor,
  Harmonia: harmonia,
  Straghess: straghess,
}

export function nightlordPortrait(bossId: string): string | undefined {
  return portraits[bossId]
}
