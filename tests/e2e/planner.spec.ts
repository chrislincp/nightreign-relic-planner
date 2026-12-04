import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'
import chineseLabels from '../../data/effect-labels-1.03.5.zh-CN.json' with { type: 'json' }
import englishLabels from '../../data/relic-effect-labels-1.03.5.json' with { type: 'json' }
import { parseEffectLabelCatalog } from '../../src/domain/effect/catalog-schema'
import type { SolveInput, SolverResponse } from '../../src/domain/solver'
import {
  FIXTURE_NAME,
  GUARDIAN_PRESET_NAME,
  PRESET_NAME,
  WYLDER_SECOND_PRESET_NAME,
  plannerBalancersSave,
  plannerEffectsSave,
  plannerPresetsSave,
  plannerRevenantVesselSave,
  plannerSave,
  plannerVesselEvidenceSave,
} from '../fixtures/planner-save'
import { dropdownList, openDropdown, selectDropdown } from './dropdown'

const fixture = plannerSave()
const LOCAL_PRESET_NAME = '合成离线预设'
const TEMPLATE_NAME = '不含测试诅咒'
const portraits = [
  ['追踪者', 'wylder'],
  ['守护者', 'guardian'],
  ['铁之眼', 'ironeye'],
  ['女爵', 'duchess'],
  ['无赖', 'raider'],
  ['复仇者', 'revenant'],
  ['隐士', 'recluse'],
  ['执行者', 'executor'],
  ['学者', 'scholar'],
  ['送葬者', 'undertaker'],
]

interface WorkerTestWindow extends Window {
  duplicateSolverWorker?: Worker
  releasePlannerSearch?: () => void
}

async function navigate(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}

function heroRadio(page: Page, name: string | RegExp) {
  return page
    .getByRole('radiogroup', { name: '出击角色' })
    .getByRole('radio', { name, exact: true })
}

function heroChoice(page: Page, name: string | RegExp) {
  return page.locator('label').filter({ has: page.getByRole('radio', { name, exact: true }) })
}

async function expectPortrait(card: Locator, name: string, asset: Buffer) {
  const image = card.locator('img')
  await expect(image).toHaveAttribute('alt', '')
  const { source, width, height } = await image.evaluate(async (element: HTMLImageElement) => {
    await element.decode()
    return {
      source: element.currentSrc,
      width: element.naturalWidth,
      height: element.naturalHeight,
    }
  })
  expect(width, name).toBeGreaterThan(0)
  expect(height, name).toBeGreaterThan(0)
  expect(source.startsWith('data:image/webp;base64,'), name).toBe(true)
  const imageBytes = Buffer.from(source.slice(source.indexOf(',') + 1), 'base64')
  expect(imageBytes.equals(asset), name).toBe(true)
}

function watchRequests(context: BrowserContext) {
  const requests: { url: string; method: string; body: string | null }[] = []
  context.on('request', (request) =>
    requests.push({ url: request.url(), method: request.method(), body: request.postData() }),
  )
  return requests
}

function assertStaticOnly(requests: ReturnType<typeof watchRequests>, baseUrl: string) {
  const origin = new URL(baseUrl).origin
  for (const { url, method, body } of requests) {
    const parsed = new URL(url)
    // Edge's built-in download panel emits local edge:// UI requests.
    if (
      parsed.protocol === 'edge:' &&
      ['downloads-hub', 'resources', 'fileicon'].includes(parsed.hostname)
    )
      continue
    expect(parsed.origin, 'Unexpected request protocol ' + parsed.protocol).toBe(origin)
    expect(parsed.search).toBe('')
    if (parsed.protocol !== 'blob:') {
      expect(parsed.pathname).toMatch(/^\/(?:assets\/[^/]+|favicon\.[^.]+)?$/)
    }
    expect(method).toBe('GET')
    expect(body).toBeNull()
    for (const privateValue of [
      FIXTURE_NAME,
      LOCAL_PRESET_NAME,
      TEMPLATE_NAME,
      '90123',
      PRESET_NAME,
    ]) {
      expect(decodeURIComponent(url)).not.toContain(privateValue)
    }
  }
}

async function selectFile(page: Page, buffer = fixture, name = FIXTURE_NAME) {
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer,
  })
}

async function importFixture(page: Page, buffer = fixture) {
  await selectFile(page, buffer)
  await expect(page.getByRole('heading', { name: '导入结果' })).toBeVisible()
  await expect(page.getByText('存档导入成功。')).toBeVisible()
}

function inventoryEffectInput(page: Page, label: string) {
  return page.getByLabel(label, { exact: true }).and(page.locator('input'))
}

async function enterInventoryEffectIds(page: Page, label: string, ids: string) {
  const input = inventoryEffectInput(page, label)
  await input.scrollIntoViewIfNeeded()
  await input.fill(ids)
  await input.press('Enter')
}

async function selectInventoryEffect(page: Page, label: string, query: string, id: number) {
  const input = inventoryEffectInput(page, label)
  await input.scrollIntoViewIfNeeded()
  await input.fill(query)
  const menu = await dropdownList(input)
  await menu.getByRole('option', { name: new RegExp(`#${id}$`) }).click()
  await expect(page.getByRole('list', { name: label + '已选词条', exact: true })).toContainText(
    chineseLabels[String(id) as keyof typeof chineseLabels],
  )
}

async function applyBasicSolution(page: Page) {
  await navigate(page, '智能配装')
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await page.getByRole('button', { name: '应用方案', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: '手动配装' })).toBeVisible()
}

async function downloadOriginal(page: Page, buttonName: string, original = fixture) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.getByRole('button', { name: buttonName, exact: true }).click(),
  ])
  const path = await download.path()
  expect(path).toBeTruthy()
  const bytes = await readFile(path!)
  expect(bytes).toEqual(original)
  return bytes
}

