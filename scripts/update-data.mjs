import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import {
  parseEffectLabelCatalog,
  parseGameRulesCatalog,
} from '../src/domain/effect/catalog-schema.ts'

const activeFile = new URL('../data/nightreign-1.03.5.json', import.meta.url)
const effectLabelsFile = new URL('../data/relic-effect-labels-1.03.5.json', import.meta.url)
const chineseEffectLabelsFile = new URL('../data/effect-labels-1.03.5.zh-CN.json', import.meta.url)
const nightlordPatternsFile = new URL('../data/nightlord-patterns-1.03.5.json', import.meta.url)
const bossReferenceFile = new URL('../data/boss-reference-1.03.5.json', import.meta.url)
const [command, input] = process.argv.slice(2)

if (command === '--check' && input === undefined) {
  const catalog = parseGameRulesCatalog(JSON.parse(await readFile(activeFile, 'utf8')))
  const effectLabels = parseEffectLabelCatalog(
    JSON.parse(await readFile(effectLabelsFile, 'utf8')),
    catalog.gameVersion,
  )
  const displayIds = effectLabels.labels.flatMap(([ids]) => ids)
  const requiredIds = new Set([...displayIds, ...catalog.effects.map(({ effectId }) => effectId)])
  const chineseEffectLabels = JSON.parse(await readFile(chineseEffectLabelsFile, 'utf8'))
  if (
    catalog.gameVersion.regulation !== '1.03.5' ||
    !chineseEffectLabels ||
    typeof chineseEffectLabels !== 'object' ||
    Array.isArray(chineseEffectLabels) ||
    !Object.entries(chineseEffectLabels).every(
      ([id, text]) =>
        /^[1-9]\d*$/.test(id) &&
        Number(id) < 0xffffffff &&
        typeof text === 'string' &&
        text.trim().length > 0 &&
        text.length <= 512,
    )
  ) {
    throw new TypeError('Invalid Simplified Chinese effect labels for Regulation 1.03.5')
  }
  const missingIds = [...requiredIds].filter((id) => !Object.hasOwn(chineseEffectLabels, id))
  if (missingIds.length > 0) {
    throw new Error(`Missing Simplified Chinese effect labels for IDs ${missingIds.join(', ')}`)
  }
  console.log(describe(catalog))
  console.log(`${effectLabels.dataVersion}: ${displayIds.length} effect labels`)
  console.log(
    `Regulation ${catalog.gameVersion.regulation}: ${Object.keys(chineseEffectLabels).length} Simplified Chinese effect labels`,
  )
  const patterns = JSON.parse(await readFile(nightlordPatternsFile, 'utf8'))
  const reference = JSON.parse(await readFile(bossReferenceFile, 'utf8'))
  const positiveEffectIds = new Set(
    catalog.effects
      .filter(({ polarity }) => polarity === 'positive')
      .map(({ effectId }) => effectId),
  )
  checkBossReference(reference, catalog.gameVersion.regulation, positiveEffectIds)
  const count = checkNightlordPatterns(patterns, reference, catalog.gameVersion.regulation)
  console.log(
    `Regulation ${patterns.version}: ${count} nightlord patterns, ${reference.bosses.length} boss references`,
  )
} else if (command === '--from-reviewed' && input) {
  const previous = parseGameRulesCatalog(JSON.parse(await readFile(activeFile, 'utf8')))
  const next = parseGameRulesCatalog(JSON.parse(await readFile(input, 'utf8')))
  if (
    next.gameVersion.app !== previous.gameVersion.app ||
    next.gameVersion.regulation !== previous.gameVersion.regulation
  ) {
    throw new Error('Add a new catalog for a different application or regulation version')
  }
  if (next.dataVersion === previous.dataVersion) {
    throw new Error('Use a new data revision when changing the catalog')
  }
  const output = {
    ...next,
    effects: [...next.effects].sort((a, b) => a.effectId - b.effectId),
    vessels: [...next.vessels].sort((a, b) => a.vesselId - b.vesselId),
    relicIdentities:
      next.relicIdentities && [...next.relicIdentities].sort((a, b) => a.itemId - b.itemId),
  }
  const tempFile = new URL(`./.game-rules-${randomUUID()}.tmp`, activeFile)
  try {
    await writeFile(tempFile, `${JSON.stringify(output, null, 2)}\n`, { flag: 'wx' })
    await rename(tempFile, activeFile)
  } finally {
    await rm(tempFile, { force: true })
  }
  console.log(`Updated ${describe(next)}`)
} else {
  console.error('Usage: node scripts/update-data.mjs --check | --from-reviewed <catalog.json>')
  process.exitCode = 2
}

function describe(catalog) {
  return (
    `${catalog.dataVersion}: ${catalog.effects.length} effects, ${catalog.vessels.length} vessels, ` +
    `${catalog.relicIdentities?.length ?? 0} named relics, ${catalog.verifiedStackGroups?.length ?? 0} verified families`
  )
}

