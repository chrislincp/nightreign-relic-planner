import { gameRules, getEffectLabel } from '@/domain/effect/catalog'
import { evaluateEffects } from '@/domain/effect/evaluate'
import type { EffectDefinition } from '@/domain/effect/types'
import type { Relic } from '@/domain/relic/types'

export interface StackBadge {
  label: string
  shortLabel: string
  tone: 'verified-ok' | 'verified-cap' | 'provisional-ok' | 'provisional-cap' | 'first' | 'muted'
  suggestLimitOne: boolean
}

export function effectStackBadge(definition?: EffectDefinition): StackBadge {
  if (!definition || definition.stackRule === 'unknown') {
    return {
      label: '叠加规则待确认',
      shortLabel: '待确认',
      tone: 'muted',
      suggestLimitOne: false,
    }
  }
  const verified = definition.confidence === 'verified'
  const prefix = verified ? '已验证' : '社区参考'
  switch (definition.stackRule) {
    case 'additive':
      return {
        label: `${prefix} · 可叠加`,
        shortLabel: verified ? '可叠加' : '参考可叠',
        tone: verified ? 'verified-ok' : 'provisional-ok',
        suggestLimitOne: false,
      }
    case 'capped': {
      const cap = definition.cap ?? 1
      return {
        label: `${prefix} · 不可叠加（上限 ${cap}）`,
        shortLabel: verified ? `限 ${cap}` : `参考限 ${cap}`,
        tone: verified ? 'verified-cap' : 'provisional-cap',
        suggestLimitOne: cap === 1,
      }
    }
    case 'capped-per-tier': {
      const cap = definition.cap ?? 1
      return {
        label: `${prefix} · 同级不叠（异级可叠）`,
        shortLabel: '同级不叠',
        tone: verified ? 'verified-cap' : 'provisional-cap',
        suggestLimitOne: cap === 1,
      }
    }
    case 'strongest':
      return {
        label: `${prefix} · 同族仅最高级生效`,
        shortLabel: '取最高级',
        tone: verified ? 'verified-cap' : 'provisional-cap',
        suggestLimitOne: true,
      }
    case 'first':
      return {
        label: `${prefix} · 左槽优先覆盖`,
        shortLabel: '左槽覆盖',
        tone: 'first',
        suggestLimitOne: true,
      }
  }
}

export type OccurrenceUiFlag =
  | 'verified-overflow'
  | 'provisional-overflow'
  | 'wrong-hero'
  | 'first-overridden'
  | 'verified-ok'
  | 'none'

export interface AggregatedEffectSource {
  slotIndex: number
  slotShort: string
  slotLabel: string
  relicName: string
  effectId: number
  flag: OccurrenceUiFlag
}

export interface AggregatedEffectGroup {
  key: string
  effectId: number
  label: string
  definition?: EffectDefinition
  sources: AggregatedEffectSource[]
  verifiedOverflowCount: number
  provisionalOverflowCount: number
  wrongHeroCount: number
  firstOverriddenCount: number
}

export interface EquippedCurseEntry {
  effectId: number
  label: string
  slotIndex: number
  slotShort: string
  slotLabel: string
  relicName: string
}

export interface EquippedSlotInput {
  slotIndex: number
  label: string
  shortLabel: string
  occupied: boolean
  relic?: Relic
}

export interface BuildUiSummary {
  aggregated: AggregatedEffectGroup[]
  curses: EquippedCurseEntry[]
  occurrenceFlags: ReadonlyMap<string, OccurrenceUiFlag>
  verifiedOverflowTotal: number
  provisionalOverflowTotal: number
  wrongHeroTotal: number
}

