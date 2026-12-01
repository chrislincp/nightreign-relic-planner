import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'
import base from '../../playwright.config'

const executablePath = process.env.EDGE_STABLE_BINARY
const baseURL = process.env.PLAYWRIGHT_BASE_URL
if (!executablePath || !baseURL || new URL(baseURL).hostname !== '127.0.0.1') {
  throw new Error('Provide the signed Edge binary path and an explicit loopback test URL')
}

export default defineConfig({
  ...base,
  testDir: fileURLToPath(new URL('../e2e', import.meta.url)),
  use: {
    ...base.use,
    browserName: 'chromium',
    channel: undefined,
    launchOptions: { executablePath },
  },
})