test('imports and filters an artificial save on the checked static build @production', async ({
  page,
  context,
}) => {
  const requests = watchRequests(context)
  const wasmMimes: string[] = []
  context.on('response', (response) => {
    if (new URL(response.url()).pathname.endsWith('.wasm')) {
      wasmMimes.push(response.headers()['content-type'])
    }
  })
  const workerUrls: string[] = []
  page.on('worker', (worker) => workerUrls.push(worker.url()))
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '遗物仓库')
  await expect(page.getByRole('option', { name: /普通遗物/ })).toHaveCount(3)
  await expect(page.getByRole('option', { name: /深夜遗物/ })).toHaveCount(3)
  await enterInventoryEffectIds(page, '正面包含', '90123')
  await enterInventoryEffectIds(page, '负面排除', '90124')
  await expect(page.getByRole('option', { name: /遗物 #/ })).toHaveCount(3)
  await page.getByRole('option', { name: /普通遗物 #100/ }).click()
  await expect(page.getByRole('complementary', { name: '遗物详情' })).toContainText('ID 90123')
  await applyBasicSolution(page)
  await navigate(page, '备份与导出')
  await expect(page.getByRole('button', { name: '导出游戏存档', exact: true })).toBeDisabled()
  await downloadOriginal(page, '校验并下载未修改存档')
  await expect(page.getByText(/校验通过 · 容器与来源 SHA-256 一致/)).toBeVisible()
  expect(wasmMimes).toContain('application/wasm')
  expect(workerUrls).toHaveLength(3)
  expect(workerUrls.every((url) => new URL(url).origin === new URL(page.url()).origin)).toBe(true)
  assertStaticOnly(requests, page.url())
})

test('retains the last valid save after a corrupt import and reimports an identical offline backup', async ({
  page,
  context,
}) => {
  const requests = watchRequests(context)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '导入存档副本', exact: true })).toBeVisible()
  await context.setOffline(true)
  const offlineStart = requests.length
  try {
    await importFixture(page)
    const corrupted = Buffer.from(fixture)
    corrupted[corrupted.length - 1] ^= 0x80
    await selectFile(page, corrupted, 'invalid-test-fixture.sl2')
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: /条目解密失败|条目尾部布局不受支持|条目校验和不一致/ }),
    ).toBeVisible()
    await navigate(page, '遗物仓库')
    await expect(page.getByRole('option', { name: /遗物 #/ })).toHaveCount(6)
    await applyBasicSolution(page)

    await navigate(page, '备份与导出')
    await downloadOriginal(page, '下载原始备份')
    const bytes = await downloadOriginal(page, '校验并下载未修改存档')
    await expect(page.getByText(/校验通过 · 容器与来源 SHA-256 一致/)).toBeVisible()
    await navigate(page, '工作台')
    await selectFile(page, bytes, 'synth-backup-copy.sl2')
    await page.getByRole('dialog').getByRole('button', { name: '替换会话', exact: true }).click()
    await expect(page.getByText('存档导入成功。')).toBeVisible()
    await applyBasicSolution(page)
    expect(requests.slice(offlineStart).filter(({ url }) => /^https?:/.test(url))).toEqual([])
  } finally {
    await context.setOffline(false)
  }
  assertStaticOnly(requests, page.url())
})

test('saves explicit local presets and restores them alongside legacy drafts after reload', async ({
  page,
}) => {
  const legacyName = '旧版草稿兼容'
  await page.goto('/')
  await page.evaluate(
    ({ name, fingerprint }) => {
      localStorage.setItem(
        'nightreign.planner.v1',
        JSON.stringify({
          drafts: [
            {
              id: 'legacy-test-draft',
              name,
              sourceSaveFingerprint: fingerprint,
              slotId: 'USERDATA_02',
              heroId: 1,
              vesselId: 1000,
              mode: 'normal',
              orderedSlotAssignments: ['USERDATA_02/c0800011', null, null, null, null, null],
            },
          ],
          filters: [],
        }),
      )
    },
    { name: legacyName, fingerprint: createHash('sha256').update(fixture).digest('hex') },
  )
  await page.reload()
  await importFixture(page)
  await navigate(page, '遗物仓库')
  await inventoryEffectInput(page, '负面排除').fill('90124')
  await page.getByRole('textbox', { name: '筛选模板名称' }).fill(TEMPLATE_NAME)
  await expect(page.getByRole('option', { name: /遗物 #/ })).toHaveCount(4)
  await page.getByRole('button', { name: '保存筛选', exact: true }).click()
  await applyBasicSolution(page)
  await page.getByRole('textbox', { name: '预设名称', exact: true }).fill(LOCAL_PRESET_NAME)
  await page.getByRole('button', { name: '保存预设', exact: true }).click()
  const toast = page.locator('.global-notice')
  await expect(toast).toHaveCSS('position', 'fixed')
  await expect(toast.getByRole('status')).toHaveText(
    `预设「${LOCAL_PRESET_NAME}」保存成功，是否前往预设管理查看？`,
  )
  await toast.getByRole('button', { name: '留在此页', exact: true }).click()
  await expect(toast).toBeHidden()
  await expect(page.getByRole('heading', { name: '手动配装', exact: true })).toBeVisible()

  await page.reload()
  await navigate(page, '工作台')
  await importFixture(page)
  await navigate(page, '预设管理')
  for (const name of [LOCAL_PRESET_NAME, legacyName]) {
    const local = page.getByRole('article', { name, exact: true })
    await expect(local).toBeVisible()
    await expect(local.getByText('本地', { exact: true })).toBeVisible()
    await expect(local.getByRole('button', { name: '载入本地预设' })).toBeEnabled()
  }
  await expect(page.getByText(PRESET_NAME, { exact: true })).toBeVisible()
  await navigate(page, '遗物仓库')
  await selectDropdown(
    page.getByRole('combobox', { name: '载入筛选模板', exact: true }),
    TEMPLATE_NAME,
  )
  await expect(page.getByRole('option', { name: /遗物 #/ })).toHaveCount(4)
  await expect(page.getByRole('list', { name: '负面排除已选词条' })).toContainText('#90124')
  await navigate(page, '预设管理')
  await page
    .getByRole('article', { name: legacyName, exact: true })
    .getByRole('button', { name: '载入本地预设' })
    .click()
  await expect(page.getByRole('button', { name: '普通槽 1', exact: true })).toContainText(
    '普通遗物 #100',
  )
})

test('selects inventory include and exclude terms by name and restores a name-selected template', async ({
  page,
}) => {
  await page.goto('/')
  await importFixture(page, plannerEffectsSave())
  await navigate(page, '遗物仓库')
  const relics = page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')
  const empty = page.getByText('没有符合条件的遗物。', { exact: true })
  const reset = page.getByRole('button', { name: '重置', exact: true })
  await expect(relics).toHaveCount(6)

  const favToggle = page.getByRole('button', { name: '★ 仅看收藏', exact: true })
  await favToggle.focus()
  await page.keyboard.press('Tab')
  const positiveInclude = inventoryEffectInput(page, '正面包含')
  await expect(positiveInclude).toBeFocused()
  await page.keyboard.insertText('强韧')
  await expect((await dropdownList(positiveInclude)).getByRole('option')).toContainText(
    chineseLabels[7_001_000],
  )
  await positiveInclude.press('ArrowDown')
  await positiveInclude.press('Enter')
  await expect(page.getByRole('list', { name: '正面包含已选词条' })).toContainText(
    chineseLabels[7_001_000],
  )
  await expect(relics).toHaveCount(1)
  await expect(relics).toContainText('普通遗物 #109')
  await selectInventoryEffect(page, '正面包含', '物理 3', 6_001_400)
  await expect(empty).toBeVisible()
  await selectDropdown(
    page.getByRole('combobox', { name: '正面匹配方式', exact: true }),
    '包含任一',
  )
  await expect(relics).toHaveCount(2)
  await selectInventoryEffect(page, '正面排除', '辉剑圆阵', 7_122_700)
  await expect(relics).toHaveCount(1)
  await expect(relics).toContainText('深夜遗物 #30000')

  await reset.click()
  const negativeInclude = inventoryEffectInput(page, '负面包含')
  await negativeInclude.scrollIntoViewIfNeeded()
  await negativeInclude.fill('强韧')
  await expect(page.getByText('没有匹配的词条', { exact: true })).toBeVisible()
  await negativeInclude.press('Escape')
  await expect(page.getByText('请从候选中选择词条以应用筛选。', { exact: true })).toBeVisible()
  await expect(relics).toHaveCount(6)
  await selectInventoryEffect(page, '负面包含', '中毒 量表', 6_820_000)
  await expect(relics).toHaveCount(1)
  await expect(relics).toContainText('深夜遗物 #30000')
  await reset.click()
  await selectInventoryEffect(page, '负面排除', '累积中毒', 6_820_000)
  await expect(relics).toHaveCount(5)

  const templateName = '按词条名称选出的模板'
  await page.getByRole('textbox', { name: '筛选模板名称' }).fill(templateName)
  await page.getByRole('button', { name: '保存筛选', exact: true }).click()
  await reset.click()
  await expect(relics).toHaveCount(6)
  await selectDropdown(
    page.getByRole('combobox', { name: '载入筛选模板', exact: true }),
    templateName,
  )
  await expect(relics).toHaveCount(5)
  await expect(page.getByRole('list', { name: '负面排除已选词条' })).toContainText(
    chineseLabels[6_820_000],
  )
})

test('keeps exact batch IDs and loads an existing ID-only inventory template', async ({ page }) => {
  const templateName = '旧版 ID 模板'
  await page.addInitScript((name) => {
    localStorage.setItem(
      'nightreign.planner.v1',
      JSON.stringify({
        filters: [
          {
            id: 'synthetic-legacy-filter',
            name,
            filter: {
              query: '',
              order: 'matches',
              positive: { include: [], exclude: [], match: 'all' },
              negative: { include: [], exclude: [90124], match: 'all' },
            },
          },
        ],
        drafts: [],
      }),
    )
  }, templateName)
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '遗物仓库')
  const relics = page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')
  await selectDropdown(
    page.getByRole('combobox', { name: '载入筛选模板', exact: true }),
    templateName,
  )
  await expect(relics).toHaveCount(4)
  await expect(page.getByRole('list', { name: '负面排除已选词条' })).toContainText('#90124')

  const positiveInclude = inventoryEffectInput(page, '正面包含')
  await positiveInclude.scrollIntoViewIfNeeded()
  await positiveInclude.fill('90123，90125, 9999999')
  await positiveInclude.press('Tab')
  const selected = page.getByRole('list', { name: '正面包含已选词条' })
  await expect(selected.getByRole('listitem')).toHaveCount(3)
  for (const id of [90123, 90125, 9999999]) {
    await expect(selected).toContainText(`#${id}`)
  }
  await expect(page.getByText('没有符合条件的遗物。', { exact: true })).toBeVisible()
  await selectDropdown(
    page.getByRole('combobox', { name: '正面匹配方式', exact: true }),
    '包含任一',
  )
  await expect(relics).toHaveCount(4)
  await selected.getByRole('button', { name: '移除正面包含词条 #9999999' }).click()
  await expect(selected.getByRole('listitem')).toHaveCount(2)
})

test('shows the exact relics and target alternatives in no-solution adjustments', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await importFixture(page, plannerEffectsSave())
  await navigate(page, '智能配装')
  const requiredTab = page.getByRole('tab', { name: '必带遗物', exact: true })
  const targetTab = page.getByRole('tab', { name: '目标词条', exact: true })
  const advancedTab = page.getByRole('tab', { name: '高级设置', exact: true })
  const requiredPanel = page.getByRole('tabpanel', { name: '必带遗物', exact: true })
  await requiredTab.click()
  const inventory = requiredPanel.getByRole('listbox', { name: '遗物列表' })
  const duplicatedName = inventory.getByRole('option', { name: /深夜遗物 #30000/ })
  await expect(duplicatedName).toHaveCount(2)
  const cursed = duplicatedName.filter({ hasText: chineseLabels[6_820_000] })
  await cursed.click()
  const addRequired = requiredPanel.getByRole('button', { name: '添加为必带遗物' })
  await addRequired.click()
  await expect(duplicatedName).toHaveCount(1)
  await duplicatedName.click()
  await addRequired.click()

  await targetTab.click()
  const firstTarget = page.getByRole('group', { name: '目标 1', exact: true })
  const secondTarget = page.getByRole('group', { name: '目标 2', exact: true })
  async function selectEffect(target: Locator, id: number) {
    const input = target.getByRole('combobox', { name: '目标词条', exact: true })
    await input.scrollIntoViewIfNeeded()
    await input.fill('#' + id)
    const menu = await dropdownList(input)
    await menu.getByRole('option', { name: new RegExp('#' + id + '$') }).click()
  }
  await selectEffect(firstTarget, 6_001_400)
  await firstTarget.getByRole('button', { name: '+ 备选', exact: true }).click()
  await selectEffect(firstTarget, 7_000_002)
  await firstTarget.getByText('目标高级设置', { exact: true }).click()
  const firstMinimum = firstTarget.getByRole('spinbutton', { name: '最少次数', exact: true })
  const firstMaximum = firstTarget.getByRole('spinbutton', { name: '最多次数', exact: true })
  await firstMinimum.fill('3')
  await firstMaximum.fill('3')
  await page.getByRole('button', { name: '添加目标词条', exact: true }).click()
  await selectEffect(secondTarget, 7_001_000)
  const secondMaximum = secondTarget.getByRole('spinbutton', { name: '最多次数', exact: true })
  await secondMaximum.fill('1')
  await advancedTab.click()
  const banCurses = page.getByRole('checkbox', { name: '禁止全部负面词条', exact: true })
  await banCurses.check()

  const generate = page.getByRole('button', { name: '生成方案', exact: true })
  const noSolution = page.getByText('当前规则和范围内没有符合条件的方案', { exact: true })
  await generate.click()
  await expect(noSolution).toBeVisible()
  const results = page.getByRole('region', { name: '求解结果', exact: true })
  const requiredAdvice = results.getByRole('region', { name: '必带遗物', exact: true })
  await expect(
    requiredAdvice.getByRole('heading', { name: '深夜遗物 #30000', exact: true }),
  ).toHaveCount(2)
  const cursedButtonName = /取消必带遗物 深夜遗物 #30000.*#c0800014/
  const cursedAdvice = requiredAdvice.getByRole('listitem').filter({
    has: page.getByRole('button', { name: cursedButtonName }),
  })
  const pairedEffects = cursedAdvice
    .getByRole('listitem')
    .filter({ hasText: chineseLabels[6_001_400] })
  await expect(pairedEffects).toContainText('正面')
  await expect(pairedEffects).toContainText('负面')
  await expect(pairedEffects).toContainText(chineseLabels[6_820_000])
  await expect(cursedAdvice).toContainText(chineseLabels[7_000_002])

  const targetAdvice = results.getByRole('region', { name: '目标词条', exact: true })
  const firstAdvice = targetAdvice.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: '目标 1', exact: true }),
  })
  const secondAdvice = targetAdvice.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: '目标 2', exact: true }),
  })
  await expect(firstAdvice).toContainText('以下词条任选其一')
  await expect(firstAdvice.getByText(chineseLabels[6_001_400], { exact: true })).toBeVisible()
  await expect(firstAdvice.getByText(chineseLabels[7_000_002], { exact: true })).toBeVisible()
  await expect(secondAdvice.getByText(chineseLabels[7_001_000], { exact: true })).toBeVisible()
  await expect(firstAdvice.getByRole('button', { name: /最少次数减为 2/ })).toBeVisible()
  const removeMaximum = firstAdvice.getByRole('button', { name: /移除最多次数限制/ })
  await expect(removeMaximum).toBeVisible()
  await expect(
    results.getByRole('button', { name: '取消禁止全部负面词条，保留已设惩罚' }),
  ).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await cursedAdvice.getByRole('button', { name: cursedButtonName }).click()
  await expect(requiredTab).toHaveAttribute('aria-selected', 'true')
  await expect(requiredPanel.getByRole('button', { name: /移除必带遗物.*c0800014/ })).toHaveCount(0)
  await expect(requiredPanel.getByRole('button', { name: /移除必带遗物.*c0800015/ })).toBeVisible()
  await generate.click()
  await expect(noSolution).toBeVisible()
  await removeMaximum.click()
  await expect(targetTab).toHaveAttribute('aria-selected', 'true')
  await expect(firstMinimum).toHaveValue('3')
  await expect(firstMaximum).toHaveValue('')
  await expect(secondMaximum).toHaveValue('1')
  await expect(
    firstTarget.getByRole('list', { name: '已选目标词条' }).getByRole('listitem'),
  ).toHaveCount(2)
  await advancedTab.click()
  await expect(banCurses).toBeChecked()
})

