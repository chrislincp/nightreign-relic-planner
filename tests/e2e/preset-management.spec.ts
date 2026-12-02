import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  NATIVE_EXISTING_NAME,
  NATIVE_OTHER_HERO_NAME,
  nativeExportSave,
} from '../fixtures/native-export-save'
import {
  FIXTURE_NAME,
  GUARDIAN_PRESET_NAME,
  PRESET_NAME,
  WYLDER_SECOND_PRESET_NAME,
  plannerPresetsSave,
} from '../fixtures/planner-save'

const original = plannerPresetsSave()
const importedRecordIndex = 0

async function importSave(page: Page, bytes = original) {
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name: FIXTURE_NAME,
    mimeType: 'application/octet-stream',
    buffer: bytes,
  })
  await expect(page.getByText('存档导入成功。', { exact: true })).toBeVisible()
}

async function navigate(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible()
}

async function selectHero(page: Page, name: string) {
  await page
    .getByRole('tablist', { name: '出击角色' })
    .getByRole('tab', { name, exact: true })
    .click()
  await expect(page.getByRole('tabpanel', { name, exact: true })).toBeVisible()
}

function nativeRecords(page: Page) {
  return page
    .getByRole('tabpanel')
    .getByRole('article')
    .filter({
      has: page.getByRole('button', { name: '载入配装', exact: true }),
    })
}

function record(page: Page, name: string, slots: number) {
  return nativeRecords(page)
    .filter({ has: page.getByText(name, { exact: true }) })
    .filter({ hasText: new RegExp(`已填\\s+${slots}\\s+槽`) })
}

async function expectTotal(page: Page, total: number) {
  await expect(page.getByText(`此存档槽全部角色 ${total}/100`, { exact: true })).toBeVisible()
}

async function deleteImportedRecord(page: Page, target: Locator, action: '确认删除' | '取消') {
  await target.getByRole('button', { name: '删除', exact: true }).click()
  const title = `删除「${PRESET_NAME}（记录 #${importedRecordIndex}）」？`
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: action, exact: true }).click()
  await expect(dialog).toBeHidden()
}

async function fillOrdinaryLoadout(page: Page) {
  await navigate(page, '手动配装')
  for (const [index, relic] of [
    /普通遗物 #100.*0 负/,
    /普通遗物 #100.*1 负/,
    /普通遗物 #109/,
  ].entries()) {
    const slot = page.getByRole('button', { name: `普通槽 ${index + 1}`, exact: true })
    await slot.click()
    await page
      .getByRole('listbox', { name: '遗物列表' })
      .getByRole('option', { name: relic })
      .click()
    await page.getByRole('button', { name: '放入选定槽位', exact: true }).click()
    await expect(slot).toContainText(index < 2 ? '普通遗物 #100' : '普通遗物 #109')
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('keeps native preset edits across pages and exports the original save bytes offline', async ({
  page,
  context,
}) => {
  const requests: string[] = []
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url())
  })
  await context.setOffline(true)
  await importSave(page)
  await navigate(page, '预设管理')
  await selectHero(page, '守护者')
  await expect(nativeRecords(page)).toHaveCount(1)
  await expect(record(page, GUARDIAN_PRESET_NAME, 1)).toBeVisible()
  await expectTotal(page, 3)
  await selectHero(page, '追踪者')
  await expect(nativeRecords(page)).toHaveCount(2)
  await expectTotal(page, 3)

  await fillOrdinaryLoadout(page)
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  const addedName = 'E2E Add'
  await page.getByRole('button', { name: '新增原生预设', exact: true }).click()
  const addDialog = page.getByRole('dialog', { name: '将当前配装新增为原生预设', exact: true })
  await addDialog.getByRole('textbox', { name: '预设名称', exact: true }).fill(addedName)
  await addDialog.getByRole('button', { name: '新增原生预设', exact: true }).click()
  await expect(addDialog).toBeHidden()
  const added = record(page, addedName, 3)
  await expect(added).toBeVisible()
  await expectTotal(page, 4)

  await added.getByRole('button', { name: '编辑名称', exact: true }).click()
  const rename = page.getByRole('dialog', { name: /^编辑/ })
  const nameInput = rename.getByRole('textbox', { name: '预设名称', exact: true })
  await expect(nameInput).toHaveValue(addedName)
  await nameInput.fill(PRESET_NAME)
  await rename.getByRole('button', { name: '保存', exact: true }).click()
  await expect(rename).toBeHidden()
  await expect(added).toHaveCount(0)
  const edited = record(page, PRESET_NAME, 3)
  const imported = record(page, PRESET_NAME, 6)
  await expect(edited).toBeVisible()
  await expect(imported).toBeVisible()
  await expect(imported).toContainText(`记录 #${importedRecordIndex}`)
  await expect(record(page, WYLDER_SECOND_PRESET_NAME, 1)).toBeVisible()
  await expectTotal(page, 4)

  await selectHero(page, '守护者')
  await expect(nativeRecords(page)).toHaveCount(1)
  await expect(record(page, GUARDIAN_PRESET_NAME, 1)).toBeVisible()
  await expectTotal(page, 4)
  await selectHero(page, '追踪者')
  await deleteImportedRecord(page, imported, '确认删除')
  await expect(imported).toHaveCount(0)
  await expect(edited).toBeVisible()
  await expectTotal(page, 3)

  await navigate(page, '备份与导出')
  await expect(
    page.getByText(`USERDATA_02 · 记录 #${importedRecordIndex} · 删除 ${PRESET_NAME}`, {
      exact: true,
    }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '导出游戏存档', exact: true })).toBeDisabled()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '校验并下载未修改存档', exact: true }).click(),
  ])
  const bytes = await readFile(await download.path())
  expect(bytes.equals(original)).toBe(true)
  await expect(
    page.getByRole('status').filter({ hasText: /容器与来源 SHA-256 一致/ }),
  ).toBeVisible()

  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expect(edited).toBeVisible()
  await expect(imported).toHaveCount(0)
  await expectTotal(page, 3)
  expect(requests).toEqual([])

  await context.setOffline(false)
  await page.goto('/')
  await importSave(page, bytes)
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expect(imported).toBeVisible()
  await expect(edited).toHaveCount(0)
  await expectTotal(page, 3)
})

