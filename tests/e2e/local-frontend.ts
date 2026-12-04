import { readFile } from 'node:fs/promises'
import { expect, type BrowserContext, type Page } from '@playwright/test'

interface CspWindow extends Window {
  frontendCspViolations?: string[]
}

export async function watchLocalFrontend(context: BrowserContext, baseURL: string) {
  const origin = new URL(baseURL).origin
  const nginx = await readFile(new URL('../../deploy/nginx-site.conf', import.meta.url), 'utf8')
  const policy = nginx.match(/add_header Content-Security-Policy "([^"]+)" always;/)?.[1]
  if (!policy) throw new Error('The deployment Content Security Policy was not found')

  const requests: { url: string; method: string; body: string | null }[] = []
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) {
      requests.push({ url: request.url(), method: request.method(), body: request.postData() })
    }
  })
  await context.route(/^https?:/, async (route) => {
    const request = route.request()
    if (new URL(request.url()).origin !== origin) {
      await route.abort()
      return
    }
    if (!request.isNavigationRequest()) {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const headers = response.headers()
    await route.fulfill({
      response,
      headers: {
        ...headers,
        'content-security-policy': headers['content-security-policy'] ?? policy,
      },
    })
  })
  await context.addInitScript(() => {
    const violations: string[] = []
    const browserWindow: CspWindow = window
    browserWindow.frontendCspViolations = violations
    window.addEventListener('securitypolicyviolation', (event) =>
      violations.push(`${event.violatedDirective} ${event.blockedURI}`),
    )
  })

  return {
    policy,
    requests,
    async assertPrivacy(page: Page, privateValues: readonly string[] = []) {
      expect(await page.evaluate(() => (window as CspWindow).frontendCspViolations)).toEqual([])
      for (const { url, method, body } of requests) {
        const parsed = new URL(url)
        expect(parsed.origin, 'Unexpected request origin').toBe(origin)
        expect(parsed.pathname).toMatch(/^\/(?:assets\/[^/]+|favicon\.[^.]+|reference)?$/)
        expect(parsed.search).toMatch(/^$|^\?tab=(?:predict|stack|boss(?:&boss=[\w-]+)?)$/)
        expect(method).toBe('GET')
        expect(body).toBeNull()
        for (const value of privateValues) expect(decodeURIComponent(url)).not.toContain(value)
      }
    },
  }
}
