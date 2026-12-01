import chineseEffectLabelsJson from '../../../data/effect-labels-1.03.5.zh-CN.json'
import effectLabelsJson from '../../../data/relic-effect-labels-1.03.5.json'
import catalogJson from '../../../data/nightreign-1.03.5.json'
import type { KnownRelicKind } from '../relic/types'
import type { VesselDefinition, VesselSlot } from '../vessel/types'
import { type CatalogColor, parseEffectLabelCatalog, parseGameRulesCatalog } from './catalog-schema'
import type { EffectDefinition, VerifiedEffectFamily } from './types'

const catalog = parseGameRulesCatalog(catalogJson)
const effectLabelCatalog = parseEffectLabelCatalog(effectLabelsJson, catalog.gameVersion)
const effectLabels = new Map<number, Readonly<Record<string, string>>>(
  Object.entries(chineseEffectLabelsJson).map(([id, zh]) => [Number(id), { 'zh-CN': zh }]),
)
for (const [ids, , en] of effectLabelCatalog.labels) {
  for (const id of ids) {
    effectLabels.set(id, { ...effectLabels.get(id), en })
  }
}

function localizedEffectText(effectId: number, localizations: Readonly<Record<string, string>>) {
  const labels = { ...localizations }
  const zh = effectLabels.get(effectId)?.['zh-CN']
  if (zh === undefined) delete labels['zh-CN']
  else labels['zh-CN'] = zh
  return labels
}

function toVesselSlots(
  colors: readonly CatalogColor[],
  kind: KnownRelicKind,
): Omit<VesselSlot, 'unlockState'>[] {
  return colors.map((color, index) => ({
    id: `${kind}-${index + 1}`,
    kind,
    colors: color === 'any' ? 'any' : [color],
  }))
}

// The publisher names the six heroes who are available when the Relic Rites open.
export const startingHeroIds: ReadonlySet<number> = new Set([1, 2, 3, 5, 7, 8])

export interface GameRules {
  readonly dataVersion: string
  readonly gameVersion: {
    readonly app: string
    readonly regulation: string
  }
  readonly effects: ReadonlyMap<number, EffectDefinition>
  readonly verifiedStackGroups: readonly VerifiedEffectFamily[]
  readonly relicIdentities: ReadonlyMap<number, Readonly<Record<string, string>>>
  readonly vessels: ReadonlyMap<number, VesselDefinition>
}

export const gameRules: GameRules = {
  dataVersion: catalog.dataVersion,
  gameVersion: catalog.gameVersion,
  effects: new Map(
    catalog.effects.map((entry) => [
      entry.effectId,
      {
        ...entry,
        localizations: localizedEffectText(entry.effectId, entry.localizations),
        dataVersion: catalog.dataVersion,
      },
    ]),
  ),
  verifiedStackGroups: catalog.verifiedStackGroups ?? [],
  relicIdentities: new Map(
    catalog.relicIdentities?.map(({ itemId, localizations }) => [itemId, localizations]),
  ),
  vessels: new Map(
    catalog.vessels.map((entry) => [
      entry.vesselId,
      {
        vesselId: entry.vesselId,
        heroEligibility: entry.heroEligibility,
        localizations: entry.localizations,
        normalSlots: toVesselSlots(entry.normalColors, 'normal'),
        deepSlots: toVesselSlots(entry.deepColors, 'deep'),
        starting: entry.starting,
        goodsId: entry.goodsId,
        unlockFlagId: entry.unlockFlagId,
        evidence: catalog.vesselEvidence,
      },
    ]),
  ),
}

export function getEffectLabel(effectId: number, language = 'zh-CN'): string {
  const labels = getEffectLocalizations(effectId)
  if (labels && Object.hasOwn(labels, language)) return labels[language]!
  return labels?.en ?? `#${effectId}`
}

export function getEffectSearchTerms(effectId: number): readonly string[] {
  const labels = getEffectLocalizations(effectId)
  return labels ? Object.values(labels) : []
}

function getEffectLocalizations(effectId: number) {
  return gameRules.effects.get(effectId)?.localizations ?? effectLabels.get(effectId)
}