test('shows and searches tracked Chinese labels on the static build @production', async ({
  page,
  context,
}) => {
  const requests = watchRequests(context)
  await page.goto('/')
  await importFixture(page, plannerEffectsSave())
  await navigate(page, '遗物仓库')
  await page.mouse.move(0, 0)

  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(10, 14, 24)')
  await expect(page.locator('.rail')).toHaveCSS('background-color', 'rgb(15, 21, 36)')
  const currentPage = page.getByRole('navigation').locator('[aria-current="page"]')
  await expect(currentPage).toHaveCSS('background-color', 'rgb(35, 51, 84)')
  await expect(currentPage).toHaveCSS('border-top-color', 'rgb(108, 158, 232)')

  const list = page.getByRole('listbox', { name: '遗物列表' })
  const detail = page.getByRole('complementary', { name: '遗物详情' })
  const ordinary = list.getByRole('option', { name: /普通遗物 #109/ })
  const poiseLabel = chineseLabels[7_001_000]
  const multilineLabel = chineseLabels[7_122_700]
  const physicalAttackLabel = chineseLabels[6_001_400]
  const vigorLabel = chineseLabels[7_000_002]
  const curseLabel = chineseLabels[6_820_000]
  const poiseEnglish = parseEffectLabelCatalog(
    englishLabels,
    englishLabels.gameVersion,
  ).labels.find(([ids]) => ids.includes(7_001_000))![2]

  await expect(ordinary).toContainText(poiseLabel)
  await ordinary.click()
  await expect(detail.locator('.relic-effect').filter({ hasText: poiseLabel })).toContainText(
    '7001000',
  )
  expect(multilineLabel).toContain('\n')
  const multiline = detail.getByText(multilineLabel, { exact: true })
  await expect(multiline).toBeVisible()
  expect(await multiline.textContent()).toBe(multilineLabel)
  await expect(multiline).toHaveCSS('white-space', 'pre-wrap')

  const search = page.getByLabel('搜索遗物', { exact: true })
  const results = list.getByRole('option')
  await search.fill(multilineLabel.split('\n').join(''))
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('普通遗物 #109')

  await search.fill(curseLabel)
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('深夜遗物 #30000')
  await expect(results).toContainText(physicalAttackLabel)
  await expect(results).toContainText(curseLabel)
  await results.click()

  await expect(detail).toHaveCSS('background-color', 'rgb(21, 28, 46)')
  const swatch = results.locator('.relic-swatch[data-color="red"]')
  await expect(swatch).toHaveCSS('border-top-color', 'rgb(222, 91, 96)')
  await expect(swatch).toHaveCSS('background-color', 'rgb(43, 24, 34)')
  const deepBadge = results.locator('.relic-row-kind[data-kind="deep"]')
  await expect(deepBadge).toHaveCSS('border-top-color', 'rgb(155, 128, 230)')
  await expect(deepBadge).toHaveCSS('background-color', 'rgb(27, 23, 52)')

  for (const view of [results, detail]) {
    const rows = view.locator('.relic-effect-slot')
    await expect(rows).toHaveCount(3)
    const buffs = rows.locator('[data-polarity="positive"]')
    await expect(buffs).toHaveCount(3)
    for (const [index, label] of [physicalAttackLabel, '#90123', vigorLabel].entries()) {
      await expect(buffs.nth(index)).toContainText(label)
    }
    const first = rows.nth(0)
    const buff = first.locator('[data-polarity="positive"]')
    const curse = first.locator('[data-polarity="negative"]')
    await expect(curse).toContainText(curseLabel)
    await expect(rows.nth(1).locator('[data-polarity="negative"]')).toContainText('#90124')
    await expect(rows.nth(2).locator('[data-polarity="negative"]')).toHaveCount(0)
    expect((await curse.boundingBox())!.y).toBeGreaterThan((await buff.boundingBox())!.y)
    const textColor = (line: Locator) =>
      line.locator('.relic-effect-text').evaluate((node) => getComputedStyle(node).color)
    expect(await textColor(curse)).not.toBe(await textColor(buff))
  }
  const positive = detail.locator('.relic-effect[data-polarity="positive"]')
  const negative = detail.locator('.relic-effect[data-polarity="negative"]')
  await expect(positive.first().locator('.relic-effect-text')).toHaveCSS(
    'color',
    'rgb(203, 215, 235)',
  )
  await expect(negative.first().locator('.relic-effect-text')).toHaveCSS(
    'color',
    'rgb(235, 142, 151)',
  )
  await expect(positive.filter({ hasText: physicalAttackLabel })).toContainText(
    'ID 6001400 · 等级 3 · 适用所有角色',
  )
  await expect(positive.filter({ hasText: vigorLabel })).toContainText(
    'ID 7000002 · 等级 3 · 适用所有角色',
  )
  await expect(negative.filter({ hasText: curseLabel })).toContainText('ID 6820000 · 等级待确认')
  await expect(positive.getByText('#90123', { exact: true })).toBeVisible()
  await expect(negative.getByText('#90124', { exact: true })).toBeVisible()

  for (const [query, itemLabel] of [
    ['物理 ＋3', '深夜遗物 #30000'],
    [vigorLabel, '深夜遗物 #30000'],
    [poiseEnglish, '普通遗物 #109'],
    ['90125', '普通遗物 #109'],
  ]) {
    await search.fill(query)
    await expect(results).toHaveCount(1)
    await expect(results).toContainText(itemLabel)
  }
  assertStaticOnly(requests, page.url())
})

test('shows the matching local portrait for all ten heroes across the three pages offline', async ({
  page,
  context,
}) => {
  const requests = watchRequests(context)
  const assets = new Map(
    await Promise.all(
      portraits.map(async ([name, file]) => {
        const asset = new URL(`../../src/assets/heroes/${file}.webp`, import.meta.url)
        return [name, await readFile(asset)] as const
      }),
    ),
  )
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '导入存档副本', exact: true })).toBeVisible()
  await context.setOffline(true)
  const offlineStart = requests.length
  // Only Wylder and Guardian have equipped relics or a preset in this fixture.
  await importFixture(page, plannerPresetsSave())

  await navigate(page, '预设管理')
  const tabs = page.getByRole('tablist', { name: '出击角色' })
  await expect(tabs.getByRole('tab')).toHaveCount(portraits.length)
  for (const [name, asset] of assets) {
    await expectPortrait(tabs.getByRole('tab', { name, exact: true }), name, asset)
  }
  const presetCardBox = (await tabs
    .getByRole('tab', { name: '追踪者', exact: true })
    .locator('.hero-card')
    .boundingBox())!

  await tabs.getByRole('tab', { name: '学者', exact: true }).click()
  const scholarPresets = page.getByRole('tabpanel', { name: '学者', exact: true })
  await expect(scholarPresets).toContainText('此角色在当前存档槽还没有游戏原生预设。')
  await expect(scholarPresets.getByText('当前装备', { exact: true })).toHaveCount(0)

  for (const section of ['手动配装', '智能配装']) {
    await navigate(page, section)
    const choices = page.getByRole('radiogroup', { name: '出击角色' })
    await expect(choices.getByRole('radio')).toHaveCount(portraits.length)
    const plannerCardBox = (await heroChoice(page, '追踪者').locator('.hero-card').boundingBox())!
    expect(
      Math.abs(presetCardBox.width - plannerCardBox.width),
      section + ' hero width',
    ).toBeLessThanOrEqual(2)
    expect(
      Math.abs(presetCardBox.height - plannerCardBox.height),
      section + ' hero height',
    ).toBeLessThanOrEqual(2)
    for (const [name, asset] of assets) {
      const accessibleName = new RegExp(`^${name}(?: 解锁待确认)?$`)
      await expectPortrait(heroChoice(page, accessibleName), name, asset)
    }
    await expect(heroRadio(page, '女爵 解锁待确认')).toBeVisible()
    await expect(heroRadio(page, '追踪者')).toBeChecked()
    const scholar = '学者 解锁待确认'
    await expect(heroRadio(page, scholar)).toBeEnabled()
    await heroChoice(page, scholar).click()
    await expect(heroRadio(page, scholar)).toBeChecked()
    if (section === '手动配装') {
      await expect(
        page.getByText('当前角色在存档中尚无已确认解锁的容器。', { exact: true }),
      ).toBeVisible()
      await expect(page.getByRole('group', { name: '配装容器', exact: true })).toHaveCount(0)
    } else {
      await expect(page.getByRole('button', { name: '生成方案', exact: true })).toBeDisabled()
      await expect(page.getByText('所选角色尚未确认解锁。', { exact: true })).toBeVisible()
    }
    await heroChoice(page, '追踪者').click()
    await expect(heroRadio(page, '追踪者')).toBeChecked()
  }

  expect(requests.slice(offlineStart).filter(({ url }) => /^https?:/.test(url))).toEqual([])
  assertStaticOnly(requests, page.url())
})

