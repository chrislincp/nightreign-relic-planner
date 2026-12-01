export const PRESET_LIMIT = 100
export const PRESET_NAME_LIMIT = 18

// Product input policy for new names. Native names are decoded independently.
export const PRESET_NAME_HINT = `预设名称限 1 至 ${PRESET_NAME_LIMIT} 个字符，可用半角英文字母、数字、连字符（-）、下划线（_），中间可用半角空格。`

/** A trailing space is valid while typing an internal word separator. */
export function fitsPresetNameInput(name: string) {
  return (
    typeof name === 'string' &&
    name.length <= PRESET_NAME_LIMIT &&
    !/[^A-Za-z0-9 _-]/.test(name) &&
    !name.startsWith(' ')
  )
}

export function presetNameError(name: string): string | null {
  if (!fitsPresetNameInput(name) || !name.length || name.endsWith(' ')) {
    return PRESET_NAME_HINT
  }
  return null
}