export function evaluateBuildUiSummary(
  slots: readonly EquippedSlotInput[],
  heroId?: number,
): BuildUiSummary {
  const occurrences: { effectId: number; polarity: 'positive' | 'negative' }[] = []
  const meta: {
    slotIndex: number
    slotShort: string
    slotLabel: string
    relicName: string
    effectId: number
    polarity: 'positive' | 'negative'
    occurrenceKey: string
  }[] = []

  for (const slot of slots) {
    if (!slot.relic) continue
    const relicName =
      gameRules.relicIdentities.get(slot.relic.itemId)?.['zh-CN'] ??
      `${slot.relic.kind === 'deep' ? '深夜' : '普通'}遗物 #${slot.relic.itemId}`
    for (const [posIndex, effectId] of slot.relic.positiveEffects.entries()) {
      occurrences.push({ effectId, polarity: 'positive' })
      meta.push({
        slotIndex: slot.slotIndex,
        slotShort: slot.shortLabel,
        slotLabel: slot.label,
        relicName,
        effectId,
        polarity: 'positive',
        occurrenceKey: `${slot.slotIndex}:pos:${posIndex}:${effectId}`,
      })
    }
    for (const [negIndex, effectId] of slot.relic.negativeEffects.entries()) {
      occurrences.push({ effectId, polarity: 'negative' })
      meta.push({
        slotIndex: slot.slotIndex,
        slotShort: slot.shortLabel,
        slotLabel: slot.label,
        relicName,
        effectId,
        polarity: 'negative',
        occurrenceKey: `${slot.slotIndex}:neg:${negIndex}:${effectId}`,
      })
    }
  }

  const strict = evaluateEffects(occurrences, gameRules.effects, { heroId })
  const occurrenceFlags = new Map<string, OccurrenceUiFlag>()
  const groups = new Map<string, AggregatedEffectGroup>()
  const curses: EquippedCurseEntry[] = []

  // Track bucket counts for verified capped/capped-per-tier and provisional community rules
  const verifiedCounts = new Map<string, number>()
  const provisionalCounts = new Map<string, number>()

  meta.forEach((item, index) => {
    const strictEval = strict.occurrences[index]
    const def = gameRules.effects.get(item.effectId)
    if (item.polarity === 'negative') {
      curses.push({
        effectId: item.effectId,
        label: getEffectLabel(item.effectId),
        slotIndex: item.slotIndex,
        slotShort: item.slotShort,
        slotLabel: item.slotLabel,
        relicName: item.relicName,
      })
      return
    }

    let flag: OccurrenceUiFlag = 'none'
    if (strictEval?.status === 'inapplicable-hero') {
      flag = 'wrong-hero'
    } else if (strictEval?.status === 'stack-limit') {
      flag = 'verified-overflow'
    } else if (
      strictEval?.status === 'uncertain-stack' &&
      def?.confidence === 'verified' &&
      (def.stackRule === 'capped' || def.stackRule === 'capped-per-tier')
    ) {
      const cap = def.cap ?? 1
      const bucketKey =
        def.stackRule === 'capped-per-tier'
          ? `verified:${def.stackGroup ?? item.effectId}:tier:${def.tier ?? item.effectId}`
          : `verified:${def.stackGroup ?? item.effectId}`
      const seen = verifiedCounts.get(bucketKey) ?? 0
      verifiedCounts.set(bucketKey, seen + 1)
      flag = seen >= cap ? 'verified-overflow' : 'verified-ok'
    } else if (strictEval?.status === 'effective') {
      flag = 'verified-ok'
    } else if (def && def.confidence === 'provisional') {
      if (
        def.applicableHeroes !== undefined &&
        def.applicableHeroes !== 'any' &&
        heroId !== undefined &&
        !def.applicableHeroes.includes(heroId)
      ) {
        flag = 'wrong-hero'
      } else if (def.stackRule === 'capped' || def.stackRule === 'capped-per-tier') {
        const cap = def.cap ?? 1
        const bucketKey =
          def.stackRule === 'capped-per-tier'
            ? `provisional:${def.stackGroup ?? item.effectId}:tier:${def.tier ?? item.effectId}`
            : `provisional:${def.stackGroup ?? item.effectId}`
        const seen = provisionalCounts.get(bucketKey) ?? 0
        provisionalCounts.set(bucketKey, seen + 1)
        if (seen >= cap) flag = 'provisional-overflow'
      } else if (def.stackRule === 'first') {
        const bucketKey = `first:${def.stackGroup ?? item.effectId}`
        const seen = provisionalCounts.get(bucketKey) ?? 0
        provisionalCounts.set(bucketKey, seen + 1)
        if (seen >= 1) flag = 'first-overridden'
      }
    }

    occurrenceFlags.set(item.occurrenceKey, flag)

    // Group UI display: group verified families or shared non-stacking buckets together
    const groupKey =
      def?.confidence === 'verified' && def.stackGroup
        ? `group:${def.stackGroup}`
        : def?.stackRule === 'first' && def.stackGroup
          ? `first:${def.stackGroup}`
          : def?.stackRule === 'capped' && def.stackGroup
            ? `capped:${def.stackGroup}`
            : def?.stackRule === 'capped-per-tier' && def.stackGroup
              ? `tier:${def.stackGroup}:${def.tier ?? item.effectId}`
              : `effect:${item.effectId}`
    let group = groups.get(groupKey)
    if (!group) {
      group = {
        key: groupKey,
        effectId: item.effectId,
        label: getEffectLabel(item.effectId),
        definition: def,
        sources: [],
        verifiedOverflowCount: 0,
        provisionalOverflowCount: 0,
        wrongHeroCount: 0,
        firstOverriddenCount: 0,
      }
      groups.set(groupKey, group)
    }
    group.sources.push({
      slotIndex: item.slotIndex,
      slotShort: item.slotShort,
      slotLabel: item.slotLabel,
      relicName: item.relicName,
      effectId: item.effectId,
      flag,
    })
    if (flag === 'verified-overflow') group.verifiedOverflowCount++
    if (flag === 'provisional-overflow') group.provisionalOverflowCount++
    if (flag === 'wrong-hero') group.wrongHeroCount++
    if (flag === 'first-overridden') group.firstOverriddenCount++
  })

  const aggregated = [...groups.values()].sort((a, b) => {
    const priority = (g: AggregatedEffectGroup) => {
      if (g.wrongHeroCount > 0) return 50
      if (g.verifiedOverflowCount > 0) return 45
      if (g.firstOverriddenCount > 0) return 40
      if (g.provisionalOverflowCount > 0) return 35
      if (g.sources.length > 1) return 20
      return 10
    }
    return priority(b) - priority(a) || b.sources.length - a.sources.length
  })

  return {
    aggregated,
    curses,
    occurrenceFlags,
    verifiedOverflowTotal: aggregated.reduce((sum, g) => sum + g.verifiedOverflowCount, 0),
    provisionalOverflowTotal: aggregated.reduce(
      (sum, g) => sum + g.provisionalOverflowCount + g.firstOverriddenCount,
      0,
    ),
    wrongHeroTotal: aggregated.reduce((sum, g) => sum + g.wrongHeroCount, 0),
  }
}
