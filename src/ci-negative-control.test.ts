import { expect, it } from 'vitest'

it('CI negative control blocks the release job', () => {
  expect('failed quality gate').toBe('passed quality gate')
})
