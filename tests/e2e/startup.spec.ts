import { expect, test } from '@playwright/test'

test('shows a centered startup loader until the workbench is ready', async ({ page }) => {
  const viewport = { width: 390, height: 700 }
  await page.setViewportSize(viewport)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  let releaseModule!: () => void
  const module = new Promise<void>((resolve) => {
    releaseModule = resolve
  })
  await page.route(/\/(?:assets\/index-[^/]+\.js|src\/app\/main\.tsx)(?:\?.*)?$/, async (route) => {
    await module
    await route.continue()
  })

  const loader = page.getByRole('status', { name: '正在加载工作台', exact: true })
  const spinner = loader.locator('.startup-spinner')
  const workbench = page.getByRole('heading', { name: '存档工作台', exact: true })
  try {
    await page.goto('/', { waitUntil: 'commit' })
    await expect(loader).toBeVisible()
    await expect(loader).toHaveCSS('position', 'fixed')
    expect(await loader.boundingBox()).toEqual({ x: 0, y: 0, ...viewport })
    await expect(spinner).toBeVisible()
    const bounds = await spinner.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.x + bounds!.width / 2).toBeCloseTo(viewport.width / 2, 0)
    expect(bounds!.y + bounds!.height / 2).toBeCloseTo(viewport.height / 2, 0)
    await expect(spinner).toHaveCSS('animation-name', 'startup-spin')
    await expect(workbench).toHaveCount(0)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(spinner).toHaveCSS('animation-name', 'none')
    await expect(spinner).toBeVisible()
  } finally {
    releaseModule()
  }

  await expect(workbench).toBeVisible()
  await expect(loader).toHaveCount(0)
})
