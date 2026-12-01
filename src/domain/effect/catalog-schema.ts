import type { KnownRelicColor } from '../relic/types'
import type { EffectDefinition, VerifiedEffectFamily } from './types'

export type CatalogColor = KnownRelicColor | 'any'

interface VesselRow {
  readonly vesselId: number
  readonly heroEligibility: readonly number[]
  readonly localizations: Readonly<Record<string, string>>
  readonly normalColors: readonly CatalogColor[]
  readonly deepColors: readonly CatalogColor[]
  readonly starting: boolean
  readonly goodsId?: number
  readonly unlockFlagId?: number
}

interface RelicIdentity {
  readonly itemId: number
  readonly localizations: Readonly<Record<string, string>>
}

export interface GameRulesCatalog {
  readonly schemaVersion: 1
  readonly dataVersion: string
  readonly gameVersion: { readonly app: string; readonly regulation: string }
  readonly effects: readonly Omit<EffectDefinition, 'dataVersion'>[]
  readonly verifiedStackGroups?: readonly VerifiedEffectFamily[]
  readonly relicIdentities?: readonly RelicIdentity[]
  readonly relicIdentityEvidence?: readonly string[]
  readonly vesselEvidence: readonly string[]
  readonly vessels: readonly VesselRow[]
}

type EffectLabelRow = readonly [effectIds: readonly number[], zh: string, en: string]

interface EffectLabelCatalog {
  readonly schemaVersion: 1
  readonly dataVersion: string
  readonly gameVersion: GameRulesCatalog['gameVersion']
  readonly evidence: readonly string[]
  readonly labels: readonly EffectLabelRow[]
}

function isEffectLabelRow(value: unknown): value is EffectLabelRow {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    idList(value[0]) &&
    isText(value[1]) &&
    isText(value[2])
  )
}

export function parseEffectLabelCatalog(
  value: unknown,
  gameVersion: GameRulesCatalog['gameVersion'],
): EffectLabelCatalog {
  if (
    !isRecord(value) ||
    !hasOnly(value, ['schemaVersion', 'dataVersion', 'gameVersion', 'evidence', 'labels']) ||
    value.schemaVersion !== 1 ||
    !isText(value.dataVersion) ||
    !isRecord(value.gameVersion) ||
    !isGameVersion(value.gameVersion) ||
    value.gameVersion.app !== gameVersion.app ||
    value.gameVersion.regulation !== gameVersion.regulation ||
    !isEvidence(value.evidence) ||
    !Array.isArray(value.labels) ||
    value.labels.length === 0 ||
    !value.labels.every(isEffectLabelRow) ||
    !unique(value.labels.flatMap(([effectIds]) => effectIds))
  ) {
    throw new TypeError('Invalid or repeated effect label, evidence, or game version')
  }
  return value as unknown as EffectLabelCatalog
}

function isEffectFamily(value: unknown): value is VerifiedEffectFamily {
  return (
    isRecord(value) &&
    hasOnly(value, ['polarity', 'stackGroup', 'localizations', 'memberEffectIds', 'evidence']) &&
    (value.polarity === 'positive' || value.polarity === 'negative') &&
    isText(value.stackGroup) &&
    isLocalized(value.localizations) &&
    idList(value.memberEffectIds) &&
    isEvidence(value.evidence)
  )
}

function isRelicIdentity(value: unknown): value is RelicIdentity {
  return (
    isRecord(value) &&
    hasOnly(value, ['itemId', 'localizations']) &&
    isId(value.itemId) &&
    isLocalized(value.localizations)
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOnly(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).every((key) => keys.includes(key))
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < 0xffffffff
}

function idList(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.every(isId) && unique(value)
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 512
}

function textList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isText) && unique(value)
}

function unique(values: readonly unknown[]): boolean {
  return new Set(values).size === values.length
}

function isLocalized(value: unknown): boolean {
  return (
    isRecord(value) &&
    isText(value.en) &&
    Object.entries(value).every(
      ([key, text]) => /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(key) && isText(text),
    )
  )
}

function isEvidence(value: unknown): boolean {
  return (
    textList(value) &&
    value.length > 0 &&
    value.every((entry) => {
      try {
        const url = new URL(entry)
        return url.protocol === 'https:' && url.username === '' && url.password === ''
      } catch {
        return false
      }
    })
  )
}

