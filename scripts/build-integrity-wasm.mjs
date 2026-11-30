import { readFile, writeFile } from 'node:fs/promises'
import wabtFactory from 'wabt'

const dir = new URL('../src/domain/integrity/', import.meta.url)
const wat = await readFile(new URL('compare.wat', dir), 'utf8')
const wabt = await wabtFactory()
const module = wabt.parseWat('compare.wat', wat)
module.validate()
const { buffer } = module.toBinary({})
const target = new URL('compare.wasm', dir)
if (process.argv.includes('--check')) {
  if (!(await readFile(target)).equals(buffer)) throw new Error('Recompile compare.wat before building')
} else {
  await writeFile(target, buffer)
}
