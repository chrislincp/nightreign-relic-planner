import { expect, test } from '@playwright/test'
import { FIXTURE_NAME, plannerSave } from '../fixtures/planner-save'

const fixture = plannerSave()

interface DeferredParseWindow extends Window {
  deferParse?: boolean
}

test('accepts a dropped save, cancels a subsequent pending parse and retains the prior session', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const postMessage = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, transfer) {
      // Leave the actual Worker pending so the UI's cancellation path is deterministic.
      if ((window as DeferredParseWindow).deferParse && message?.type === 'parse') return
      Reflect.apply(postMessage, this, transfer === undefined ? [message] : [message, transfer])
    }
  })
  await page.goto('/')
  const transfer = await page.evaluateHandle(
    ({ bytes, name }) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/octet-stream' }))
      return data
    },
    { bytes: [...fixture], name: FIXTURE_NAME },
  )
  const dropzone = page.locator('.dropzone')
  await dropzone.dispatchEvent('dragover', { dataTransfer: transfer })
  await expect(dropzone).toHaveClass(/dragging/)
  await dropzone.dispatchEvent('drop', { dataTransfer: transfer })
  await transfer.dispose()
  await expect(page.getByText('存档导入成功。')).toBeVisible()
  await expect(page.getByRole('heading', { name: '导入结果' })).toBeVisible()
  const saveSlot = page.getByRole('combobox', { name: '存档槽', exact: true })
  await expect(saveSlot).toBeVisible()
  const priorSlot = await saveSlot.textContent()
  await page.evaluate(() => {
    ;(window as DeferredParseWindow).deferParse = true
  })
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name: 'synth-cancel.sl2',
    mimeType: 'application/octet-stream',
    buffer: fixture,
  })
  await page.getByRole('button', { name: '取消导入', exact: true }).click()
  await expect(page.getByText('已取消导入。', { exact: true })).toBeVisible()
  await expect(saveSlot).toHaveText(priorSlot!)
  await page.getByRole('navigation').getByRole('button', { name: '遗物仓库', exact: true }).click()
  await expect(page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')).toHaveCount(6)
  const search = page.getByRole('searchbox', { name: '搜索遗物', exact: true })
  await search.fill('Red Delicate Normal relic')
  await expect(page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')).toHaveCount(2)
  await search.fill('红色细小普通遗物')
  await expect(page.getByRole('listbox', { name: '遗物列表' }).getByRole('option')).toHaveCount(2)
})

test('supports drag and keyboard assignment while keeping the curse restriction until explicitly relaxed', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name: FIXTURE_NAME,
    mimeType: 'application/octet-stream',
    buffer: fixture,
  })
  await expect(page.getByText('存档导入成功。')).toBeVisible()
  const nav = page.getByRole('navigation')
  await nav.getByRole('button', { name: '手动配装', exact: true }).click()
  const firstSlot = page.getByRole('button', { name: '普通槽 1', exact: true })
  await firstSlot.click()
  const candidates = page.getByRole('listbox', { name: '遗物列表' })
  const firstRelic = candidates.getByRole('option').first()
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer())
  await firstRelic.dispatchEvent('dragstart', { dataTransfer })
  await firstSlot.dispatchEvent('dragover', { dataTransfer })
  await firstSlot.dispatchEvent('drop', { dataTransfer })
  await dataTransfer.dispose()
  await expect(firstSlot).not.toContainText('空槽位')
  await page.getByRole('button', { name: '普通槽 2', exact: true }).click()
  await candidates.press('ArrowDown')
  await page.getByRole('button', { name: '放入选定槽位', exact: true }).press('Enter')
  await expect(page.getByRole('button', { name: '普通槽 2', exact: true })).not.toContainText(
    '空槽位',
  )

  await nav.getByRole('button', { name: '智能配装', exact: true }).click()
  await page.getByRole('tab', { name: '高级设置', exact: true }).click()
  const ban = page.getByLabel('禁止全部诅咒', { exact: true })
  await ban.check()
  const start = page.getByRole('button', { name: '生成方案', exact: true })
  await start.click()
  await expect(page.getByText('当前规则和范围内没有符合条件的方案')).toBeVisible()
  await expect(ban).toBeHidden()
  await page.getByRole('button', { name: '取消禁止全部诅咒，保留已设惩罚' }).click()
  await expect(page.getByRole('tab', { name: '编辑条件', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(page.getByRole('tab', { name: '高级设置', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(ban).toBeVisible()
  await expect(ban).not.toBeChecked()
  await expect(page.getByRole('alert')).toHaveText('已调整条件，请重新生成方案。')
  await expect(page.getByRole('button', { name: '应用方案', exact: true })).toHaveCount(0)
  await start.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()
})
