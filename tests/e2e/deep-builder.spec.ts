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

test('joins matching effect versions and lists equipped relics by name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('http://127.0.0.1:4175/tests/ui-fixtures/deep-builder.html')
  const all = page.getByRole('button', { name: '全部遗物', exact: true })
  const summary = page.getByRole('region', { name: '词条汇总' })
  const slotHeadings = summary.getByRole('heading', { level: 3 })
  const equippedNames = [
    '安定的遗志',
    '普通遗物 #101',
    '普通遗物 #109',
    '深夜遗物 #30000',
    '深夜遗物 #30001',
    '深夜遗物 #30009',
  ]
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await expect(summary.getByText('尚未装备遗物。', { exact: true })).toBeVisible()
  await expect(slotHeadings).toHaveCount(0)
  await expect(page.getByRole('button', { name: /普通三槽|深夜六槽/ })).toHaveCount(0)
  const deep = page.getByRole('button', { name: '深夜槽 3', exact: true })
  await deep.click()
  await expect(summary.getByText('空槽位', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()
  const mode = page.getByRole('combobox', { name: '配装模式', exact: true })
  await expect(mode).toBeHidden()
  await page.getByText('高级设置', { exact: true }).click()
  await expect(mode).toHaveValue('deep')
  await page.getByText('高级设置', { exact: true }).click()

  const target = page.getByRole('group', { name: '目标 1', exact: true })
  const effect = target.getByRole('combobox', { name: '目标词条', exact: true })
  await expect(effect).toBeVisible()
  await expect(page.getByLabel('目标范围', { exact: true })).toHaveCount(0)
  await effect.fill('#11000')
  const skill = target.getByRole('option', { name: /#11000$/ })
  await expect(skill).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await skill.click()
  const addVersions = target.getByRole('button', { name: '加入同效果的其他版本', exact: true })
  await addVersions.press('Enter')
  await expect(effect).toBeFocused()
  await expect(target.getByRole('button', { name: /移除词条.*#11000/ })).toBeVisible()
  const removeDeep = target.getByRole('button', { name: /移除词条.*#7033200/ })
  await expect(removeDeep).toBeVisible()
  await expect(addVersions).toHaveCount(0)
  await removeDeep.click()
  await expect(addVersions).toBeVisible()
  await addVersions.click()

  const min = target.getByLabel('最少次数', { exact: true })
  await expect(min).toBeHidden()
  await target.getByText('目标高级设置', { exact: true }).click()
  await min.fill('1')
  await target.getByLabel('最多次数', { exact: true }).fill('1')
  await target.getByLabel('优先权重', { exact: true }).fill('5')
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  const result = page.locator('article.result').first()
  await expect(result.getByText('评分 5', { exact: true })).toBeVisible()
  const matches = result.getByRole('list', { name: '目标匹配', exact: true })
  await expect(matches).toContainText('已装备 2 次 · 生效 1 次')
  await expect(matches).toContainText('11000')
  await expect(matches).toContainText('7033200')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await result.getByText('评分明细', { exact: true }).click()
  await expect(result.getByText(/原始 2 · 有效 1/)).toBeVisible()
  await result.getByRole('button', { name: '应用方案', exact: true }).click()
  await expect(page.getByRole('button', { name: /^(普通|深夜)槽 \d$/ })).toHaveCount(6)
  await expect(deep).toContainText('深夜遗物 #30009')
  await expect(slotHeadings).toHaveText(equippedNames)
  await expect(summary.getByText('【追踪者】技艺的使用次数＋１', { exact: true })).toHaveCount(2)
  await deep.click()
  await expect(slotHeadings).toHaveText(['深夜遗物 #30009'])
  await expect(summary.getByText('提升物理攻击力＋３', { exact: true })).toBeVisible()
  await expect(summary.getByText(/生效规则待确认|叠加规则待确认/)).toHaveCount(0)
  await expect(summary.getByText('【追踪者】技艺的使用次数＋１', { exact: true })).toHaveCount(0)
  await all.click()
  await expect(slotHeadings).toHaveText(equippedNames)
  await expect(summary.getByText('【追踪者】技艺的使用次数＋１', { exact: true })).toHaveCount(2)
  await expect(deep).toContainText('深夜遗物 #30009')
})

test('matches either selected effect within one target and requires both target groups', async ({
  page,
}) => {
  await page.goto('http://127.0.0.1:4175/tests/ui-fixtures/deep-builder.html')
  await page.getByRole('button', { name: '深夜槽 3', exact: true }).click()
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()
  const addTarget = page.getByRole('button', { name: '添加目标词条', exact: true })
  const start = page.getByRole('button', { name: '生成方案', exact: true })
  const target = page.getByRole('group', { name: '目标 1', exact: true })
  const effect = target.getByRole('combobox', { name: '目标词条', exact: true })
  await effect.fill('物理 3')
  await target.getByRole('option', { name: /#6001400$/ }).click()
  await effect.fill('物理 4')
  await expect(target.getByRole('option', { name: /#6001401$/ })).toBeVisible()
  await effect.press('ArrowDown')
  await effect.press('Enter')
  const removePlus3 = target.getByRole('button', { name: /移除词条.*#6001400/ })
  const removePlus4 = target.getByRole('button', { name: /移除词条.*#6001401/ })
  await expect(removePlus3).toBeVisible()
  await expect(removePlus4).toBeVisible()
  await start.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  const results = page.locator('article.result')
  const plus3 = results.filter({ hasText: '深夜遗物 #30009' })
  const plus4 = results.filter({ hasText: '深夜遗物 #30010' })
  await expect(plus3).toHaveCount(4)
  await expect(plus4).toHaveCount(4)
  const plus3Matches = plus3.first().getByRole('list', { name: '目标匹配', exact: true })
  const plus4Matches = plus4.first().getByRole('list', { name: '目标匹配', exact: true })
  await expect(plus3Matches).toContainText('提升物理攻击力＋３')
  await expect(plus3Matches).not.toContainText('提升物理攻击力＋４')
  await expect(plus3Matches).toContainText('已装备 1 次 · 生效次数待确认')
  await expect(plus4Matches).toContainText('提升物理攻击力＋４')
  await expect(plus4Matches).not.toContainText('提升物理攻击力＋３')
  await expect(plus4Matches).toContainText('已装备 1 次 · 生效次数待确认')
  await plus3.first().getByText('评分明细', { exact: true }).click()
  await expect(plus3.first().locator('details li')).toContainText(
    '提升物理攻击力＋３ 或 提升物理攻击力＋４ · 原始 1',
  )

  await addTarget.click()
  const another = page.getByRole('group', { name: '目标 2', exact: true })
  await another.getByRole('combobox', { name: '目标词条', exact: true }).fill('强韧 1')
  await another.getByRole('option', { name: /#7001000$/ }).click()
  await start.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  await expect(plus3).toHaveCount(0)
  await expect(plus4).toHaveCount(4)
  await expect(plus4Matches.getByRole('listitem').filter({ hasText: '目标 2' })).toContainText(
    '强韧度＋１',
  )

  // Removing the only compatible option leaves two individually possible targets that conflict.
  await removePlus4.click()
  await expect(removePlus3).toBeVisible()
  await start.click()
  await expect(page.getByText('当前规则和范围内没有符合条件的方案')).toBeVisible()
})
