import { readFile, writeFile } from 'node:fs/promises'
import { parseGameRulesCatalog } from '../src/domain/effect/catalog-schema.ts'

const activeFile = new URL('../data/nightreign-1.03.5.json', import.meta.url)
const [command, input] = process.argv.slice(2)

if (command === '--check' && input === undefined) {
  const catalog = parseGameRulesCatalog(JSON.parse(await readFile(activeFile, 'utf8')))
  console.log(
    `${catalog.dataVersion}: ${catalog.effects.length} effects, ${catalog.vessels.length} vessels`,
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
  }
  await writeFile(activeFile, `${JSON.stringify(output, null, 2)}\n`)
  console.log(
    `Updated ${next.dataVersion}: ${next.effects.length} effects, ${next.vessels.length} vessels`,
  )
} else {
  console.error('Usage: node scripts/update-data.mjs --check | --from-reviewed <catalog.json>')
  process.exitCode = 2
}