function ensure(valid, message) {
  if (!valid) throw new TypeError(message)
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function uniqueList(value, validate) {
  return Array.isArray(value) && new Set(value).size === value.length && value.every(validate)
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0
}

function checkSources(sources, dataset) {
  ensure(Array.isArray(sources) && sources.length > 0, `Missing ${dataset} sources`)
  const ids = new Set()
  for (const source of sources) {
    ensure(
      source &&
        text(source.id) &&
        text(source.name) &&
        text(source.revision) &&
        !ids.has(source.id),
      `Invalid or repeated ${dataset} source`,
    )
    const url = new URL(source.url)
    ensure(
      url.protocol === 'https:' && !url.username && !url.password,
      `Invalid source ${source.id}`,
    )
    ids.add(source.id)
  }
  return ids
}

function checkBossReference(reference, version, positiveEffectIds) {
  ensure(
    reference.version === version && Array.isArray(reference.bosses),
    'Invalid boss reference version or list',
  )
  const sourceIds = checkSources(reference.sources, 'boss reference')
  const damage = ['standard', 'slash', 'strike', 'pierce', 'magic', 'fire', 'lightning', 'holy']
  const status = ['poison', 'rot', 'bleed', 'frost', 'sleep', 'madness']
  const attributes = new Set([...damage, ...status])
  const categories = new Set(['nightlord', 'night1', 'night2', 'field'])
  const coverage = new Map()
  const ids = new Set()
  for (const boss of reference.bosses) {
    ensure(
      boss &&
        [boss.id, boss.name, boss.englishName, boss.subtitle, boss.mechanic].every(text) &&
        !ids.has(boss.id),
      'Missing or duplicate boss identity',
    )
    ids.add(boss.id)
    ensure(
      uniqueList(boss.categories, (category) => categories.has(category)) &&
        boss.categories.length > 0 &&
        typeof boss.dlc === 'boolean',
      `Invalid boss categories for ${boss.id}`,
    )
    for (const category of boss.categories) {
      const key = `${category}:${boss.dlc ? 'dlc' : 'base'}`
      coverage.set(key, (coverage.get(key) ?? 0) + 1)
    }

    const verified = boss.precision === 'npcparam-verified'
    ensure(
      record(boss.affinities) &&
        Object.entries(boss.affinities).every(
          ([attribute, value]) =>
            damage.includes(attribute) && Number.isFinite(value) && value >= 0,
        ) &&
        record(boss.statuses) &&
        Object.entries(boss.statuses).every(
          ([attribute, value]) =>
            status.includes(attribute) &&
            (value === 'immune' || (Number.isSafeInteger(value) && value >= 0)),
        ) &&
        (verified
          ? uniqueList(boss.npcParamIds, positiveInteger) &&
            boss.npcParamIds.length > 0 &&
            boss.sourceIds?.includes('regulation') &&
            boss.sourceIds?.includes('smithbox')
          : boss.precision === 'community-summary' &&
            !Object.keys(boss.affinities).length &&
            !Object.keys(boss.statuses).length &&
            boss.npcParamIds === undefined),
      `Unverified or invalid numeric fields for ${boss.id}`,
    )
    ensure(
      [boss.aliases, boss.weaknesses, boss.resistances].every((values) =>
        uniqueList(values, text),
      ) &&
        uniqueList(boss.recommendedEffectIds, (id) => positiveEffectIds.has(id)) &&
        uniqueList(boss.recommendedAttributes, (attribute) => attributes.has(attribute)) &&
        uniqueList(boss.avoidAttributes, (attribute) => attributes.has(attribute)) &&
        !boss.recommendedAttributes.some((attribute) => boss.avoidAttributes.includes(attribute)) &&
        uniqueList(boss.sourceIds, (id) => sourceIds.has(id)) &&
        boss.sourceIds.length > 0,
      `Invalid recommendation or evidence for ${boss.id}`,
    )
  }
  const expectedCoverage = {
    'nightlord:base': 8,
    'nightlord:dlc': 2,
    'night1:base': 14,
    'night1:dlc': 4,
    'night2:base': 13,
    'night2:dlc': 4,
    'field:base': 33,
    'field:dlc': 17,
  }
  for (const [category, expected] of Object.entries(expectedCoverage)) {
    ensure(coverage.get(category) === expected, `Unexpected ${category} boss count`)
  }
}

function checkNightlordPatterns(patterns, reference, version) {
  ensure(
    patterns.version === version && patterns.coverage === 'full-520',
    'Invalid nightlord data version or coverage',
  )
  checkSources(patterns.sources, 'nightlord pattern')
  const { nightlords, shiftingEarths, night1Bosses, night2Bosses, specialEvents, labels } = patterns
  const dimensions = [nightlords, shiftingEarths, night1Bosses, night2Bosses, specialEvents]
  ensure(
    dimensions.every((values) => values?.length && uniqueList(values, text)),
    'Invalid pattern dictionaries',
  )
  for (const [key, values] of [
    ['shiftingEarths', shiftingEarths],
    ['specialEvents', specialEvents],
  ]) {
    const translations = labels?.[key]
    ensure(
      record(translations) &&
        Object.keys(translations).length === values.length &&
        values.every((id) => Object.hasOwn(translations, id) && text(translations[id])),
      `Missing nightlord pattern translations for ${key}`,
    )
  }
  const bossById = new Map(reference.bosses.map((boss) => [boss.id, boss]))
  for (const [category, values] of [
    ['nightlord', nightlords],
    ['night1', night1Bosses],
    ['night2', night2Bosses],
  ]) {
    const expectedIds = reference.bosses.filter(({ categories }) => categories.includes(category))
    ensure(
      expectedIds.length === values.length &&
        values.every((id) => bossById.get(id)?.categories.includes(category)),
      `Invalid ${category} boss references in patterns`,
    )
  }
  const terrainCounts = shiftingEarths.map(() => 0)
  const counts = nightlords.map(() => ({
    standard: 0,
    deepOnly: 0,
    dlc: 0,
    night1: new Set(),
    night2: new Set(),
  }))
  const { rows, extraBossesByRow, dlcPoolRules } = patterns
  ensure(
    Array.isArray(rows) && record(extraBossesByRow) && record(dlcPoolRules),
    'Missing nightlord pattern rows or pools',
  )
  for (const key of Object.keys(extraBossesByRow)) {
    ensure(
      /^(0|[1-9]\d*)$/.test(key) && Number(key) < rows.length,
      `Invalid extra boss pattern index ${key}`,
    )
  }

  const seen = new Set()
  let extras = 0
  for (const [rowIndex, row] of rows.entries()) {
    const inRange = (value, bound) => Number.isSafeInteger(value) && value >= 0 && value < bound
    ensure(
      Array.isArray(row) &&
        row.length === 7 &&
        dimensions.every((values, index) => inRange(row[index], values.length)) &&
        positiveInteger(row[5]) &&
        (row[6] === 0 || row[6] === 1),
      `Invalid nightlord pattern row ${rowIndex}`,
    )
    const [lord, terrain, first, second, event, count, deepOnly] = row
    const extra = extraBossesByRow[rowIndex] ?? [null, null]
    const hasExtra = Object.hasOwn(extraBossesByRow, rowIndex)
    ensure(
      hasExtra === (specialEvents[event] === 'Extra Night Boss') &&
        (!hasExtra ||
          (Array.isArray(extra) &&
            extra.length === 2 &&
            extra.some((value) => value !== null) &&
            extra.every(
              (value, night) => value === null || inRange(value, dimensions[night + 2].length),
            ))),
      `Invalid extra night boss in row ${rowIndex}`,
    )
    if (hasExtra) extras += count
    const key = [lord, terrain, first, second, event, deepOnly, ...extra].join('/')
    ensure(!seen.has(key), `Duplicate nightlord pattern row ${rowIndex}`)
    seen.add(key)

    const dlc = bossById.get(nightlords[lord]).dlc
    ensure(!dlc || !deepOnly, `Invalid DLC-only flag in row ${rowIndex}`)
    counts[lord][dlc ? 'dlc' : deepOnly ? 'deepOnly' : 'standard'] += count
    counts[lord].night1.add(night1Bosses[first])
    counts[lord].night2.add(night2Bosses[second])
    terrainCounts[terrain] += count
  }
  ensure(extras === 21, 'Unexpected extra night boss pattern count')
  const terrainExpected = {
    Default: 240,
    Mountaintop: 50,
    Crater: 50,
    'Rotted Woods': 50,
    'Great Hollow': 80,
    Noklateo: 50,
  }
  ensure(
    shiftingEarths.length === Object.keys(terrainExpected).length &&
      terrainCounts.every((count, index) => count === terrainExpected[shiftingEarths[index]]),
    'Unexpected nightlord pattern terrain counts',
  )

  ensure(Object.keys(dlcPoolRules).length === 2, 'Missing DLC-exclusive nightlord boss pools')
  let total = 0
  for (const [index, id] of nightlords.entries()) {
    const { standard, deepOnly, dlc, night1, night2 } = counts[index]
    if (bossById.get(id).dlc) {
      const pool = dlcPoolRules[id]
      ensure(
        dlc === 60 &&
          standard === 0 &&
          deepOnly === 0 &&
          [
            ['night1', night1],
            ['night2', night2],
          ].every(
            ([night, ids]) =>
              pool?.[night]?.length === 2 &&
              uniqueList(pool[night], (value) => ids.has(value)) &&
              ids.size === 2,
          ),
        `Invalid DLC pattern count or boss pool for ${id}`,
      )
    } else {
      ensure(
        standard === 40 && deepOnly === 10 && dlc === 0,
        `Invalid base pattern counts for ${id}`,
      )
    }
    total += standard + deepOnly + dlc
  }
  return total
}
