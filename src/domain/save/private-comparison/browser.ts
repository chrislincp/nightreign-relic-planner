import { MAX_SAVE_BYTES, parseSave, type SaveDocument } from '..'
import { compareObservations, isManifest } from './compare'

export { compareAddedFiles } from './added'

export async function compareSelectedFiles(manifestFile: File, backups: readonly File[]) {
  try {
    if (!manifestFile || manifestFile.size > 65536 || backups.length !== 3)
      return { result: 'invalid-input' }
    const manifest: unknown = JSON.parse(await manifestFile.text())
    if (!isManifest(manifest)) return { result: 'invalid-expectations' }
    const [a, b, c] = backups
    const docs = {} as Record<'A' | 'B' | 'C', SaveDocument>
    for (const [stage, file] of [
      ['A', a],
      ['B', b],
      ['C', c],
    ] as const) {
      try {
        if (!file || file.size <= 0 || file.size > MAX_SAVE_BYTES)
          return { result: 'invalid-backup', stage }
        docs[stage] = await parseSave(new Uint8Array(await file.arrayBuffer()))
      } catch {
        return { result: 'parse-failed', stage }
      }
    }
    return compareObservations(docs, manifest)
  } catch {
    return { result: 'invalid-input' }
  }
}
