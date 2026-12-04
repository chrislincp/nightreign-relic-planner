import { expect, test, type Locator } from '@playwright/test'
import { FIXTURE_NAME, plannerSave } from '../fixtures/planner-save'
import { openDropdown } from './dropdown'
import { watchLocalFrontend } from './local-frontend'

async function selectClue(control: Locator, label: RegExp) {
  const options = await openDropdown(control)
  await options.getByRole('option', { name: label }).click()
}

test('opens all three public reference tabs and resolves a known DLC clue chain', async ({
  page,
  context,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const frontend = await watchLocalFrontend(context, baseURL!)
  await page.goto('/')
  await page.getByRole('link', { name: '实战速查', exact: true }).click()
  await expect(page).toHaveURL(/\/reference$/)
  const tabs = page.getByRole('navigation', { name: '实战速查' })
  await expect(tabs.getByRole('link')).toHaveText(['夜王推理', 'Boss 弱点', '词条叠加'])
  await expect(tabs.getByRole('link', { name: '夜王推理' })).toHaveAttribute('aria-current', 'page')

  const candidates = page.getByRole('region', { name: '候选夜王' })
  await expect(candidates.getByRole('status')).toHaveText('命中 520 / 520 套模式')
  const filter = page.getByRole('region', { name: '深夜隐藏夜王推理' })
  const localEvent = filter.getByRole('combobox', { name: '局内特殊事件', exact: true })
  await expect(localEvent).toBeHidden()
  await filter.getByText('补充局内事件', { exact: true }).click()
  await expect(localEvent).toBeVisible()
  await filter.getByText('补充局内事件', { exact: true }).click()

  await selectClue(filter.getByRole('combobox', { name: '特异地形' }), /大空洞/)
  await selectClue(filter.getByRole('combobox', { name: '第一夜 Boss' }), /咒剑士与神兽战士/)
  await selectClue(filter.getByRole('combobox', { name: '第二夜 Boss' }), /蒙格/)
  await expect(candidates.getByRole('status')).toHaveText('命中 10 / 520 套模式')
  await filter.getByText('补充局内事件', { exact: true }).click()
  await selectClue(localEvent, /无预设事件.*1 套/)
  await expect(candidates.getByRole('status')).toHaveText('命中 1 / 520 套模式')
  const knownCandidate = candidates.getByRole('link', { name: /哈尔莫妮亚/ })
  await expect(knownCandidate).toContainText('100%')
  await knownCandidate.click()
  await expect(page).toHaveURL(/\/reference\?tab=boss&boss=/)
  await expect(tabs.getByRole('link', { name: 'Boss 弱点' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page.getByRole('heading', { name: /哈尔莫妮亚/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: /哈尔莫妮亚/ })).toBeVisible()
  await frontend.assertPrivacy(page)
})

test('deep-links to mobile stacking and distinguishes lookalike HP effects', async ({
  page,
  context,
  baseURL,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const frontend = await watchLocalFrontend(context, baseURL!)
  await page.goto('/reference?tab=stack')
  const tabs = page.getByRole('navigation', { name: '实战速查' })
  await expect(tabs.getByRole('link', { name: '词条叠加' })).toHaveAttribute('aria-current', 'page')
  const stacking = page.getByRole('region', { name: '词条叠加速查' })
  const search = stacking.getByRole('searchbox', { name: '搜索词条', exact: true })
  await search.fill('血量上限')
  const randomHp = stacking.locator('summary').filter({ hasText: '#6610400' })
  const fixedHp = stacking.locator('summary').filter({ hasText: '#7000090' })
  await expect(randomHp).toContainText('可叠加')
  await expect(fixedHp).toContainText('限 1')
  await randomHp.click()
  const expanded = stacking.locator('details[open]')
  await expect(expanded).toHaveCount(1)
  await expect(expanded).toContainText('深夜随机池')
  await expect(expanded.getByRole('listitem').filter({ hasText: '#7000090' })).toContainText(
    '夜王固定池',
  )
  await fixedHp.click()
  await expect(expanded).toHaveCount(1)
  await expect(expanded.getByRole('listitem').filter({ hasText: '#6610400' })).toContainText(
    '深夜随机池',
  )

  await stacking.getByRole('button', { name: '限 1', exact: true }).click()
  await expect(randomHp).toHaveCount(0)
  await expect(fixedHp).toBeVisible()
  await search.fill('＃７００００９０')
  await expect(stacking.locator('summary')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await frontend.assertPrivacy(page)
})

test('offers an import hint and carries boss weakness targets into the real optimizer', async ({
  page,
  context,
  baseURL,
}) => {
  const frontend = await watchLocalFrontend(context, baseURL!)
  await page.goto('/reference?tab=boss')
  const search = page.getByRole('searchbox', { name: '搜索 Boss' })
  await search.fill('三头犬')
  const detail = page.getByRole('region', { name: /格拉狄乌斯/ })
  await expect(detail.getByText(/Gladius/i)).toBeVisible()
  const cta = detail.getByRole('button', { name: '按弱点去智能配装', exact: true })
  await expect(detail.getByText(/先导入 .sl2 存档/)).toBeVisible()
  await cta.click()
  await expect(page.getByText(/先导入 .sl2 存档副本，即可使用推荐词条/)).toBeVisible()

  const nav = page.getByRole('navigation', { name: '主导航' })
  await nav.getByRole('button', { name: '工作台', exact: true }).click()
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name: FIXTURE_NAME,
    mimeType: 'application/octet-stream',
    buffer: plannerSave(),
  })
  await expect(page.getByText('存档导入成功。')).toBeVisible()
  await page.getByRole('link', { name: '实战速查', exact: true }).click()
  await page.getByRole('link', { name: 'Boss 弱点' }).click()
  await search.fill('三头犬')
  await cta.click()
  await expect(page).toHaveURL(/\/optimizer$/)
  await expect(page.getByText(/已从「.*格拉狄乌斯.*」图鉴带入推荐目标/)).toBeVisible()
  await expect(page.getByRole('button', { name: /移除词条 .*#7001800/ })).toBeVisible()
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  await frontend.assertPrivacy(page, [FIXTURE_NAME])
})