test('rejects overlong names and unsupported characters without changing the native record', async ({
  page,
}) => {
  await importSave(page)
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  const imported = record(page, PRESET_NAME, 6)
  const edit = imported.getByRole('button', { name: '编辑名称', exact: true })
  await edit.click()
  const dialog = page.getByRole('dialog', { name: /^编辑/ })
  const name = dialog.getByRole('textbox', { name: '预设名称', exact: true })
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  const maxLengthName = 'E2E Native Preset1'
  for (const invalid of [`${maxLengthName}A`, 'E2E 🙂']) {
    await name.fill(invalid)
    await name.press('Enter')
    await expect(name).toHaveValue(PRESET_NAME)
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(save).toBeDisabled()
  }
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(imported).toBeVisible()
  await expectTotal(page, 3)

  await edit.click()
  await name.fill(maxLengthName)
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(imported).toHaveCount(0)
  await expect(record(page, maxLengthName, 6)).toBeVisible()
  await expect(nativeRecords(page)).toHaveCount(2)
  await expectTotal(page, 3)
})

test('keeps the selected native preset when deletion is canceled', async ({ page }) => {
  await importSave(page)
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  const imported = record(page, PRESET_NAME, 6)
  await deleteImportedRecord(page, imported, '取消')

  await navigate(page, '遗物仓库')
  await navigate(page, '预设管理')
  await expect(imported).toBeVisible()
  await expect(nativeRecords(page)).toHaveCount(2)
  await expectTotal(page, 3)
})

