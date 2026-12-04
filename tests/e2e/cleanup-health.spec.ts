import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { HANDLE } from '../../src/domain/save/format.fixture'
import { plannerCleanupSave } from '../fixtures/planner-save'
import { selectDropdown } from './dropdown'
import { watchLocalFrontend } from './local-frontend'

const filename = 'synthetic-cleanup-health.sl2'

async function navigate(page: Page, name: string) {
  await page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('button', { name, exact: true })
    .click()
}

async function importSave(page: Page, buffer: Buffer) {
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name: filename,
    mimeType: 'application/octet-stream',
    buffer,
  })
  await expect(page.getByText('存档导入成功。')).toBeVisible()
}

function memoId(slot: number, index: number) {
  const handle = (HANDLE + index).toString(16)
  return `已回游戏卖掉 USERDATA_0${slot}/${handle}`
}

function cleanupButton(page: Page) {
  return page.getByRole('button', { name: '可清理冗余（3）', exact: true })
}

test('lists redundant relics in acquisition order and stores memo by save and slot', async ({
  page,
  context,
  baseURL,
}) => {
  const frontend = await watchLocalFrontend(context, baseURL!)
  const source = plannerCleanupSave()
  await page.goto('/')
  await importSave(page, source)
  await expect(page.getByRole('region', { name: '存档健康' })).toContainText(
    '6/6 遗物合法 · 表头一致 · 支持预设编辑',
  )
  await navigate(page, '遗物仓库')
  await cleanupButton(page).click()
  await expect(cleanupButton(page)).toHaveAttribute('aria-pressed', 'true')
  const rows = page
    .getByRole('list', { name: '遗物列表' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('checkbox', { name: /^已回游戏卖掉/ }) })
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('普通遗物 #100')
  await expect(rows.last()).toContainText('普通遗物 #109')
  await rows.first().getByRole('button').click()
  await expect(page.getByRole('heading', { name: '建议出售' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '保留主件' })).toBeVisible()
  await rows.nth(1).getByRole('button').click()
  await expect(page.getByRole('heading', { name: '已持有上位' })).toBeVisible()

  const memo = page.getByRole('checkbox', { name: memoId(2, 1), exact: true })
  await expect(page.getByRole('checkbox', { name: memoId(2, 0), exact: true })).toHaveCount(0)
  const beforeMemo = frontend.requests.length
  await context.setOffline(true)
  await memo.check()
  await expect(memo).toBeChecked()
  expect(frontend.requests.slice(beforeMemo)).toEqual([])
  await context.setOffline(false)

  const slot = page.getByRole('combobox', { name: '存档槽', exact: true })
  await selectDropdown(slot, '合成清理乙')
  await cleanupButton(page).click()
  await expect(page.getByRole('checkbox', { name: memoId(7, 1), exact: true })).not.toBeChecked()
  await selectDropdown(slot, '合成清理甲')
  await cleanupButton(page).click()
  await expect(memo).toBeChecked()

  await navigate(page, '工作台')
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载原始备份', exact: true }).click()
  const backup = await downloadEvent
  const backupPath = await backup.path()
  expect(backupPath).toBeTruthy()
  expect(await readFile(backupPath!)).toEqual(source)

  await page.reload()
  await importSave(page, plannerCleanupSave({ name: '合成另一存档' }))
  await navigate(page, '遗物仓库')
  await cleanupButton(page).click()
  await expect(memo).not.toBeChecked()

  await navigate(page, '工作台')
  await page.reload()
  await importSave(page, source)
  await navigate(page, '遗物仓库')
  await cleanupButton(page).click()
  await expect(memo).toBeChecked()

  await navigate(page, '工作台')
  await page.reload()
  await navigate(page, '预设管理')
  await expect(page.getByText('导入对应的存档副本后可查看本地预设。')).toBeVisible()
  await expect(page.getByText('还没有保存的模板。')).toBeVisible()
  await page.getByRole('button', { name: '清除此浏览器的预设、模板和核销备忘' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确认清除' }).click()
  await navigate(page, '工作台')
  await importSave(page, source)
  await navigate(page, '遗物仓库')
  await cleanupButton(page).click()
  await expect(memo).not.toBeChecked()
  await frontend.assertPrivacy(page, [filename, '合成清理甲', '合成清理乙', '合成另一存档'])
})

test('reports synthetic header and legality discrepancies and jumps to the illegal relic only', async ({
  page,
}) => {
  await page.goto('/')
  await importSave(page, plannerCleanupSave({ malformed: true }))
  const health = page.getByRole('region', { name: '存档健康' })
  await expect(health).toContainText('存档检查发现异常')
  await expect(health).toContainText(/表头记录 5 件，扫描得到 6 件（差值 \+1）/)
  await expect(health).toContainText('1 件遗物未通过 1.03.5 合法性检查')
  await health.getByRole('button', { name: '查看非法遗物' }).click()

  await expect(page).toHaveURL(/\/inventory$/)
  const illegal = page.getByRole('button', { name: /仅看非法（1）/ })
  await expect(illegal).toHaveAttribute('aria-pressed', 'true')
  const list = page.getByRole('listbox', { name: '遗物列表' })
  await expect(list.getByRole('option')).toHaveCount(1)
  await expect(list.getByRole('option')).toContainText('普通遗物 #109')
  await illegal.click()
  await expect(list.getByRole('option')).toHaveCount(6)
})