test('keeps the portrait choices usable by keyboard and preserves planner state when switching is canceled', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '手动配装')
  const wylder = heroRadio(page, '追踪者')
  const guardian = heroRadio(page, '守护者')
  const firstSlot = page.getByRole('button', { name: '普通槽 1', exact: true })
  const vesselGroup = page.getByRole('group', { name: '配装容器', exact: true })
  const activeVessel = () => vesselGroup.locator('button[aria-pressed="true"]')
  await firstSlot.click()
  await page.getByRole('listbox', { name: '遗物列表' }).getByRole('option').first().click()
  await page.getByRole('button', { name: '放入选定槽位', exact: true }).click()
  await expect(firstSlot).not.toContainText('空槽位')
  await expect(wylder).toBeChecked()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await wylder.press('ArrowRight')
  const switchDialog = page.getByRole('dialog', { name: '切换到守护者？', exact: true })
  await expect(switchDialog).toBeVisible()
  await expect(switchDialog).toContainText('切换角色或容器将清空当前已填的 1 个槽位')
  await expect(switchDialog).toContainText('普通槽 1')
  await expect(switchDialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await switchDialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(switchDialog).toBeHidden()
  await expect(wylder).toBeChecked()
  await expect(wylder).toBeFocused()
  await expect(guardian).not.toBeChecked()
  await expect(activeVessel()).toHaveText('追踪者 · 初始容器')
  await expect(firstSlot).not.toContainText('空槽位')

  await heroChoice(page, '守护者').click()
  await expect(switchDialog).toBeVisible()
  await switchDialog.getByRole('button', { name: '清空并切换', exact: true }).click()
  await expect(switchDialog).toBeHidden()
  await expect(guardian).toBeChecked()
  await expect(activeVessel()).toHaveText('守护者 · 初始容器')
  await expect(firstSlot).toContainText('空槽位')

  await navigate(page, '智能配装')
  await expect(guardian).toBeChecked()
  await guardian.press('ArrowLeft')
  await expect(wylder).toBeFocused()
  await expect(wylder).toBeChecked()
  await expect(heroChoice(page, '追踪者')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await navigate(page, '预设管理')
  const tabs = page.getByRole('tablist', { name: '出击角色' })
  const wylderTab = tabs.getByRole('tab', { name: '追踪者', exact: true })
  const undertakerTab = tabs.getByRole('tab', { name: '送葬者', exact: true })
  await expect(wylderTab).toHaveAttribute('aria-selected', 'true')
  await wylderTab.press('End')
  await expect(undertakerTab).toHaveAttribute('aria-selected', 'true')
  await expect(undertakerTab).toBeFocused()
  await expect(undertakerTab).toBeInViewport()
  await expect(page.getByRole('tabpanel', { name: '送葬者', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await navigate(page, '手动配装')
  await expect(guardian).toBeChecked()
  await navigate(page, '智能配装')
  await expect(wylder).toBeChecked()
  await navigate(page, '预设管理')
  await expect(undertakerTab).toHaveAttribute('aria-selected', 'true')
})

test('offers to keep or clear optimizer conditions when switching hero', async ({ page }) => {
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '智能配装')
  const wylder = heroRadio(page, '追踪者')
  const guardian = heroRadio(page, '守护者')
  const targets = page.getByRole('tab', { name: '目标词条', exact: true })
  const required = page.getByRole('tab', { name: '必带遗物', exact: true })
  const advanced = page.getByRole('tab', { name: '高级设置', exact: true })
  const targetInput = page.getByRole('combobox', { name: '目标词条', exact: true })
  const firstTarget = page.getByRole('group', { name: '目标 1', exact: true })
  const switchDialog = page.getByRole('dialog', { name: /^切换到/ })

  await expect(wylder).toBeChecked()
  await heroChoice(page, '守护者').click()
  await expect(guardian).toBeChecked()
  await expect(switchDialog).toBeHidden()

  await targetInput.scrollIntoViewIfNeeded()
  await targetInput.fill('#90123')
  await (await dropdownList(targetInput)).getByRole('option', { name: /#90123$/ }).click()
  const selectedTarget = firstTarget.getByRole('button', { name: /移除词条.*90123/ })
  await expect(selectedTarget).toBeVisible()
  await required.click()
  await page.getByRole('searchbox', { name: '搜索必带遗物' }).fill('100')
  const option = page
    .getByRole('listbox', { name: '遗物列表' })
    .getByRole('option', { name: /普通遗物 #100/ })
    .first()
  await option.click()
  await page.getByRole('button', { name: '添加为必带遗物' }).click()
  const requiredRelic = page.getByRole('button', { name: /^移除必带遗物 .*100/ })
  await expect(requiredRelic).toHaveCount(1)
  await advanced.click()
  const cursePenalty = page.getByRole('spinbutton', { name: '负面词条惩罚', exact: true })
  await cursePenalty.fill('4')

  await heroChoice(page, '追踪者').click()
  await expect(switchDialog).toBeVisible()
  await expect(guardian).toBeChecked()
  await expect(switchDialog.getByRole('button', { name: '否，保留条件' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(switchDialog).toBeHidden()
  await expect(guardian).toBeChecked()

  await heroChoice(page, '追踪者').click()
  await switchDialog.getByRole('button', { name: '否，保留条件' }).click()
  await expect(wylder).toBeChecked()
  await targets.click()
  await expect(selectedTarget).toBeVisible()
  await required.click()
  await expect(requiredRelic).toBeVisible()

  await heroChoice(page, '守护者').click()
  await switchDialog.getByRole('button', { name: '是，清空条件' }).click()
  await expect(guardian).toBeChecked()
  await required.click()
  await expect(requiredRelic).toHaveCount(0)
  await targets.click()
  await expect(targetInput).toHaveValue('')
  await expect(selectedTarget).toHaveCount(0)
  await advanced.click()
  await expect(cursePenalty).toHaveValue('4')

  await heroChoice(page, '追踪者').click()
  await expect(wylder).toBeChecked()
  await expect(switchDialog).toBeHidden()
})

test('switches preset hero lists and opens the newly saved local preset for its hero', async ({
  page,
}) => {
  await page.goto('/')
  await importFixture(page, plannerPresetsSave())
  await navigate(page, '遗物仓库')
  await page.getByRole('textbox', { name: '筛选模板名称' }).fill(TEMPLATE_NAME)
  await page.getByRole('button', { name: '保存筛选', exact: true }).click()
  await navigate(page, '预设管理')

  const tabs = page.getByRole('tablist')
  const wylder = tabs.getByRole('tab', { name: /追踪者/ })
  const guardian = tabs.getByRole('tab', { name: /守护者/ })
  const wylderPreset = page.getByText(PRESET_NAME, { exact: true })
  const wylderSecondPreset = page.getByText(WYLDER_SECOND_PRESET_NAME, { exact: true })
  const guardianPreset = page.getByText(GUARDIAN_PRESET_NAME, { exact: true })
  const template = page.getByRole('button', { name: `删除模板 ${TEMPLATE_NAME}`, exact: true })
  const loadout = page.getByRole('button', { name: '查看装备', exact: true })
  const loadoutToggle = page.getByText('当前装备', { exact: true })
  const nativeButton = (name: string) =>
    page
      .getByRole('article')
      .filter({ has: page.getByText(name, { exact: true }) })
      .getByRole('button', { name: '载入配装', exact: true })

  await expect(wylder).toHaveAttribute('aria-selected', 'true')
  await expect(wylderPreset).toBeVisible()
  await expect(wylderSecondPreset).toBeVisible()
  await expect(guardianPreset).toBeHidden()
  await expect(template).toBeVisible()

  await loadoutToggle.click()
  await expect(loadout).toHaveCount(1)
  await loadout.click()
  await expect(heroRadio(page, '追踪者')).toBeChecked()
  await navigate(page, '预设管理')
  await nativeButton(WYLDER_SECOND_PRESET_NAME).click()
  await expect(heroRadio(page, '追踪者')).toBeChecked()
  await page.getByRole('textbox', { name: '预设名称', exact: true }).fill('追踪者测试预设')
  await page.getByRole('button', { name: '保存预设', exact: true }).click()
  await page.getByRole('button', { name: '前往查看', exact: true }).click()
  const wylderDraft = page.getByRole('article', { name: '追踪者测试预设', exact: true })
  await expect(wylderDraft).toBeVisible()
  await expect(wylderDraft.getByText('本地', { exact: true })).toBeVisible()

  await wylder.press('ArrowRight')
  await expect(guardian).toHaveAttribute('aria-selected', 'true')
  await expect(guardian).toBeFocused()
  await expect(guardianPreset).toBeVisible()
  await expect(wylderPreset).toBeHidden()
  await expect(wylderSecondPreset).toBeHidden()
  await expect(wylderDraft).toBeHidden()
  await expect(template).toBeVisible()

  await loadoutToggle.click()
  await expect(loadout).toHaveCount(1)
  await loadout.click()
  await expect(heroRadio(page, '守护者')).toBeChecked()
  await navigate(page, '预设管理')
  await expect(guardian).toHaveAttribute('aria-selected', 'true')
  await nativeButton(GUARDIAN_PRESET_NAME).click()
  await expect(heroRadio(page, '守护者')).toBeChecked()
  await page.getByRole('textbox', { name: '预设名称', exact: true }).fill('守护者测试预设')
  await navigate(page, '预设管理')
  await wylder.click()
  await navigate(page, '手动配装')
  await page.getByRole('button', { name: '保存预设', exact: true }).click()
  await page.getByRole('button', { name: '前往查看', exact: true }).click()
  await expect(guardian).toHaveAttribute('aria-selected', 'true')
  const guardianPanel = page.getByRole('tabpanel', { name: '守护者', exact: true })
  await expect(guardianPanel.getByRole('heading', { name: '游戏原生预设' })).toBeVisible()
  await expect(guardianPanel.getByRole('heading', { name: '本地预设' })).toBeVisible()
  const guardianDraft = guardianPanel.getByRole('article', { name: '守护者测试预设', exact: true })
  await expect(guardianDraft).toBeInViewport()
  await expect(guardianDraft.getByText('本地', { exact: true })).toBeVisible()
  await expect(guardianDraft.getByRole('button', { name: '加入游戏预设' })).toBeDisabled()
  await navigate(page, '预设管理')
  await expect(guardianDraft).toBeVisible()

  await wylder.click()
  await expect(wylderDraft).toBeVisible()
  await expect(guardianDraft).toBeHidden()
  await expect(guardianPreset).toBeHidden()
  await expect(wylderPreset).toBeVisible()
  await guardian.click()
  await expect(guardianDraft).toBeVisible()
  await expect(wylderDraft).toBeHidden()
  await guardianDraft.getByRole('button', { name: '载入本地预设', exact: true }).click()
  await expect(heroRadio(page, '守护者')).toBeChecked()

  await navigate(page, '预设管理')
  await tabs.getByRole('tab', { name: '铁之眼', exact: true }).click()
  await expect(page.getByText('此角色在当前存档槽还没有游戏原生预设。')).toBeVisible()
  await expect(wylderPreset).toBeHidden()
  await expect(guardianPreset).toBeHidden()
  await expect(wylderDraft).toBeHidden()
  await expect(guardianDraft).toBeHidden()
  await expect(loadoutToggle).toBeHidden()
  await expect(template).toBeVisible()
})

test('keeps narrow inventory readable and selects distinct same-item instances by keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '遗物仓库')
  await page.getByLabel('搜索遗物', { exact: true }).fill('100')
  const list = page.getByRole('listbox', { name: '遗物列表' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await expect(list.getByRole('option', { name: /普通遗物 #100/ })).toHaveCount(2)
  await list.focus()
  await list.press('Home')
  const detail = page.getByRole('complementary', { name: '遗物详情' })
  const firstId = await detail.locator('code').textContent()
  expect(firstId).toMatch(/^USERDATA_02\//)
  await list.press('ArrowDown')
  await expect(detail.locator('code')).not.toHaveText(firstId!)
  await expect(list).toBeFocused()
})

test('prevents reusing a locked instance and fills the ordinary starter vessel', async ({
  page,
}) => {
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '手动配装')
  const first = page.getByRole('button', { name: '普通槽 1', exact: true })
  const second = page.getByRole('button', { name: '普通槽 2', exact: true })
  const third = page.getByRole('button', { name: '普通槽 3', exact: true })
  await first.click()
  await page.getByRole('option', { name: /普通遗物 #100.*0 负/ }).click()
  await page.getByRole('button', { name: '放入选定槽位' }).click()
  await expect(first).toContainText('普通遗物 #100')
  await page.getByRole('button', { name: '锁定普通槽 1' }).click()
  await expect(page.getByRole('button', { name: '清空普通槽 1' })).toBeDisabled()

  await second.click()
  const options = page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')
  await expect(options).toHaveCount(1)
  await expect(options).toContainText('1 负')
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  await selectDropdown(page.getByRole('combobox', { name: '配装模式', exact: true }), '普通模式')
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await page.getByRole('button', { name: '应用方案', exact: true }).first().click()

  await expect(first).toContainText('普通遗物 #100')
  await expect(second).toContainText('普通遗物 #100')
  await expect(third).toContainText('普通遗物 #109')
  await expect(page.getByRole('button', { name: '解锁普通槽 1' })).toBeVisible()
})

test('retains the equipped deep relic and its lock when applying or saving an ordinary solution', async ({
  page,
}) => {
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '预设管理')
  await expect(page.getByText(PRESET_NAME, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '载入配装', exact: true }).click()
  const deepSlot = page.getByRole('button', { name: '深夜槽 3', exact: true })
  await expect(deepSlot).toContainText('深夜遗物 #30009')
  await page.getByRole('button', { name: '锁定深夜槽 3', exact: true }).click()
  await page.getByRole('button', { name: '自动补齐', exact: true }).click()
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  await selectDropdown(page.getByRole('combobox', { name: '配装模式', exact: true }), '普通模式')
  await expect(page.getByText(/搜索限于追踪者 · 初始容器.*1 个深夜槽会保留/)).toBeVisible()
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  const solution = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: '1. 追踪者 · 初始容器', exact: true }),
  })
  await solution.getByRole('button', { name: '直接存为本地预设', exact: true }).click()
  await page.getByRole('button', { name: '留在此页', exact: true }).click()
  await solution.getByRole('button', { name: '应用方案', exact: true }).click()
  await expect(deepSlot).toContainText('深夜遗物 #30009')
  await expect(page.getByRole('button', { name: '解锁深夜槽 3', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '清空深夜槽 3', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: '全部遗物', exact: true }).click()
  await expect(deepSlot).toContainText('深夜遗物 #30009')

  await page.reload()
  await navigate(page, '工作台')
  await importFixture(page)
  await navigate(page, '预设管理')
  await page.getByRole('button', { name: '载入本地预设', exact: true }).click()
  await expect(deepSlot).toContainText('深夜遗物 #30009')
  await expect(page.getByRole('button', { name: '解锁深夜槽 3', exact: true })).toBeVisible()
})

test('combines fuzzy positive and negative filters for a confirmed deep slot', async ({ page }) => {
  await page.goto('/')
  await importFixture(page, plannerEffectsSave())
  await navigate(page, '手动配装')
  const deep = page.getByRole('button', { name: '深夜槽 1', exact: true })
  await deep.click()
  await expect(deep).toHaveAttribute('aria-pressed', 'true')
  const candidates = page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')
  await expect(candidates).toHaveCount(2)
  const search = page.getByRole('searchbox', { name: '搜索候选遗物' })
  await search.fill('中毒 量表')
  await expect(candidates).toHaveCount(1)
  await expect(candidates).toContainText(chineseLabels[6_820_000])
  await search.clear()
  await expect(candidates).toHaveCount(2)
  const positive = page.getByRole('combobox', { name: '深夜词条', exact: true })
  await positive.fill('物理 3')
  await page.getByRole('option', { name: /#6001400/ }).click()
  await expect(candidates).toHaveCount(1)
  await expect(candidates).toContainText(chineseLabels[6_001_400])

  const negative = page.getByRole('combobox', { name: '负面词条', exact: true })
  await negative.fill('中毒 量表')
  await page.getByRole('option', { name: /#6820000/ }).click()
  await expect(candidates).toHaveCount(1)
  await expect(candidates).toContainText(chineseLabels[6_820_000])
  await page.getByRole('button', { name: '清除深夜词条', exact: true }).click()
  await expect(candidates).toHaveCount(1)
  await candidates.click()
  await page.getByRole('button', { name: '放入选定槽位' }).click()
  await expect(deep).toContainText('深夜遗物 #30000')
  await expect(page.getByRole('button', { name: '锁定深夜槽 1', exact: true })).toBeEnabled()
})

test('floats the manual effect menu without moving candidates, including near the viewport edge', async ({
  page,
}) => {
  const viewport = { width: 390, height: 580 }
  await page.setViewportSize(viewport)
  await page.goto('/')
  await importFixture(page, plannerEffectsSave())
  await navigate(page, '手动配装')
  await page.getByRole('button', { name: '普通槽 3', exact: true }).click()
  const field = page.getByRole('combobox', { name: '普通词条', exact: true })
  const candidates = page.getByRole('listbox', { name: '遗物列表' })
  await field.evaluate((input) => {
    window.scrollBy(0, input.getBoundingClientRect().bottom - (window.innerHeight - 28))
  })
  const anchor = (await field.boundingBox())!
  const before = (await candidates.boundingBox())!
  expect(viewport.height - anchor.y - anchor.height).toBeLessThan(42)
  const list = await openDropdown(field)
  await expect(list.getByRole('option', { name: /#7001000$/ })).toBeVisible()
  await expect(list).toHaveCSS('background-color', 'rgb(28, 38, 61)')
  await expect
    .poll(async () => {
      const box = (await list.boundingBox())!
      return anchor.y - (box.y + box.height)
    })
    .toBeGreaterThanOrEqual(0)
  expect((await candidates.boundingBox())!.y).toBeCloseTo(before.y, 0)
  const panel = (await list.boundingBox())!
  expect(panel.x).toBeGreaterThanOrEqual(0)
  expect(panel.x + panel.width).toBeLessThanOrEqual(viewport.width)

  await page.evaluate(() => window.scrollBy(0, 160))
  await expect
    .poll(async () => {
      const nextAnchor = (await field.boundingBox())!
      const nextPanel = (await list.boundingBox())!
      const gap =
        nextPanel.y > nextAnchor.y
          ? nextPanel.y - nextAnchor.y - nextAnchor.height
          : nextAnchor.y - nextPanel.y - nextPanel.height
      return { moved: nextAnchor.y < anchor.y - 40, attached: gap >= -1 && gap <= 16 }
    })
    .toEqual({ moved: true, attached: true })

  const afterScroll = (await candidates.boundingBox())!
  await field.fill('不存在的词条')
  await expect(page.getByText('没有匹配的词条', { exact: true })).toBeVisible()
  expect((await candidates.boundingBox())!.y).toBeCloseTo(afterScroll.y, 0)
  await field.press('Escape')
  await expect(list).toBeHidden()
  await expect(field).toBeFocused()
  await field.fill('强韧')
  await field.press('ArrowDown')
  await field.press('Enter')
  await expect(list).toBeHidden()
  await expect(field).toHaveValue(/#7001000$/)
})

test('uses the same floating menu for inventory sorting with keyboard and outside dismissal', async ({
  page,
}) => {
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '遗物仓库')
  const sort = page.getByRole('combobox', { name: '排序', exact: true })
  const inventory = page.getByRole('listbox', { name: '遗物列表' })
  const before = (await inventory.boundingBox())!
  await sort.press('ArrowDown')
  const list = await dropdownList(sort)
  await expect(list).toHaveCSS('background-color', 'rgb(28, 38, 61)')
  await expect(list.getByRole('option')).toHaveCount(5)
  expect((await inventory.boundingBox())!.y).toBeCloseTo(before.y, 0)

  await sort.press('End')
  await sort.press('Enter')
  await expect(sort).toHaveText('获得记录顺序（可识别时）')
  await expect(sort).toBeFocused()
  await expect(list).toBeHidden()
  await openDropdown(sort)
  await expect(list.getByRole('option', { selected: true })).toHaveText('获得记录顺序（可识别时）')
  await page.getByRole('heading', { name: '遗物仓库', exact: true }).click()
  await expect(list).toBeHidden()
  await expect(sort).toHaveAttribute('aria-expanded', 'false')
  const reset = page.getByRole('button', { name: '重置', exact: true })
  await reset.click()
  await expect(sort).toHaveText('词条命中数')
  await expect(reset).toBeDisabled()
})

test('chooses a vessel for a required Balancers relic and a searched effect offline', async ({
  page,
  context,
}) => {
  const original = plannerBalancersSave()
  const requests = watchRequests(context)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '导入存档副本', exact: true })).toBeVisible()
  await context.setOffline(true)
  const offlineStart = requests.length
  await importFixture(page, original)
  await navigate(page, '智能配装')
  await expect(page.getByText('搜索范围 · 2 个已解锁容器', { exact: true })).toBeVisible()
  const advanced = page.getByRole('tab', { name: '高级设置', exact: true })
  await advanced.click()
  await expect(page.getByRole('combobox', { name: '配装模式', exact: true })).toHaveText('普通模式')
  const requiredTab = page.getByRole('tab', { name: '必带遗物', exact: true })
  const targetTab = page.getByRole('tab', { name: '目标词条', exact: true })
  await requiredTab.click()
  const requiredSearch = page.getByRole('searchbox', { name: '搜索必带遗物' })
  await requiredSearch.fill('强韧 １')
  await expect(page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')).toContainText(
    '普通遗物 #118',
  )
  await requiredSearch.fill('安定者的遗物')
  await page.getByRole('option', { name: /安定者的遗志 #2070/ }).click()
  await page.getByRole('button', { name: '添加为必带遗物' }).click()
  await expect(page.getByRole('button', { name: /移除必带遗物.*c0800013/ })).toBeVisible()
  const start = page.getByRole('button', { name: '生成方案', exact: true })
  const results = page.locator('article.result')
  const addTarget = page.getByRole('button', { name: '添加目标词条', exact: true })
  const firstTarget = page.getByRole('group', { name: '目标 1', exact: true })
  const effect = firstTarget.getByRole('combobox', { name: '目标词条', exact: true })
  await targetTab.click()
  await expect(requiredSearch).toBeHidden()
  await expect(effect).toBeVisible()
  await expect(start).toHaveCSS('background-color', 'rgb(108, 158, 232)')
  await start.hover()
  await expect(start).toHaveCSS('background-color', 'rgb(143, 185, 247)')
  await page.mouse.down()
  await expect(start).toHaveCSS('background-color', 'rgb(76, 123, 196)')
  await page.mouse.up()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  await expect(results).not.toHaveCount(0)
  for (const result of await results.all()) {
    await expect(result).toContainText('必带遗物 #c0800013')
  }

  await effect.fill('强韧 1')
  await requiredTab.click()
  await expect(requiredSearch).toHaveValue('安定者的遗物')
  await expect(page.getByRole('button', { name: /移除必带遗物.*c0800013/ })).toBeVisible()
  await expect(effect).toBeHidden()
  await start.click()
  await expect(targetTab).toHaveAttribute('aria-selected', 'true')
  await expect(effect).toBeFocused()
  expect(await effect.evaluate((input: HTMLInputElement) => input.validity.customError)).toBe(true)
  await expect(page.getByRole('option', { name: /#7001000/ })).toBeVisible()
  await effect.press('ArrowDown')
  await effect.press('Enter')
  const maximum = firstTarget.getByRole('spinbutton', { name: '最多次数', exact: true })
  await maximum.fill('0')
  await requiredTab.click()
  await start.click()
  await expect(page.getByRole('alert')).toHaveText('最少次数必须小于或等于最多次数。')
  await expect(targetTab).toHaveAttribute('aria-selected', 'true')
  await expect(maximum).toHaveValue('0')
  await maximum.clear()
  await addTarget.click()
  const secondTarget = page.getByRole('group', { name: '目标 2', exact: true })
  await expect(secondTarget).toBeVisible()
  await start.click()
  await expect(page.getByRole('alert')).toContainText('目标 2')
  await expect(results).toHaveCount(0)
  await secondTarget.getByRole('button', { name: '移除目标 2', exact: true }).click()
  await advanced.click()
  const scope = page.getByRole('combobox', { name: '候选容器', exact: true })
  await selectDropdown(scope, '追踪者 · 初始容器')
  await start.click()
  await expect(page.getByRole('status')).toHaveText('当前规则和范围内没有符合条件的方案')
  const rejectedVessel = page.getByText('此容器的候选遗物无法达到目标次数。', { exact: true })
  const failureDetails = page.getByText('查看未找到方案的原因', { exact: true })
  await expect(failureDetails).toBeVisible()
  await expect(rejectedVessel).toBeHidden()
  await failureDetails.click()
  await expect(rejectedVessel).toBeVisible()
  await selectDropdown(scope, '全部已确认解锁的容器')
  await start.click()
  await expect(results).toHaveCount(2)
  await expect(results.getByRole('heading')).toHaveText([
    '1. 追踪者 · 追忆容器',
    '2. 追踪者 · 追忆容器',
  ])
  await expect(failureDetails).toHaveCount(0)
  await expect(rejectedVessel).toHaveCount(0)
  await page.getByRole('button', { name: '全部展开', exact: true }).click()
  await expect(results.locator('ol > li').filter({ hasText: '必带遗物 #c0800013' })).toHaveCount(2)
  await expect(results.locator('ol > li').filter({ hasText: '普通遗物 #118' })).toHaveCount(2)
  for (const redRelic of ['普通遗物 #100', '普通遗物 #101']) {
    await expect(results.locator('ol > li').filter({ hasText: redRelic })).toHaveCount(1)
  }
  const result = results.first()
  const matchingRelic = result.locator('ol > li').filter({ hasText: '普通遗物 #118' })
  const match = matchingRelic.locator('.relic-effect').filter({ hasText: '强韧度＋１' })
  await expect(match.locator('.solution-effect-hit')).toHaveText('命中目标 1')
  await expect(match).toBeVisible()
  await result.getByText('评分明细', { exact: true }).click()
  await expect(result.getByText(/强韧度＋１ · 原始 1 · 有效 0–1/)).toBeVisible()
  await result.getByRole('button', { name: '应用方案' }).click()
  await expect(
    page
      .getByRole('group', { name: '配装容器', exact: true })
      .locator('button[aria-pressed="true"]'),
  ).toHaveText('追踪者 · 追忆容器')

  const slots = page.getByRole('button', { name: /^(普通|深夜)槽 \d$/ })
  await expect(slots).toHaveCount(6)
  const slotColors = [
    ['red', '红色', '222, 91, 96', '43, 24, 34'],
    ['yellow', '黄色', '217, 172, 75', '42, 36, 23'],
    ['any', '通配', '194, 207, 227', '33, 42, 61'],
    ['red', '红色', '222, 91, 96', '43, 24, 34'],
    ['blue', '蓝色', '82, 144, 235', '21, 37, 64'],
    ['green', '绿色', '75, 184, 145', '20, 44, 41'],
  ]
  for (const [index, [color, label, border, background]] of slotColors.entries()) {
    const slot = slots.nth(index)
    const card = slot.locator('..')
    await expect(card).toHaveAttribute('data-slot-color', color)
    await expect(card).toHaveCSS('border-top-color', `rgb(${border})`)
    await expect(card).toHaveCSS('background-color', `rgb(${background})`)
    await expect(slot).toHaveAccessibleDescription(new RegExp(`^${label} · `))
  }
  const deepHeading = page.getByRole('heading', { name: '深夜槽', exact: true })
  await expect(deepHeading).toHaveCSS('border-top-color', 'rgb(155, 128, 230)')
  await expect(deepHeading).toHaveCSS('background-color', 'rgb(27, 23, 52)')
  const wild = slots.nth(2)
  await expect(wild).toContainText('安定者的遗志 #2070')
  const summary = page.getByRole('region', { name: '词条汇总' })
  await expect(summary.getByRole('heading', { name: '安定者的遗志', exact: true })).toBeVisible()
  await expect(wild.locator('..')).toHaveCSS('border-top-style', 'double')
  await expect(page.getByText('当前容器的深夜槽解锁状态待确认。')).toBeVisible()
  await slots.nth(3).click()
  await expect(page.getByText('槽位尚未确认可用。')).toBeVisible()
  await expect(page.getByRole('button', { name: '放入选定槽位' })).toHaveCount(0)
  await page.getByRole('button', { name: '普通槽 2', exact: true }).click()
  const options = page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')
  await expect(options).toHaveCount(2)
  const manual = page.getByRole('combobox', { name: '普通词条', exact: true })
  await manual.fill('强韧')
  await page.getByRole('option', { name: /#7001000/ }).click()
  await expect(options).toHaveCount(1)
  await expect(options).toContainText('普通遗物 #118')

  await navigate(page, '备份与导出')
  await expect(page.getByRole('button', { name: '导出游戏存档', exact: true })).toBeDisabled()
  const bytes = await downloadOriginal(page, '校验并下载未修改存档', original)
  await expect(page.getByText(/校验通过 · 容器与来源 SHA-256 一致/)).toBeVisible()
  await navigate(page, '工作台')
  await selectFile(page, bytes)
  await page.getByRole('dialog').getByRole('button', { name: '替换会话', exact: true }).click()
  await expect(page.getByRole('heading', { name: '导入结果' })).toBeVisible()
  await expect(page.getByText('存档导入成功。')).toBeVisible()
  await navigate(page, '遗物仓库')
  await expect(page.getByRole('option', { name: /安定者的遗志 #2070/ })).toBeVisible()
  expect(requests.slice(offlineStart).filter(({ url }) => /^https?:/.test(url))).toEqual([])
  assertStaticOnly(requests, page.url())
})

test('admits supported DLC vessel goods and keeps pending vessels out of planning selectors', async ({
  page,
}) => {
  await page.goto('/')
  await importFixture(page, plannerVesselEvidenceSave())
  await navigate(page, '预设管理')
  await page.getByRole('button', { name: '载入配装', exact: true }).click()
  await expect(page.getByText(/来自已有配装 · 解锁待确认 · 追踪者 · 覆灰容器/)).toBeVisible()
  await expect(page.getByRole('button', { name: '普通槽 1', exact: true })).toContainText(
    '普通遗物 #109',
  )
  const confirmed = [
    '追踪者 · 初始容器',
    '追踪者 · 追忆容器',
    '追踪者 · 破旧容器',
    '追踪者 · 遗忘容器',
    '红色通用容器',
  ]
  const vesselGroup = page.getByRole('group', { name: '配装容器', exact: true })
  const vesselCards = vesselGroup.getByRole('button')
  await expect(vesselCards).toHaveText(confirmed)
  await expect(vesselGroup.locator('button[aria-pressed="true"]')).toHaveCount(0)
  await page.getByText('其他容器线索（1）', { exact: true }).click()
  await expect(
    page.getByText('追踪者 · 覆灰容器 · 已有配装记录（当前配装）', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '自动补齐' })).toBeDisabled()

  await navigate(page, '智能配装')
  await expect(page.getByText('搜索范围 · 5 个已解锁容器', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  const candidates = page.getByRole('combobox', { name: '候选容器', exact: true })
  const candidateOptions = (await openDropdown(candidates)).getByRole('option')
  await expect(candidateOptions).toHaveText(['全部已确认解锁的容器', ...confirmed])
  await candidateOptions.filter({ hasText: '追踪者 · 破旧容器' }).click()
  await expect(candidates).toHaveText('追踪者 · 破旧容器')

  await navigate(page, '手动配装')
  await vesselGroup.getByRole('button', { name: '追踪者 · 遗忘容器', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '清空并切换', exact: true }).click()
  await expect(vesselGroup.locator('button[aria-pressed="true"]')).toHaveText('追踪者 · 遗忘容器')
  await expect(page.getByRole('button', { name: '自动补齐' })).toBeEnabled()
  await heroChoice(page, '守护者').click()
  const guardian = ['守护者 · 初始容器', '守护者 · 破旧容器', '红色通用容器']
  await expect(vesselGroup.getByRole('button')).toHaveText(guardian)
  await expect(page.getByText(/其他容器线索/)).toHaveCount(0)
  await navigate(page, '智能配装')
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  await expect((await openDropdown(candidates)).getByRole('option')).toHaveText([
    '全部已确认解锁的容器',
    ...guardian,
  ])
})

for (const [evidence, label, relicCount, firstEligibleId] of [
  ['remembrance', '复仇者 · 追忆容器', 1, 109],
  ['shop-and-preset', '复仇者 · 商店容器', 2, 100],
] as const) {
  test(`uses Revenant ${evidence} vessel evidence in both planners offline`, async ({
    page,
    context,
  }) => {
    const requests = watchRequests(context)
    await page.goto('/')
    await context.setOffline(true)
    const offlineStart = requests.length
    await importFixture(page, plannerRevenantVesselSave(evidence))
    await navigate(page, '手动配装')
    await expect(heroRadio(page, '女爵 解锁待确认')).toBeVisible()
    await heroChoice(page, /复仇者/).click()
    await expect(heroRadio(page, '复仇者')).toBeChecked()

    const vesselGroup = page.getByRole('group', { name: '配装容器', exact: true })
    const vesselButton = vesselGroup.getByRole('button', { name: label, exact: true })
    await expect(vesselButton).toBeEnabled()
    await vesselButton.click()
    await expect(vesselButton).toHaveAttribute('aria-pressed', 'true')
    const firstSlot = page.getByRole('button', { name: '普通槽 1', exact: true })
    await firstSlot.click()
    const candidates = page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')
    await expect(candidates).toHaveCount(relicCount)
    const eligibleLabel = `普通遗物 #${firstEligibleId}`
    await candidates.filter({ hasText: eligibleLabel }).first().click()
    await page.getByRole('button', { name: '放入选定槽位', exact: true }).click()
    await expect(firstSlot).toContainText(eligibleLabel)

    await navigate(page, '智能配装')
    await expect(heroRadio(page, '复仇者')).toBeChecked()
    await page.getByRole('tab', { name: '高级设置', exact: true }).click()
    await selectDropdown(page.getByRole('combobox', { name: '候选容器', exact: true }), label)
    await page.getByRole('button', { name: '生成方案', exact: true }).click()
    await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
    await expect(page.locator('article.result').first().getByRole('heading')).toContainText(label)

    await navigate(page, '备份与导出')
    await expect(page.getByRole('button', { name: '导出游戏存档', exact: true })).toBeDisabled()
    expect(requests.slice(offlineStart).filter(({ url }) => /^https?:/.test(url))).toEqual([])
  })
}

test('keeps inventory filtering available without a planner slot selector', async ({ page }) => {
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '遗物仓库')
  await expect(page.getByRole('combobox', { name: '匹配配装槽位', exact: true })).toHaveCount(0)
  const inventory = page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')
  await expect(inventory).toHaveCount(6)
  await enterInventoryEffectIds(page, '正面包含', '90125')
  await expect(inventory).toHaveCount(1)
  await expect(inventory).toContainText('普通遗物 #109')
  await expect(page.getByRole('combobox', { name: '排序', exact: true })).toBeEnabled()
})

test('reports exhausted search without silently dropping the curse restriction', async ({
  page,
}) => {
  await page.goto('/')
  await importFixture(page)
  await navigate(page, '智能配装')
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  await selectDropdown(page.getByRole('combobox', { name: '配装模式', exact: true }), '普通模式')
  const ban = page.getByLabel('禁止全部负面词条', { exact: true })
  await ban.check()
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await expect(page.getByText('当前规则和范围内没有符合条件的方案', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '应用方案', exact: true })).toHaveCount(0)

  await ban.uncheck()
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '应用方案', exact: true })).toHaveCount(1)
})

test('shows split-pane planner on desktop and switches tabs on narrow screens without stealing focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await importFixture(page)
  await page.evaluate(() => {
    const postMessage = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, transfer) {
      const send = () =>
        Reflect.apply(postMessage, this, transfer === undefined ? [message] : [message, transfer])
      if (message?.type === 'solve') {
        // Pause delivery to the compiled Worker so state & focus are tested while search is running.
        ;(window as WorkerTestWindow).releasePlannerSearch = send
      } else {
        send()
      }
    }
  })
  await navigate(page, '智能配装')

  const conditionsPanel = page.getByRole('region', { name: '配装条件', exact: true })
  const resultsPanel = page.getByRole('region', { name: '求解结果', exact: true })
  const targetsTab = page.getByRole('tab', { name: '目标词条', exact: true })
  const requiredTab = page.getByRole('tab', { name: '必带遗物', exact: true })
  const advancedTab = page.getByRole('tab', { name: '高级设置', exact: true })
  const start = page.getByRole('button', { name: '生成方案', exact: true })
  const cancel = page.getByRole('button', { name: '取消求解', exact: true })

  // Desktop split-pane: both condition builder and results panel are visible side-by-side
  await expect(conditionsPanel).toBeVisible()
  await expect(resultsPanel).toBeVisible()
  const leftBox = (await conditionsPanel.boundingBox())!
  const rightBox = (await resultsPanel.boundingBox())!
  expect(rightBox.x).toBeGreaterThan(leftBox.x + leftBox.width - 2)

  await expect(targetsTab).toHaveAttribute('aria-selected', 'true')
  await expect(conditionsPanel.getByRole('tabpanel')).toHaveCount(1)
  await expect(conditionsPanel.getByRole('tabpanel', { name: '目标词条' })).toBeVisible()
  await targetsTab.press('ArrowRight')
  await expect(requiredTab).toBeFocused()
  await expect(requiredTab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('searchbox', { name: '搜索必带遗物' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: '出击角色' })).toBeVisible()
  await requiredTab.press('End')
  await expect(advancedTab).toBeFocused()
  await expect(advancedTab).toHaveAttribute('aria-selected', 'true')
  const deadline = page.getByRole('spinbutton', { name: '搜索时间上限（秒）' })
  await deadline.fill('0')
  await advancedTab.press('Home')
  await expect(targetsTab).toBeFocused()

  const target = page.getByRole('group', { name: '目标 1', exact: true })
  const targetOptions = target.getByText('目标高级设置', { exact: true })
  const minimum = target.getByLabel('最少次数', { exact: true })
  await targetOptions.click()
  await minimum.fill('101')
  await targetOptions.click()
  await advancedTab.click()
  await expect(minimum).toBeHidden()
  await start.click()
  await expect(targetsTab).toHaveAttribute('aria-selected', 'true')
  await expect(minimum).toBeFocused()
  expect(await minimum.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(
    true,
  )

  await minimum.fill('1')
  await expect(deadline).toBeHidden()
  await start.click()
  await expect(advancedTab).toHaveAttribute('aria-selected', 'true')
  await expect(deadline).toBeFocused()
  expect(await deadline.evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow)).toBe(
    true,
  )

  await deadline.fill('27')
  await start.click()
  await expect(resultsPanel.getByRole('status')).toHaveText('正在搜索')
  await expect(deadline).toBeDisabled()
  await expect(cancel).toBeVisible()

  await advancedTab.focus()
  await page.evaluate(() => {
    const release = (window as WorkerTestWindow).releasePlannerSearch
    if (!release) throw new Error('The planner did not send a solve request')
    release()
  })
  await expect(deadline).toBeEnabled()
  await expect(advancedTab).toBeFocused()
  await expect(resultsPanel.getByRole('status')).toHaveText('搜索完成')
  await expect(resultsPanel.locator('article.result').first()).toBeVisible()

  // Narrow viewport switches cleanly between mobile condition/result tabs without horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 })
  const mobileTabs = page.getByRole('tablist', { name: '智能配装视图', exact: true })
  const edit = mobileTabs.getByRole('tab', { name: '编辑条件', exact: true })
  const view = mobileTabs.getByRole('tab', { name: /^查看方案/ })
  await expect(view).toHaveAttribute('aria-selected', 'true')
  await expect(resultsPanel).toBeVisible()
  await expect(conditionsPanel).toBeHidden()
  await edit.click()
  await expect(conditionsPanel).toBeVisible()
  await expect(resultsPanel).toBeHidden()
  await requiredTab.click()
  await expect(page.getByRole('searchbox', { name: '搜索必带遗物' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await view.click()
  await expect(resultsPanel.getByRole('status')).toHaveText('搜索完成')
})

test('distinguishes a compiled Worker cancellation from deadline expiry', async ({ page }) => {
  await page.goto('/')
  await importFixture(page)
  await page.evaluate(() => {
    const NativeWorker = Worker
    const host = window as WorkerTestWindow
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        // Obtain the same compiled asset while Vite's temporary inline blob URL is valid.
        host.duplicateSolverWorker = new NativeWorker(url, options)
        window.Worker = NativeWorker
      }
    }
  })
  await applyBasicSolution(page)
  const input: SolveInput = {
    sourceSaveFingerprint: 'synthetic',
    slotId: 'test',
    mode: 'normal',
    dataVersion: 'synthetic-worker',
    heroId: 1,
    heroUnlockState: 'unlocked',
    vessels: [
      {
        vesselId: 2,
        heroEligibility: [1],
        unlockState: 'unlocked',
        normalSlots: [1, 2, 3].map((index) => ({
          id: String(index),
          kind: 'normal',
          colors: 'any',
          unlockState: 'unlocked',
        })),
        deepSlots: [],
      },
    ],
    relics: Array.from({ length: 1400 }, (_, index) => ({
      stableInstanceId: 'instance-' + index,
      itemId: 100,
      color: 'red',
      kind: 'normal',
      quality: 'grand',
      // Distinct effect sequences keep the cancellation workload substantial after compaction.
      positiveEffects: [101, 10_000 + index],
      negativeEffects: [],
      rawReference: { slotId: 'test', handle: index, stateIndex: index, entryIndex: index },
    })),
    definitions: [
      {
        effectId: 101,
        polarity: 'positive',
        localizations: {},
        stackRule: 'capped',
        cap: 1,
        applicableHeroes: 'any',
        conditions: [],
        evidence: ['Synthetic stress condition'],
        dataVersion: 'synthetic-worker',
        confidence: 'verified',
      },
    ],
    targets: [
      { selector: { effectId: 101, polarity: 'positive' }, basis: 'effective', preferWeight: 1 },
    ],
    requiredInstanceIds: [],
    locks: [],
    banCurses: false,
    curseWeight: 0,
    wasteWeight: 0,
    k: 20,
    budgetMs: 5000,
  }
  const statuses = await page.evaluate(async (input) => {
    const worker = (window as WorkerTestWindow).duplicateSolverWorker
    if (!worker) throw new Error('No compiled solver Worker was created')
    try {
      const run = (requestId: string, budgetMs: number, cancel: boolean) =>
        new Promise<string>((resolve, reject) => {
          worker.onerror = () => reject(new Error('Compiled solver Worker failed'))
          worker.onmessage = ({ data }: MessageEvent<SolverResponse>) => {
            if (data.type === 'complete' && data.requestId === requestId)
              resolve(data.result.status)
          }
          worker.postMessage({ type: 'solve', requestId, input: { ...input, budgetMs } })
          if (cancel) worker.postMessage({ type: 'cancel', requestId })
        })
      return [await run('cancelled', input.budgetMs, true), await run('timeout', 0.000001, false)]
    } finally {
      worker.terminate()
    }
  }, input)
  expect(statuses).toEqual(['cancelled', 'timeout'])
})