test('undoes a staged export patch and restores a deleted local preset', async ({ page }) => {
  await importSave(page)
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  const imported = record(page, PRESET_NAME, 6)
  await deleteImportedRecord(page, imported, '确认删除')
  await expect(imported).toHaveCount(0)

  await navigate(page, '备份与导出')
  await page.getByRole('button', { name: new RegExp(`撤销变更：.*删除 ${PRESET_NAME}`) }).click()
  await expect(page.getByText('已撤销该条待导出预设变更。', { exact: true })).toBeVisible()

  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expect(imported).toBeVisible()
  await expectTotal(page, 3)

  await fillOrdinaryLoadout(page)
  await page.getByRole('textbox', { name: '预设名称', exact: true }).fill('可撤销本地预设')
  await page.getByRole('button', { name: '保存预设', exact: true }).click()
  await page.getByRole('button', { name: '前往查看', exact: true }).click()
  const local = page.getByRole('article', { name: '可撤销本地预设', exact: true })
  await expect(local).toBeVisible()
  await local.getByRole('button', { name: '删除本地预设 可撤销本地预设', exact: true }).click()
  await expect(local).toHaveCount(0)
  await page.locator('.global-notice').getByRole('button', { name: '撤销', exact: true }).click()
  await expect(local).toBeVisible()
})

test('locks staged undo during export and ignores a late result after canceling', async ({
  page,
}) => {
  await importSave(page, nativeExportSave())
  await navigate(page, '预设管理')
  for (const [hero, current, slots, staged] of [
    ['追踪者', NATIVE_EXISTING_NAME, 6, 'Pending Wylder'],
    ['守护者', NATIVE_OTHER_HERO_NAME, 1, 'Pending Guardian'],
  ] as const) {
    await selectHero(page, hero)
    await record(page, current, slots)
      .getByRole('button', { name: '编辑名称', exact: true })
      .click()
    const rename = page.getByRole('dialog', { name: /^编辑/ })
    await rename.getByRole('textbox', { name: '预设名称', exact: true }).fill(staged)
    await rename.getByRole('button', { name: '保存', exact: true }).click()
    await expect(record(page, staged, slots)).toBeVisible()
  }

  const exportGate = await page.evaluateHandle(() => {
    const downloads: string[] = []
    let replyType: string | undefined
    let deliverReply: (() => Promise<void>) | undefined
    document.addEventListener(
      'click',
      (event) => {
        if (event.target instanceof HTMLAnchorElement && event.target.download) {
          downloads.push(event.target.download)
        }
      },
      true,
    )

    const postMessage = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, transfer) {
      if (message?.type === 'export') {
        const receive = this.onmessage
        // Hold the real reply on the page side so it can be delivered after Worker termination.
        this.onmessage = (event) => {
          if (event.data?.requestId === message.requestId) {
            replyType = event.data.type
            deliverReply = async () => {
              await receive?.call(this, event)
            }
          } else {
            receive?.call(this, event)
          }
        }
      }
      Reflect.apply(postMessage, this, transfer === undefined ? [message] : [message, transfer])
    }
    return { replyType: () => replyType, deliverReply: () => deliverReply?.(), downloads }
  })

  await navigate(page, '备份与导出')
  const undoRows = page.getByRole('button', { name: /^撤销变更：/ })
  const undoWylder = page.getByRole('button', { name: /^撤销变更：.*Pending Wylder$/ })
  const undoGuardian = page.getByRole('button', { name: /^撤销变更：.*Pending Guardian$/ })
  const undoAll = page.getByRole('button', { name: '全部撤销', exact: true })
  const exportSave = page.getByRole('button', { name: '导出游戏存档', exact: true })
  const cancel = page.getByRole('button', { name: '取消校验', exact: true })
  await expect(undoRows).toHaveCount(2)
  await expect(undoWylder).toBeEnabled()
  await expect(undoGuardian).toBeEnabled()
  await expect(undoAll).toBeEnabled()
  await exportSave.click()
  await expect
    .poll(() => exportGate.evaluate((gate) => gate.replyType()), { timeout: 10_000 })
    .toBe('export-modified')
  await expect(cancel).toBeVisible()
  await expect(undoWylder).toBeDisabled()
  await expect(undoGuardian).toBeDisabled()
  await expect(undoAll).toBeDisabled()

  await cancel.click()
  await expect(page.getByRole('status').filter({ hasText: '已取消导出校验。' })).toBeVisible()
  await expect(undoWylder).toBeEnabled()
  await expect(undoGuardian).toBeEnabled()
  await expect(undoAll).toBeEnabled()
  await undoWylder.click()
  await expect(undoRows).toHaveCount(1)
  await expect(undoGuardian).toBeEnabled()

  await exportGate.evaluate((gate) => gate.deliverReply())
  expect(await exportGate.evaluate((gate) => gate.downloads)).toEqual([])
})
