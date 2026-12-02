import { createHash } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import {
  HANDLE,
  TABLE_COUNT,
  makeSyntheticContainer,
  makeSyntheticSlot,
} from '../../src/domain/save/format.fixture'
import { selectDropdown } from './dropdown'

const FILE_NAME = 'synthetic-draft-scope.sl2'
const FIRST_SLOT = '测试'
const SECOND_SLOT = '合成第二槽'
const FIRST_DRAFT = '原文件第一槽草稿'
const SECOND_DRAFT = '原文件第二槽草稿'
const OTHER_DRAFT = '同名文件第一槽草稿'
const TEMPLATE = '跨存档的筛选模板'

async function navigate(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}

async function importSave(page: Page, buffer: Buffer, name = FILE_NAME) {
  await navigate(page, '工作台')
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer,
  })
  await expect(page.getByText('存档导入成功。', { exact: true })).toBeVisible()
  await navigate(page, '预设管理')
}

test('scopes local drafts to the original file SHA-256 and active slot while keeping templates global', async ({
  page,
}) => {
  const secondSlot = makeSyntheticSlot()
  secondSlot.write(SECOND_SLOT, TABLE_COUNT - 0x5b8, 'utf16le')
  const original = makeSyntheticContainer(makeSyntheticSlot(), secondSlot)
  const alternate = makeSyntheticContainer()
  const originalHash = createHash('sha256').update(original).digest('hex')
  const alternateHash = createHash('sha256').update(alternate).digest('hex')
  expect(alternateHash).not.toBe(originalHash)

  await page.goto('/')
  const history = [
    {
      id: 'original-first',
      name: FIRST_DRAFT,
      sourceSaveFingerprint: originalHash,
      slotId: 'USERDATA_02',
    },
    {
      id: 'original-second',
      name: SECOND_DRAFT,
      sourceSaveFingerprint: originalHash,
      slotId: 'USERDATA_07',
    },
    {
      id: 'alternate-first',
      name: OTHER_DRAFT,
      sourceSaveFingerprint: alternateHash,
      slotId: 'USERDATA_02',
    },
  ].map((draft) => ({
    ...draft,
    heroId: 1,
    vesselId: 1000,
    mode: 'normal',
    orderedSlotAssignments: [
      `${draft.slotId}/${HANDLE.toString(16)}`,
      null,
      null,
      null,
      null,
      null,
    ],
  }))
  await page.evaluate(
    (drafts) =>
      localStorage.setItem('nightreign.planner.v1', JSON.stringify({ drafts, filters: [] })),
    history,
  )
  await page.reload()
  await navigate(page, '预设管理')

  const activeSlot = page.getByRole('combobox', { name: '存档槽', exact: true })
  const template = page.getByRole('button', { name: `删除模板 ${TEMPLATE}`, exact: true })
  const draft = (name: string) => page.getByRole('article', { name, exact: true })
  const loadDraft = (name: string) =>
    draft(name).getByRole('button', { name: '载入本地预设', exact: true })

  async function expectScope(visibleDraft?: string) {
    for (const { name } of history) {
      if (name === visibleDraft) {
        await expect(draft(name)).toBeVisible()
        await expect(loadDraft(name)).toBeEnabled()
      } else {
        await expect(draft(name)).toHaveCount(0)
      }
    }
  }

  await expect(activeSlot).toHaveCount(0)
  await expectScope()

  await importSave(page, original)
  await expect(activeSlot).toHaveText(FIRST_SLOT)
  await expectScope(FIRST_DRAFT)

  await navigate(page, '遗物仓库')
  const positiveInclude = page.getByLabel('正面包含', { exact: true }).and(page.locator('input'))
  await positiveInclude.fill('90123')
  await positiveInclude.press('Enter')
  await page.getByRole('textbox', { name: '筛选模板名称', exact: true }).fill(TEMPLATE)
  await page.getByRole('button', { name: '保存筛选', exact: true }).click()
  await navigate(page, '预设管理')

  await selectDropdown(activeSlot, SECOND_SLOT)
  await expect(activeSlot).toHaveText(SECOND_SLOT)
  await expectScope(SECOND_DRAFT)
  await expect(template).toBeVisible()

  await selectDropdown(activeSlot, FIRST_SLOT)
  await expect(activeSlot).toHaveText(FIRST_SLOT)
  await expectScope(FIRST_DRAFT)

  await importSave(page, alternate)
  await expect(activeSlot).toHaveText(FIRST_SLOT)
  await expectScope(OTHER_DRAFT)
  await navigate(page, '遗物仓库')
  await selectDropdown(page.getByRole('combobox', { name: '载入筛选模板', exact: true }), TEMPLATE)
  await expect(page.getByRole('list', { name: '正面包含已选词条' })).toContainText('#90123')
  await navigate(page, '预设管理')

  await page.reload()
  await expect(activeSlot).toHaveCount(0)
  await expectScope()
  await expect(template).toBeVisible()
  await importSave(page, original, 'renamed-synthetic-draft-scope.sl2')
  await expect(activeSlot).toHaveText(FIRST_SLOT)
  await expectScope(FIRST_DRAFT)
  await selectDropdown(activeSlot, SECOND_SLOT)
  await expect(activeSlot).toHaveText(SECOND_SLOT)
  await expectScope(SECOND_DRAFT)
  await loadDraft(SECOND_DRAFT).click()
  await expect(page.getByRole('button', { name: '普通槽 1', exact: true })).toContainText(
    '普通遗物 #100',
  )
})