function isEffect(value: unknown): value is GameRulesCatalog['effects'][number] {
  if (
    !isRecord(value) ||
    !hasOnly(value, [
      'effectId',
      'localizations',
      'polarity',
      'tier',
      'applicableHeroes',
      'stackGroup',
      'stackRule',
      'cap',
      'conditions',
      'evidence',
      'confidence',
    ])
  )
    return false

  const rule = value.stackRule
  const capped = rule === 'capped' || rule === 'capped-per-tier'

  return (
    isId(value.effectId) &&
    isLocalized(value.localizations) &&
    (value.polarity === 'positive' || value.polarity === 'negative') &&
    (value.tier === undefined ? rule !== 'capped-per-tier' : isId(value.tier)) &&
    (value.applicableHeroes === undefined ||
      value.applicableHeroes === 'any' ||
      idList(value.applicableHeroes)) &&
    (value.stackGroup === undefined || isText(value.stackGroup)) &&
    typeof rule === 'string' &&
    ['additive', 'capped', 'capped-per-tier', 'strongest', 'first', 'unknown'].includes(rule) &&
    (capped ? isId(value.cap) : value.cap === undefined) &&
    textList(value.conditions) &&
    isEvidence(value.evidence) &&
    typeof value.confidence === 'string' &&
    ['verified', 'provisional', 'unknown'].includes(value.confidence) &&
    (value.confidence !== 'verified' || rule !== 'unknown')
  )
}

const RELIC_COLORS: readonly KnownRelicColor[] = ['red', 'blue', 'yellow', 'green']

function isSlotColors(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((color) => color === 'any' || RELIC_COLORS.some((known) => known === color))
  )
}

function isVessel(value: unknown): value is VesselRow {
  return (
    isRecord(value) &&
    hasOnly(value, [
      'vesselId',
      'heroEligibility',
      'normalColors',
      'deepColors',
      'localizations',
      'starting',
      'goodsId',
      'unlockFlagId',
    ]) &&
    isId(value.vesselId) &&
    idList(value.heroEligibility) &&
    isLocalized(value.localizations) &&
    isSlotColors(value.normalColors) &&
    isSlotColors(value.deepColors) &&
    typeof value.starting === 'boolean' &&
    (value.goodsId === undefined || isId(value.goodsId)) &&
    (value.unlockFlagId === undefined || (!value.starting && isId(value.unlockFlagId)))
  )
}

function isGameVersion(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnly(value, ['app', 'regulation']) &&
    typeof value.app === 'string' &&
    /^\d+\.\d+\.\d+$/.test(value.app) &&
    typeof value.regulation === 'string' &&
    /^\d+\.\d+\.\d+$/.test(value.regulation)
  )
}

export function parseGameRulesCatalog(value: unknown): GameRulesCatalog {
  if (
    !isRecord(value) ||
    !hasOnly(value, [
      'schemaVersion',
      'dataVersion',
      'gameVersion',
      'effects',
      'verifiedStackGroups',
      'relicIdentities',
      'relicIdentityEvidence',
      'vesselEvidence',
      'vessels',
    ]) ||
    value.schemaVersion !== 1 ||
    !isText(value.dataVersion) ||
    !isGameVersion(value.gameVersion) ||
    !Array.isArray(value.effects) ||
    !isEvidence(value.vesselEvidence) ||
    !Array.isArray(value.vessels)
  ) {
    throw new TypeError('Invalid game rules catalog header')
  }
  if (!value.effects.every(isEffect) || !unique(value.effects.map((entry) => entry.effectId))) {
    throw new TypeError('Invalid or repeated effect definition')
  }
  if (!value.vessels.every(isVessel) || !unique(value.vessels.map((entry) => entry.vesselId))) {
    throw new TypeError('Invalid or repeated vessel definition')
  }
  if (!unique(value.vessels.flatMap(({ goodsId }) => (goodsId === undefined ? [] : [goodsId])))) {
    throw new TypeError('Repeated vessel goods ID')
  }
  if (value.relicIdentities !== undefined || value.relicIdentityEvidence !== undefined) {
    if (
      !Array.isArray(value.relicIdentities) ||
      !value.relicIdentities.every(isRelicIdentity) ||
      !unique(value.relicIdentities.map((entry) => entry.itemId)) ||
      !isEvidence(value.relicIdentityEvidence)
    ) {
      throw new TypeError('Invalid relic identity catalog')
    }
  }
  if (value.verifiedStackGroups !== undefined) {
    if (
      !Array.isArray(value.verifiedStackGroups) ||
      !value.verifiedStackGroups.every(isEffectFamily) ||
      !unique(
        value.verifiedStackGroups.map(({ polarity, stackGroup }) => `${polarity}:${stackGroup}`),
      )
    ) {
      throw new TypeError('Invalid or repeated verified effect family')
    }
    const effects: readonly Omit<EffectDefinition, 'dataVersion'>[] = value.effects
    for (const family of value.verifiedStackGroups) {
      const members = effects.filter(
        (rule) => rule.polarity === family.polarity && rule.stackGroup === family.stackGroup,
      )
      const first = members[0]
      if (
        !first ||
        members.length !== family.memberEffectIds.length ||
        !members.every(
          (rule) =>
            rule.confidence === 'verified' &&
            family.memberEffectIds.includes(rule.effectId) &&
            rule.stackRule === first.stackRule &&
            rule.cap === first.cap,
        )
      ) {
        throw new TypeError('Incomplete or inconsistent verified effect family')
      }
    }
  }
  return value as unknown as GameRulesCatalog
}
