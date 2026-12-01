import { expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'

let harness: ViteDevServer
test.beforeAll(async () => {
  harness = await createServer({
    server: { host: '127.0.0.1', port: 4175, strictPort: true },
    clearScreen: false,
  })
  await harness.listen()
})
test.afterAll(async () => {
  await harness?.close()
})

test('fills all six slots and counts a verified effect family across ordinary and deep slots', async ({
  page,
}) => {
  await page.goto('http://127.0.0.1:4175/tests/ui-fixtures/deep-builder.html')
  await page.getByRole('button', { name: '深夜六槽', exact: true }).click()
  await expect(page.getByRole('button', { name: '深夜槽 3', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()
  await page.getByRole('button', { name: '添加目标词条', exact: true }).click()
  await page.getByLabel('目标范围', { exact: true }).selectOption('family')
  await page.getByLabel('词条同族', { exact: true }).selectOption('wylder-skill-charge')
  await expect(page.getByLabel('同族等级', { exact: true })).toHaveCount(0)
  await page.getByLabel('最少次数', { exact: true }).fill('1')
  await page.getByLabel('最多次数', { exact: true }).fill('1')
  await page.getByLabel('优先权重', { exact: true }).fill('5')
  await page.getByRole('button', { name: '开始求解', exact: true }).click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  const result = page.locator('article.result').first()
  await expect(result.getByText('评分 5', { exact: true })).toBeVisible()
  await result.getByText('评分明细', { exact: true }).click()
  await expect(result.getByText(/原始 2 · 有效 1/)).toBeVisible()
  await result.getByRole('button', { name: '应用方案', exact: true }).click()
  await expect(page.getByRole('button', { name: /^(普通|深夜)槽 \d$/ })).toHaveCount(6)
  await expect(page.getByRole('button', { name: '深夜槽 3', exact: true })).not.toContainText(
    '空槽位',
  )
  await page.getByRole('button', { name: '普通三槽', exact: true }).click()
  await expect(page.getByRole('button', { name: '普通三槽', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '深夜六槽', exact: true }).click()
  await expect(page.getByRole('button', { name: '深夜槽 3', exact: true })).not.toContainText(
    '空槽位',
  )
})
