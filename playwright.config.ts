import { defineConfig, devices } from '@playwright/test'

const explicitUrl = process.env.PLAYWRIGHT_BASE_URL
const localUrl = 'http://127.0.0.1:4173'
const smokeOnly =
  explicitUrl && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(explicitUrl).hostname)
const browser = process.env.PLAYWRIGHT_BROWSER ?? ''
const chromeChannels: Readonly<Record<string, string>> = {
  chrome: 'chrome',
  edge: 'msedge',
  'edge-dev': 'msedge-dev',
}

export default defineConfig({
  testDir: './tests/e2e',
  // Public smoke tests include the cold download from the production origin.
  timeout: smokeOnly ? 65_000 : 30_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  grep: smokeOnly ? /@production/ : undefined,
  use: {
    ...(browser === 'webkit' ? devices['Desktop Safari'] : devices['Desktop Chrome']),
    channel: chromeChannels[browser],
    baseURL: explicitUrl ?? localUrl,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: explicitUrl
    ? undefined
    : {
        command: 'pnpm preview --host 127.0.0.1 --port 4173 --strictPort',
        url: localUrl,
        reuseExistingServer: false,
      },
})
