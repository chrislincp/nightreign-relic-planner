import { expect, it } from 'vitest'
import { PRESET_LIMIT, PRESET_NAME_HINT, PRESET_NAME_LIMIT, presetNameError } from './preset-limits'

it('accepts the product subset including internal ASCII spaces and an 18-character name', () => {
  expect(PRESET_LIMIT).toBe(100)
  expect(PRESET_NAME_LIMIT).toBe(18)
  for (const name of ['a', '-_', 'Boss  Run_2-A', 'A1234567890123456z']) {
    expect(presetNameError(name)).toBeNull()
  }
})

it('rejects invalid input as supplied, including trailing line breaks and full-width characters', () => {
  for (const name of [
    '',
    ' ',
    ' Run',
    'Run ',
    'A'.repeat(19),
    'A\tB',
    'Run\n',
    'A\0B',
    'A\u00a0B',
    'A/B',
    '旧名',
    'Ａ',
    '１２',
    '😀',
    null,
    undefined,
    123,
  ]) {
    expect(presetNameError(name as string)).toBe(PRESET_NAME_HINT)
  }
})
