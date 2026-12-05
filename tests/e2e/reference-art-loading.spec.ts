import { errors, expect, test, type Locator, type Page, type Request } from '@playwright/test'
import { FIXTURE_NAME, plannerSave } from '../fixtures/planner-save'

const portraitBundle = /\/assets\/(nightlord|boss)-portraits-[\w-]+\.js$/
type PortraitKind = 'nightlord' | 'boss'

function portraitKind(request: Request) {
  return new URL(request.url()).pathname.match(portraitBundle)?.[1]
}

function watchPortraitRequests(page: Page) {
  const requests: { kind: string; url: string }[] = []
  page.on('request', (request) => {
    const kind = portraitKind(request)
    if (kind) requests.push({ kind, url: request.url() })
  })

  return async (expected: readonly PortraitKind[], checkpoint: string) => {
    // Observe late requests from effects or preloads even after the view becomes visible.
    await page
      .waitForEvent('request', { predicate: (request) => !!portraitKind(request), timeout: 500 })
      .catch((error: unknown) => {
        if (!(error instanceof errors.TimeoutError)) throw error
      })
    expect(
      requests.map(({ kind }) => kind),
      `${checkpoint}\n${requests.map(({ url }) => url).join('\n')}`,
    ).toEqual(expected)
  }
}

async function expectDecodedPortrait(portrait: Locator) {
  await expect(portrait).toBeVisible()
  const decoded = await portrait.evaluate(async (image: HTMLImageElement) => {
    await image.decode()
    return image.naturalWidth > 0 && image.naturalHeight > 0
  })
  expect(decoded).toBe(true)
}

test('does not request reference portrait bundles on a cold visit to the optimizer', async ({
  page,
}) => {
  const expectPortraitRequests = watchPortraitRequests(page)
  await page.goto('/optimizer')
  await expect(page.getByRole('heading', { name: '智能配装', exact: true })).toBeVisible()
  await expectPortraitRequests([], 'Cold visit to /optimizer')
})

test('requests each reference portrait bundle only when its guide view is first opened', async ({
  page,
}) => {
  const expectPortraitRequests = watchPortraitRequests(page)
  const main = page.getByRole('navigation', { name: '主导航' })
  const guide = main.getByRole('button', { name: '资料图鉴', exact: true })
  const tabs = page.getByRole('navigation', { name: '资料图鉴' })
  const predictor = tabs.getByRole('link', { name: '夜王推理', exact: true })
  const bosses = tabs.getByRole('link', { name: 'Boss 弱点', exact: true })
  const candidates = page.getByRole('region', { name: '候选夜王' })
  const nightlordPortrait = candidates.getByRole('link', { name: /格拉狄乌斯/ }).locator('img[src]')
  const bossPortrait = page
    .getByRole('region', { name: '铃珠猎人', exact: true })
    .locator('img[src]')
  const bossSearch = page.getByRole('searchbox', { name: '搜索 Boss', exact: true })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: '存档工作台', exact: true })).toBeVisible()
  await expectPortraitRequests([], 'Cold visit to the workbench')

  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name: FIXTURE_NAME,
    mimeType: 'application/octet-stream',
    buffer: plannerSave(),
  })
  await expect(page.getByText('存档导入成功。')).toBeVisible()
  await expectPortraitRequests([], 'After initializing the planner with a synthetic save')

  await guide.click()
  await expect(predictor).toHaveAttribute('aria-current', 'page')
  await expectDecodedPortrait(nightlordPortrait)
  await expectPortraitRequests(['nightlord'], 'After opening the predictor')

  const stacking = tabs.getByRole('link', { name: '词条叠加', exact: true })
  await stacking.click()
  await expect(stacking).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: '词条叠加速查' })).toBeVisible()
  await expectPortraitRequests(['nightlord'], 'After opening the stacking guide')

  await main.getByRole('button', { name: '智能配装', exact: true }).click()
  await expect(page.getByRole('button', { name: '生成方案', exact: true })).toBeVisible()
  await expectPortraitRequests(['nightlord'], 'After leaving the guide for the optimizer')
  await guide.click()
  await expect(predictor).toHaveAttribute('aria-current', 'page')
  await expectDecodedPortrait(nightlordPortrait)
  await bosses.hover()
  await expectPortraitRequests(
    ['nightlord'],
    'After returning to the predictor and hovering Boss, before opening it',
  )

  const [bossBundle] = await Promise.all([
    page.waitForResponse((response) => portraitKind(response.request()) === 'boss', {
      timeout: 10_000,
    }),
    bosses.click(),
  ])
  expect(bossBundle.ok(), bossBundle.url()).toBe(true)
  await expect(bosses).toHaveAttribute('aria-current', 'page')
  await bossSearch.fill('铃珠猎人')
  await expectDecodedPortrait(bossPortrait)
  await expectPortraitRequests(
    ['nightlord', 'boss'],
    'After opening Boss and decoding its portrait',
  )

  await predictor.click()
  await expectDecodedPortrait(nightlordPortrait)
  await bosses.click()
  await bossSearch.fill('铃珠猎人')
  await expectDecodedPortrait(bossPortrait)
  await expectPortraitRequests(['nightlord', 'boss'], 'After switching back and forth again')
})
