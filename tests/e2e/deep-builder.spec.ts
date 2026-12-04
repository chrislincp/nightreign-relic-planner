import { expect, test, type Locator, type Page } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'
import { dropdownList, selectDropdown } from './dropdown'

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

function editConditions(page: Page) {
  return page.getByRole('tab', { name: '编辑条件', exact: true })
}

function targetTab(page: Page) {
  return page.getByRole('tab', { name: '目标词条', exact: true })
}

function matchedEffects(relics: Locator) {
  return relics
    .locator('.relic-effect')
    .filter({ has: relics.page().locator('.solution-effect-hit') })
}

test('joins matching effect versions and lists equipped relics by name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('http://127.0.0.1:4175/tests/ui-fixtures/deep-builder.html')
  // This fixture has an explicit unlock list containing only Wylder.
  const roster = page.getByRole('radiogroup', { name: '出击角色' })
  const scholar = roster.getByRole('radio', { name: '学者 未解锁', exact: true })
  const wylder = roster.getByRole('radio', { name: '追踪者', exact: true })
  await expect(roster.getByRole('radio')).toHaveCount(10)
  await expect(scholar).toBeEnabled()
  await scholar.press('Space')
  await expect(scholar).toBeChecked()
  await expect(page.getByRole('button', { name: '自动补齐', exact: true })).toBeDisabled()
  await wylder.press('Space')
  await expect(wylder).toBeChecked()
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
  const summaryTab = page.getByRole('tab', { name: /^词条汇总/ })
  await deep.click()
  await summaryTab.click()
  await expect(summary.getByText('空槽位', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()
  await expect(roster.getByRole('radio')).toHaveCount(10)
  await expect(scholar).toBeEnabled()
  await scholar.press('Space')
  await expect(scholar).toBeChecked()
  await expect(page.getByRole('button', { name: '生成方案', exact: true })).toBeDisabled()
  await wylder.press('Space')
  await expect(wylder).toBeChecked()

  const mode = page.getByRole('combobox', { name: '配装模式', exact: true })
  await expect(mode).toBeHidden()
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  await expect(mode).toHaveText('深夜模式')
  await expect(page.getByRole('spinbutton', { name: '搜索时间上限（秒）' })).toHaveValue('60')
  await targetTab(page).click()

  const target = page.getByRole('group', { name: '目标 1', exact: true })
  const effect = target.getByRole('combobox', { name: '目标词条', exact: true })
  await expect(effect).toBeVisible()
  await expect(page.getByLabel('目标范围', { exact: true })).toHaveCount(0)
  await effect.fill('#11000')
  const skill = (await dropdownList(effect)).getByRole('option', { name: /#11000$/ })
  await expect(skill).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await skill.click()
  const addVersions = target.getByRole('button', { name: '加入同效果的其他版本', exact: true })
  await addVersions.press('Enter')
  await expect(target.getByRole('button', { name: '目标高级设置', exact: true })).toBeFocused()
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
  const relics = result.getByRole('list', { name: '配装遗物', exact: true })
  await expect(relics.locator(':scope > li')).toHaveCount(6)
  const matches = matchedEffects(relics)
  await expect(matches).toHaveCount(2)
  await expect(matches.filter({ hasText: '11000' })).toContainText('技艺的使用次数')
  await expect(matches.filter({ hasText: '7033200' })).toContainText('技艺的使用次数')
  await expect(result.getByText('命中词条与遗物', { exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await result.getByText('评分明细', { exact: true }).click()
  await expect(result.getByText(/^评分 5 ·/)).toBeVisible()
  await expect(result.getByText(/原始 2 · 有效 1/)).toBeVisible()
  await result.getByRole('button', { name: '应用方案', exact: true }).click()
  await expect(page.getByRole('button', { name: /^(普通|深夜)槽 \d$/ })).toHaveCount(6)
  await expect(deep).toContainText('深夜遗物 #30009')
  await expect(slotHeadings).toHaveText(equippedNames)
  await expect(summary.getByText('【追踪者】技艺的使用次数＋１', { exact: true })).toHaveCount(2)
  await deep.click()
  await summaryTab.click()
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
  await (await dropdownList(effect)).getByRole('option', { name: /#6001400$/ }).click()
  await target.getByRole('button', { name: '+ 备选', exact: true }).click()
  await effect.fill('物理 4')
  await expect(
    (await dropdownList(effect)).getByRole('option', { name: /#6001401$/ }),
  ).toBeVisible()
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
  await expect(plus3).toHaveCount(1)
  await expect(plus4).toHaveCount(1)
  await page.getByRole('button', { name: '全部展开', exact: true }).click()
  const plus3Matches = matchedEffects(plus3.first())
  const plus4Matches = matchedEffects(plus4.first())
  await expect(plus3Matches).toHaveCount(1)
  await expect(plus3Matches).toContainText('提升物理攻击力＋３')
  await expect(plus4Matches).toHaveCount(1)
  await expect(plus4Matches).toContainText('提升物理攻击力＋４')
  const unrelated = plus4.first().locator('.relic-effect').filter({ hasText: '强韧度＋１' })
  await expect(unrelated).toBeVisible()
  await expect(unrelated.locator('.solution-effect-hit')).toHaveCount(0)
  await plus3.first().getByText('评分明细', { exact: true }).click()
  await expect(
    plus3.first().locator('details').filter({ hasText: '评分明细' }).locator('li'),
  ).toContainText('提升物理攻击力＋３ 或 提升物理攻击力＋４ · 原始 1')

  await addTarget.click()
  const another = page.getByRole('group', { name: '目标 2', exact: true })
  const anotherEffect = another.getByRole('combobox', { name: '目标词条', exact: true })
  await anotherEffect.fill('强韧 1')
  await (await dropdownList(anotherEffect)).getByRole('option', { name: /#7001000$/ }).click()
  await start.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  await expect(plus3).toHaveCount(0)
  await expect(plus4).toHaveCount(1)
  await expect(plus4Matches).toHaveCount(2)
  await expect(plus4Matches.filter({ hasText: '强韧度＋１' })).toBeVisible()

  // Removing the only compatible option leaves two individually possible targets that conflict.
  await removePlus4.click()
  await expect(removePlus3).toBeVisible()
  await expect(results).toHaveCount(0)
  await start.click()
  await expect(page.getByText('当前规则和范围内没有符合条件的方案')).toBeVisible()
  await expect(results).toHaveCount(0)

  // Edit the same request again after a completed no-solution search.
  await target.getByRole('button', { name: '+ 备选', exact: true }).click()
  await effect.fill('#6001401')
  await (await dropdownList(effect)).getByRole('option', { name: /#6001401$/ }).click()
  await start.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  await expect(plus3).toHaveCount(0)
  await expect(plus4).toHaveCount(1)
})

test('changes the top build when switching from target coverage to occurrences', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('http://127.0.0.1:4175/tests/ui-fixtures/deep-builder.html?scenario=strategy')
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()

  const ids = [6090000, 6001400, 6610400, 7001000, 7060200]
  const fifth = page.getByRole('group', { name: '目标 5', exact: true })
  for (const [index, id] of ids.entries()) {
    if (index > 0) await page.getByRole('button', { name: '添加目标词条', exact: true }).click()
    const target = page.getByRole('group', { name: '目标 ' + (index + 1), exact: true })
    const effect = target.getByRole('combobox', { name: '目标词条', exact: true })
    await effect.fill('#' + id)
    await (
      await dropdownList(effect)
    )
      .getByRole('option', { name: new RegExp('#' + id + '$') })
      .click()
    await target.getByText('目标高级设置', { exact: true }).click()
    await selectDropdown(target.getByRole('combobox', { name: '次数口径' }), '原始出现次数')
  }
  const minimum = fifth.getByRole('spinbutton', { name: '最少次数' })
  await minimum.fill('')
  await fifth.getByRole('spinbutton', { name: '优先权重' }).fill('1')

  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  const strategy = page.getByRole('combobox', { name: '匹配策略', exact: true })
  const results = page.locator('article.result')
  const first = results.first()
  const start = page.getByRole('button', { name: '生成方案', exact: true })
  const finished = page.getByText('搜索完成', { exact: true })
  await expect(strategy).toHaveText('覆盖优先（默认）')
  await start.click()
  await expect(finished).toBeVisible()
  await expect(first).toContainText('覆盖 5 / 5 组')
  await expect(first).toContainText('目标词条出现 7 次')
  await expect(first).toContainText('深夜遗物 #30010')

  await editConditions(page).click()
  await selectDropdown(strategy, '数量优先')
  await page.getByRole('tab', { name: /^查看方案/ }).click()
  await expect(results).toHaveCount(0)
  await editConditions(page).click()
  await start.click()
  await expect(finished).toBeVisible()
  await expect(first).toContainText('覆盖 4 / 5 组')
  await expect(first).toContainText('目标词条出现 8 次')
  await expect(first).toContainText('深夜遗物 #30009')
  await expect(page.getByText('按目标词条出现次数排序', { exact: false })).toBeVisible()

  await editConditions(page).click()
  await targetTab(page).click()
  await minimum.fill('1')
  await start.click()
  await expect(finished).toBeVisible()
  await expect(first).toContainText('覆盖 5 / 5 组')
  await expect(first).toContainText('深夜遗物 #30010')
  await expect(results.filter({ hasText: '深夜遗物 #30009' })).toHaveCount(0)

  await editConditions(page).click()
  await targetTab(page).click()
  await minimum.fill('')
  await page.getByRole('group', { name: '目标 1', exact: true }).getByLabel('最多次数').fill('2')
  await start.click()
  await expect(finished).toBeVisible()
  await expect(first).toContainText('目标词条出现 7 次')
  await expect(results.filter({ hasText: '深夜遗物 #30009' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('defaults to ordinary slots when deep slots are locked and retries after a Worker timeout', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const postMessage = Worker.prototype.postMessage
    let forceDeadline = true
    Worker.prototype.postMessage = function (message, transfer) {
      if (forceDeadline && message?.type === 'solve') {
        // Run the real compiled solver with a deterministic deadline shorter than its first step.
        forceDeadline = false
        message = { ...message, input: { ...message.input, budgetMs: 0.000001 } }
      }
      Reflect.apply(postMessage, this, transfer === undefined ? [message] : [message, transfer])
    }
  })
  await page.goto('http://127.0.0.1:4175/tests/ui-fixtures/deep-builder.html?scenario=locked-depth')
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '配装模式', exact: true })).toHaveText('普通模式')
  await expect(page.getByRole('spinbutton', { name: '搜索时间上限（秒）' })).toHaveValue('60')
  await targetTab(page).click()
  const target = page.getByRole('group', { name: '目标 1', exact: true })
  const search = target.getByRole('combobox', { name: '目标词条', exact: true })
  const generate = page.getByRole('button', { name: '生成方案', exact: true })
  const results = page.locator('article.result')

  await search.fill('#11000')
  await (await dropdownList(search)).getByRole('option', { name: /#11000$/ }).click()
  await generate.click()
  await expect(page.getByRole('status')).toHaveText('已到达搜索时间上限')
  await expect(page.getByText('搜索结束前尚未找到可行方案。', { exact: true })).toBeVisible()
  await expect(page.getByText('查看未找到方案的原因', { exact: true })).toHaveCount(0)
  await expect(results).toHaveCount(0)
  await expect(target.getByRole('button', { name: /移除词条.*#11000/ })).toBeVisible()

  await generate.click()
  await expect(page.getByRole('status')).toHaveText('搜索完成')
  await expect(
    results.first().getByRole('list', { name: '配装遗物' }).locator(':scope > li'),
  ).toHaveCount(3)
})

test('ranks the most concentrated four-target build first and keeps each hard limit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('http://127.0.0.1:4175/tests/ui-fixtures/deep-builder.html?scenario=coverage')
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()

  const switchToDeep = page.getByRole('button', { name: '切换到深夜六槽', exact: true })
  await expect(switchToDeep).toBeHidden()
  const conditionsHeading = page.getByRole('heading', { name: '配装条件', exact: true })
  const resultsHeading = page.getByRole('heading', { name: '求解结果', exact: true })
  const viewResults = page.getByRole('tab', { name: /^查看方案/ })
  const edit = editConditions(page)
  await expect(edit).toHaveAttribute('aria-selected', 'true')
  await expect(conditionsHeading).toBeVisible()
  await expect(resultsHeading).toBeHidden()
  await viewResults.click()
  await expect(viewResults).toHaveAttribute('aria-selected', 'true')
  await expect(conditionsHeading).toBeHidden()
  await expect(resultsHeading).toBeVisible()
  await edit.click()
  await expect(conditionsHeading).toBeVisible()

  const advanced = page.getByRole('tab', { name: '高级设置', exact: true })
  const mode = page.getByRole('combobox', { name: '配装模式', exact: true })
  await advanced.click()
  await expect(mode).toHaveText('深夜模式')
  await selectDropdown(mode, '普通模式')
  const scenario = page.getByRole('combobox', { name: '已击败黑夜入侵者', exact: true })
  await expect(scenario).toHaveCount(0)
  await expect(page.getByText('night-invader-defeated', { exact: true })).toHaveCount(0)
  await targetTab(page).click()

  for (const [index, ids] of [
    [7090000, 6090000],
    [6001400, 6001401],
    [7060200],
    [6610400],
  ].entries()) {
    const target = page.getByRole('group', { name: '目标 ' + (index + 1), exact: true })
    const input = target.getByRole('combobox', { name: '目标词条', exact: true })
    if (index > 0) {
      await page.getByRole('button', { name: '添加目标词条', exact: true }).click()
      await expect(input).toBeFocused()
    }
    for (const [idIndex, id] of ids.entries()) {
      if (idIndex === 1) {
        await target.getByRole('button', { name: '+ 备选', exact: true }).click()
      }
      await input.fill('#' + id)
      await (
        await dropdownList(input)
      )
        .getByRole('option', { name: new RegExp('#' + id + '$') })
        .click()
    }
    if (index === 0) {
      await expect(switchToDeep).toBeVisible()
      await switchToDeep.click()
      await expect(switchToDeep).toBeHidden()
      await expect(target.getByRole('button', { name: /移除词条.*#7090000/ })).toBeVisible()
      await expect(target.getByRole('button', { name: /移除词条.*#6090000/ })).toBeVisible()
      await advanced.click()
      await expect(mode).toHaveText('深夜模式')
      await targetTab(page).click()
    }
    if (index === 2) {
      await target.getByText('目标高级设置', { exact: true }).click()
      const basis = target.getByRole('combobox', { name: '次数口径' })
      await expect(basis).toHaveText('原始出现次数')
      await advanced.click()
      await expect(scenario).toHaveCount(0)
      await targetTab(page).click()
      await selectDropdown(basis, '已验证有效次数')
      await advanced.click()
      await expect(scenario).toBeVisible()
      await selectDropdown(scenario, '未触发')
      await targetTab(page).click()
      const exclude = target.getByRole('checkbox', { name: '排除任何出现' })
      await exclude.check()
      await advanced.click()
      await expect(scenario).toHaveCount(0)
      await targetTab(page).click()
      await exclude.uncheck()
      await selectDropdown(basis, '原始出现次数')
      await advanced.click()
      await expect(scenario).toHaveCount(0)
      await targetTab(page).click()
      await target.getByRole('spinbutton', { name: '最多次数' }).fill('1')
    }
  }

  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  await expect(viewResults).toHaveAccessibleName(/^查看方案（\d+）$/)
  await expect(viewResults).toHaveAttribute('aria-selected', 'true')
  await expect(conditionsHeading).toBeHidden()
  await expect(resultsHeading).toBeVisible()
  await expect(page.getByText('按单件命中的目标组数排序', { exact: false })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  const results = page.locator('article.result')
  const concentrated = results.filter({ hasText: '单件最高命中 3 组' })
  const spread = results.filter({ hasText: '单件最高命中 2 组' })
  await expect(concentrated.first()).toBeVisible()
  await expect(spread.first()).toBeVisible()
  await expect(results.first()).toContainText('单件最高命中 3 组')
  await expect(results.last()).toContainText('单件最高命中 2 组')
  await expect(results.filter({ hasText: '深夜遗物 #30011' })).toHaveCount(0)
  const first = results.first()
  const equip = first.getByRole('list', { name: '配装遗物' })
  await expect(equip.locator(':scope > li')).toHaveCount(6)
  const bestRelic = equip.locator(':scope > li').filter({ hasText: '深夜遗物 #30009' })
  await expect(bestRelic).toContainText('命中 3 组')
  const hits = matchedEffects(bestRelic)
  await expect(hits).toHaveCount(3)
  await expect(hits.locator('.solution-effect-hit')).toHaveText([
    '命中目标 1',
    '命中目标 2',
    '命中目标 4',
  ])
  for (const effect of ['提升物理攻击力＋４', '提升血量上限', '打倒敌人时，能累积绝招量表＋１']) {
    await expect(hits.filter({ hasText: effect })).toBeVisible()
  }
  const curse = bestRelic.locator('.relic-effect[data-polarity="negative"]')
  await expect(curse).toContainText('持续减少血量')
  await expect(curse.locator('.solution-effect-hit')).toHaveCount(0)
  await expect(first.getByText('命中词条与遗物', { exact: true })).toHaveCount(0)
  await first.getByText('评分明细', { exact: true }).click()
  await expect(first.getByText(/每次打倒黑夜入侵者.*原始 1 · 有效 0–1/)).toBeVisible()

  await first.getByRole('button', { name: '应用方案', exact: true }).click()
  const summary = page.getByRole('region', { name: '词条汇总' })
  const equippedRelic = summary.getByRole('heading', { name: '深夜遗物 #30009', exact: true })
  const headingRow = equippedRelic.locator('..')
  const relicGroup = headingRow.locator('..')
  await expect(headingRow).toContainText('蓝色')
  await expect(headingRow.locator('.relic-swatch')).toHaveAttribute('data-color', 'blue')
  await expect(headingRow.locator('.relic-swatch')).toHaveCSS(
    'border-top-color',
    'rgb(82, 144, 235)',
  )
  await expect(relicGroup.locator('[data-polarity="positive"]')).toHaveCount(3)
  await expect(relicGroup.locator('[data-polarity="negative"]')).toContainText('持续减少血量')
  await expect(summary.locator('.relic-effect-meta')).toHaveCount(0)
  await expect(
    summary.getByText(/night-invader-defeated|触发条件|整套原始|已验证生效/),
  ).toHaveCount(0)
})

test('marks a required curse as a match and keeps an avoidance-only effect unmarked', async ({
  page,
}) => {
  await page.goto('http://127.0.0.1:4175/tests/ui-fixtures/deep-builder.html?scenario=coverage')
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()
  const firstTarget = page.getByRole('group', { name: '目标 1', exact: true })
  await firstTarget.getByText('目标高级设置', { exact: true }).click()
  await selectDropdown(firstTarget.getByRole('combobox', { name: '词条类别' }), '负面')
  const curseInput = firstTarget.getByRole('combobox', { name: '目标词条' })
  await curseInput.fill('持续减少血量')
  await (await dropdownList(curseInput)).getByRole('option', { name: /#6850500$/ }).click()
  await selectDropdown(firstTarget.getByRole('combobox', { name: '次数口径' }), '原始出现次数')

  await page.getByRole('button', { name: '添加目标词条', exact: true }).click()
  const secondTarget = page.getByRole('group', { name: '目标 2', exact: true })
  const effectInput = secondTarget.getByRole('combobox', { name: '目标词条' })
  await effectInput.fill('物理 +4')
  await (await dropdownList(effectInput)).getByRole('option', { name: /#6001401$/ }).click()
  await secondTarget.getByText('目标高级设置', { exact: true }).click()
  await secondTarget.getByLabel('最少次数', { exact: true }).fill('')
  await secondTarget.getByLabel('避免权重', { exact: true }).fill('3')
  await selectDropdown(secondTarget.getByRole('combobox', { name: '次数口径' }), '原始出现次数')

  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('搜索完成')
  const firstResult = page.locator('article.result').first()
  const item = firstResult
    .getByRole('list', { name: '配装遗物', exact: true })
    .locator(':scope > li')
    .filter({ hasText: '深夜遗物 #30009' })
  const negative = matchedEffects(item)
  await expect(negative).toHaveAttribute('data-polarity', 'negative')
  await expect(negative.locator('.relic-effect-text')).toHaveText('持续减少血量')
  await expect(negative.locator('.solution-effect-hit')).toHaveText('命中目标 1')
  await expect(negative).toHaveCSS('background-color', 'rgb(35, 51, 84)')

  const avoided = item.locator('.relic-effect').filter({ hasText: '提升物理攻击力＋４' })
  await expect(avoided).toBeVisible()
  await expect(avoided).toHaveAttribute('data-polarity', 'positive')
  await expect(avoided.locator('.solution-effect-hit')).toHaveCount(0)
  await expect(avoided).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await firstResult.getByText('评分明细', { exact: true }).click()
  const penalty = firstResult.locator('details li').filter({ hasText: /提升物理攻击力＋４/ })
  await expect(penalty).toContainText(/原始 1/)
  await expect(penalty).toContainText(/−\s*3/)
})
