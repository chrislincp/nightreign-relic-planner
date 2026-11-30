export type SaveErrorCode =
  'size' | 'container' | 'integrity' | 'unsupported' | 'inventory' | 'presets' | 'runtime'

export class SaveError extends Error {
  constructor(
    readonly code: SaveErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'SaveError'
  }
}

export function requireSave(
  condition: unknown,
  code: SaveErrorCode,
  message: string,
): asserts condition {
  if (!condition) throw new SaveError(code, message)
}

export function locate(bytes: Uint8Array, pattern: readonly number[], start = 0): number {
  for (let p = bytes.indexOf(pattern[0]!, start); p >= 0; p = bytes.indexOf(pattern[0]!, p + 1)) {
    if (pattern.every((v, i) => bytes[p + i] === v)) return p
  }
  return -1
}
