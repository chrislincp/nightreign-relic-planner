import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import {
  parseEffectLabelCatalog,
  parseGameRulesCatalog,
} from '../src/domain/effect/catalog-schema.ts'

const activeFile = new URL('../data/nightreign-1.03.5.json', import.meta.url)
const effectLabelsFile = new URL('../data/relic-effect-labels-1.03.5.json', import.meta.url)
const chineseEffectLabelsFile = new URL('../data/effect-labels-1.03.5.zh-CN.json', import.meta.url)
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
