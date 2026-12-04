import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type Download, type Locator, type Page } from '@playwright/test'
import {
  FIXTURE_NAME,
  PRESET_NAME,
  plannerEffectsSave,
  plannerSave,
} from '../fixtures/planner-save'
import { selectDropdown } from './dropdown'
import { watchLocalFrontend } from './local-frontend'

const syntheticTitle = '合成深夜分享图'

async function navigate(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}

async function importFixture(page: Page, buffer: Buffer) {
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name: FIXTURE_NAME,
    mimeType: 'application/octet-stream',
    buffer,
  })
  await expect(page.getByText('存档导入成功。')).toBeVisible()
}

async function readPosterPng(download: Download) {
  expect(await download.failure()).toBeNull()
  expect(download.suggestedFilename()).toMatch(/\.png$/)
  const file = await download.path()
  expect(file).toBeTruthy()
  const bytes = await readFile(file!)
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  expect(bytes.toString('ascii', 12, 16)).toBe('IHDR')
  expect(bytes.toString('ascii', bytes.length - 8, bytes.length - 4)).toBe('IEND')
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  expect(width).toBe(1920)
  expect(height).toBeGreaterThan(0)
  return { bytes, height }
}

async function downloadPoster(page: Page, dialog: Locator) {
  const download = page.waitForEvent('download', { timeout: 10_000 })
  await dialog.getByRole('button', { name: '下载 PNG', exact: true }).click()
  return readPosterPng(await download)
}

async function previewPixels(dialog: Locator) {
  const pixels = await dialog
    .getByRole('img', { name: '分享图预览' })
    .evaluate((element: HTMLCanvasElement) => element.toDataURL())
  return createHash('sha256').update(pixels).digest('hex')
}

test('downloads an editable deep-night poster from the manual builder under deployment CSP', async ({
  page,
  context,
  baseURL,
}) => {
  const frontend = await watchLocalFrontend(context, baseURL!)
  const response = await page.goto('/')
  expect(response?.headers()['content-security-policy']).toBe(frontend.policy)
  await importFixture(page, plannerEffectsSave())
  await navigate(page, '预设管理')
  const nativePreset = page.getByRole('article').filter({ hasText: PRESET_NAME })
  await nativePreset.getByRole('button', { name: '载入配装', exact: true }).click()
  await expect(page.getByRole('button', { name: '深夜槽 3', exact: true })).toContainText(
    '深夜遗物 #30009',
  )
  await expect(page.getByRole('dialog', { name: '导出配装分享图' })).toHaveCount(0)
  await page.getByRole('button', { name: '分享图', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: '导出配装分享图' })
  const preview = dialog.getByRole('img', { name: '分享图预览' })
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAccessibleDescription(
    /深夜(?:遗物)? 6 槽.*负面：.*Regulation 1\.03\.5/,
  )
  await expect(preview).not.toHaveAccessibleDescription(/nightreign\.lincp94\.com/)
  const initialPng = await downloadPoster(page, dialog)
  const initialPixels = await previewPixels(dialog)
  await dialog.getByRole('textbox', { name: '自定义配装标题' }).fill(syntheticTitle)
  await expect.poll(() => previewPixels(dialog)).not.toBe(initialPixels)

  const titlePixels = await previewPixels(dialog)
  await dialog.getByRole('button', { name: '风格：夜潮星坛' }).click()
  await expect(dialog.getByRole('button', { name: '风格：古金典藏' })).toBeVisible()
  await expect.poll(() => previewPixels(dialog)).not.toBe(titlePixels)

  const withCurses = await previewPixels(dialog)
  const heightWithCurses = await preview.evaluate((canvas: HTMLCanvasElement) => canvas.height)
  await dialog.getByRole('checkbox', { name: '显示负面', exact: true }).uncheck()
  await expect(preview).not.toHaveAccessibleDescription(/负面：/)
  await expect.poll(() => previewPixels(dialog)).not.toBe(withCurses)
  expect(await preview.evaluate((canvas: HTMLCanvasElement) => canvas.height)).toBeLessThan(
    heightWithCurses,
  )

  const withoutUrl = await previewPixels(dialog)
  const urlToggle = dialog.getByRole('checkbox', { name: '附网址', exact: true })
  await expect(urlToggle).not.toBeChecked()
  await urlToggle.check()
  await expect(preview).toHaveAccessibleDescription(/nightreign\.lincp94\.com/)
  await expect.poll(() => previewPixels(dialog)).not.toBe(withoutUrl)

  const modifiedPng = await downloadPoster(page, dialog)
  expect(modifiedPng.bytes.equals(initialPng.bytes)).toBe(false)
  expect(modifiedPng.height).toBe(
    await preview.evaluate((canvas: HTMLCanvasElement) => canvas.height),
  )
  await frontend.assertPrivacy(page, [FIXTURE_NAME, PRESET_NAME, syntheticTitle])
})

test('downloads a three-slot optimizer poster offline at 390px under deployment CSP', async ({
  page,
  context,
  baseURL,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const frontend = await watchLocalFrontend(context, baseURL!)
  await context.addInitScript(() => {
    Object.defineProperty(window, 'ClipboardItem', { value: undefined })
  })
  const response = await page.goto('/')
  expect(response?.headers()['content-security-policy']).toBe(frontend.policy)
  await importFixture(page, plannerSave())
  await navigate(page, '智能配装')
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  await selectDropdown(page.getByRole('combobox', { name: '配装模式', exact: true }), '普通模式')
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  const result = page.getByRole('article').filter({
    has: page.getByRole('button', { name: '应用方案', exact: true }),
  })
  await expect(result.getByRole('list', { name: '配装遗物' }).locator(':scope > li')).toHaveCount(3)

  await context.setOffline(true)
  const offlineStart = frontend.requests.length
  await result.getByRole('button', { name: '分享图', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '导出配装分享图' })
  const preview = dialog.getByRole('img', { name: '分享图预览' })
  await expect(preview).toBeVisible()
  await expect(preview).toHaveAccessibleDescription(/普通(?:遗物)? 3 槽/)
  await expect(preview).not.toHaveAccessibleDescription(/深夜槽/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await dialog.getByRole('button', { name: '复制 PNG', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText('当前浏览器不支持复制 PNG，请下载图片。')
  await downloadPoster(page, dialog)
  expect(frontend.requests.slice(offlineStart)).toEqual([])
  await frontend.assertPrivacy(page, [FIXTURE_NAME, PRESET_NAME])
})
