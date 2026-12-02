import { createDecipheriv, createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page, type TestInfo } from '@playwright/test'
import {
  NATIVE_DUPLICATE_NAME,
  NATIVE_EQUIPPED,
  NATIVE_EXISTING,
  NATIVE_EXISTING_NAME,
  NATIVE_OTHER_HERO_NAME,
  NATIVE_RELIC_IDS,
  NATIVE_REVENANT,
  NATIVE_REVENANT_HERO_HEADER,
  NATIVE_REVENANT_PRESET_NAME,
  NATIVE_REVENANT_RELIC_IDS,
  NATIVE_REVENANT_ROWS_START,
  NATIVE_REVENANT_STARTER_ROW,
  NATIVE_REVENANT_VESSEL_ROW,
  NATIVE_ROW_BYTES,
  NATIVE_ROWS_START,
  NATIVE_SCHOLAR,
  NATIVE_SCHOLAR_PRESET_NAME,
  NATIVE_SLOT_INDEX,
  NATIVE_TWIN,
  NATIVE_VESSEL,
  nativeExportSave,
  nativeRelicHandle,
  revenantSolverSave,
} from '../fixtures/native-export-save'

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

// Read the fixture's BND4 directory and AES-CBC payload using Node crypto.
function openCharacterEntry(bytes: Buffer) {
  expect(bytes.toString('ascii', 0, 4)).toBe('BND4')
  expect(bytes.readUInt32LE(12)).toBe(14)
  const descriptor = 64 + NATIVE_SLOT_INDEX * 32
  const size = bytes.readUInt32LE(descriptor + 8)
  const start = bytes.readUInt32LE(descriptor + 16)
  const end = start + size
  const decipher = createDecipheriv(
    'aes-128-cbc',
    Buffer.from('18f6326605bd178a5524523ac0a0c609', 'hex'),
    bytes.subarray(start, start + 16),
  )
  const payload = Buffer.concat([
    decipher.update(bytes.subarray(start + 16, end)),
    decipher.final(),
  ])
  expect(size - 16 - payload.length).toBe(12)
  const content = payload.subarray(0, -16)
  expect(content.readUInt32LE(0)).toBe(content.length - 4)
  const digest = createHash('md5').update(content.subarray(4)).digest()
  expect(payload.subarray(-16).equals(digest), 'entry MD5 trailer').toBe(true)
  return { content, start, end }
}

function rowOffset(index: number, rowsStart = NATIVE_ROWS_START) {
  return rowsStart + index * NATIVE_ROW_BYTES
}

function verifyNativeExport(
  original: Buffer,
  exported: Buffer,
  updateExpected: (expected: Buffer, decrypted: Buffer) => void,
) {
  expect(exported.length).toBe(original.length)
  expect(sha256(exported)).not.toBe(sha256(original))
  const before = openCharacterEntry(original)
  const after = openCharacterEntry(exported)
  expect([after.start, after.end]).toEqual([before.start, before.end])
  expect(
    exported.subarray(0, before.start).equals(original.subarray(0, before.start)),
    'container directory and entries before target character',
  ).toBe(true)
  expect(
    exported.subarray(before.end).equals(original.subarray(before.end)),
    'all entries after target character',
  ).toBe(true)

  const expected = Buffer.from(before.content)
  updateExpected(expected, after.content)
  expect(after.content.length).toBe(expected.length)
  expect(
    after.content.findIndex((value, offset) => value !== expected[offset]),
    'first unexpected character-entry plaintext offset',
  ).toBe(-1)
}

function writeExpectedName(expected: Buffer, index: number, name: string, rowsStart?: number) {
  const start = rowOffset(index, rowsStart) + 4
  expected.fill(0, start, start + 36)
  expected.write(name, start, 36, 'utf16le')
}

function clearExpectedRow(expected: Buffer, index: number, rowsStart?: number) {
  const row = rowOffset(index, rowsStart)
  expected.fill(0, row, row + NATIVE_ROW_BYTES)
  expected.writeUInt32LE(0xffffffff, row + 44)
}

function writeExpectedDeletion(expected: Buffer, index: number) {
  const row = rowOffset(index)
  expect(expected[row]).toBe(1)
  const rank = expected[row + 3]
  const name = Buffer.from(expected.subarray(row + 4, row + 40))
  clearExpectedRow(expected, index)
  expected[row + 3] = rank
  name.copy(expected, row + 4)
  for (let i = 0; i < 100; i++) {
    const survivor = rowOffset(i)
    if (expected[survivor] === 1 && expected[survivor + 3] > rank) expected[survivor + 3]--
  }
}

function writeExpectedAddition(
  expected: Buffer,
  decrypted: Buffer,
  index: number,
  name: string,
  order: readonly (number | null)[],
  startedAt: number,
  finishedAt: number,
  target: { heroId: number; vesselId: number; rowsStart?: number } = {
    heroId: 1,
    vesselId: NATIVE_VESSEL,
  },
) {
  const addedRow = rowOffset(index, target.rowsStart)
  expect(expected[addedRow]).toBe(0)
  const filetime = decrypted.readBigUInt64LE(addedRow + 72)
  expect(filetime % 10_000n).toBe(0n)
  const unixMs = filetime / 10_000n - 11_644_473_600_000n
  expect(unixMs).toBeGreaterThanOrEqual(BigInt(startedAt))
  expect(unixMs).toBeLessThanOrEqual(BigInt(finishedAt))

  for (let i = 0; i < 100; i++) {
    const row = rowOffset(i, target.rowsStart)
    if (expected[row] === 1) expected[row + 3]++
  }
  clearExpectedRow(expected, index, target.rowsStart)
  expected[addedRow] = 1
  expected[addedRow + 1] = target.heroId
  writeExpectedName(expected, index, name, target.rowsStart)
  expected.writeUInt32LE(target.vesselId, addedRow + 44)
  for (const [slot, relic] of order.entries()) {
    expected.writeUInt32LE(nativeRelicHandle(relic), addedRow + 48 + slot * 4)
  }
  expected.writeBigUInt64LE(filetime, addedRow + 72)
}

async function navigate(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}

async function importSave(page: Page, path: string) {
  await page.getByLabel('选择存档', { exact: true }).setInputFiles(path)
  await expect(page.getByRole('status').filter({ hasText: /^存档导入成功。$/ })).toBeVisible()
}

async function openOffline(page: Page, context: BrowserContext) {
  const requests: string[] = []
  const sockets: string[] = []
  page.on('websocket', (socket) => sockets.push(socket.url()))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '导入存档副本', exact: true })).toBeVisible()
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(`${request.method()} ${request.url()}`)
  })
  await context.setOffline(true)
  return () => {
    expect(requests, 'HTTP(S) requests during import, export and reimport').toEqual([])
    expect(sockets, 'WebSocket connections').toEqual([])
  }
}

async function importOfflineFixture(
  page: Page,
  context: BrowserContext,
  testInfo: TestInfo,
  original: Buffer,
) {
  const input = testInfo.outputPath('synthetic-original.sl2')
  await writeFile(input, original)
  const expectPrivate = await openOffline(page, context)
  await importSave(page, input)
  return { input, original, expectPrivate }
}

function slotButton(page: Page, index: number) {
  const kind = index < 3 ? '普通' : '深夜'
  return page.getByRole('button', { name: `${kind}槽 ${(index % 3) + 1}`, exact: true })
}

function relicLabel(index: number) {
  return `${index < 3 ? '普通' : '深夜'}遗物 #${NATIVE_RELIC_IDS[index]}`
}

async function expectLoadout(page: Page, order: readonly (number | null)[]) {
  await expect(page.getByRole('heading', { name: '手动配装', exact: true })).toBeVisible()
  for (const [slot, relic] of order.entries()) {
    await expect(slotButton(page, slot)).toContainText(
      relic === null ? '空槽位' : relicLabel(relic),
    )
  }
}

async function buildLoadout(page: Page, order: readonly (number | null)[]) {
  await navigate(page, '手动配装')
  for (const [slot, relic] of order.entries()) {
    if (relic === null) continue
    await slotButton(page, slot).click()
    await page
      .getByRole('listbox', { name: '遗物列表' })
      .getByRole('option', { name: new RegExp(relicLabel(relic)) })
      .click()
    await page.getByRole('button', { name: '放入选定槽位', exact: true }).click()
  }
  await expectLoadout(page, order)
}

function preset(page: Page, name: string, index?: number) {
  const records = page
    .getByRole('tabpanel')
    .getByRole('article')
    .filter({ has: page.getByText(name, { exact: true }) })
  return index === undefined
    ? records
    : records.filter({ has: page.getByText(new RegExp(`记录 #${index}(?=\\s|$)`)) })
}

async function selectHero(page: Page, name: string) {
  await page
    .getByRole('tablist', { name: '出击角色' })
    .getByRole('tab', { name, exact: true })
    .click()
}

async function downloadSave(page: Page, buttonName: string, target: string) {
  const button = page.getByRole('button', { name: buttonName, exact: true })
  await expect(button, `save download must be offered: ${buttonName}`).toBeEnabled()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    button.click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.sl2$/i)
  await download.saveAs(target)
  return readFile(target)
}

async function expectTotal(page: Page, total: number) {
  await expect(page.getByText(`此存档槽全部角色 ${total}/100`, { exact: true })).toBeVisible()
}

async function addPreset(page: Page, name: string) {
  await page.getByRole('button', { name: '新增原生预设', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '将当前配装新增为原生预设', exact: true })
  await dialog.getByRole('textbox', { name: '预设名称', exact: true }).fill(name)
  await dialog.getByRole('button', { name: '新增原生预设', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(preset(page, name)).toBeVisible()
}

async function saveLocalPreset(page: Page, name: string) {
  await page.getByRole('textbox', { name: '预设名称', exact: true }).fill(name)
  await page.getByRole('button', { name: '保存预设', exact: true }).click()
  await page.getByRole('button', { name: '前往查看', exact: true }).click()
  const local = page.getByRole('article', { name, exact: true })
  await expect(local.getByText('本地', { exact: true })).toBeVisible()
}

async function stageLocalPreset(page: Page, localName: string, gameName: string) {
  const local = page.getByRole('article', { name: localName, exact: true })
  await local.getByRole('button', { name: '加入游戏预设', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `将「${localName}」加入游戏预设` })
  const gameInput = dialog.getByRole('textbox', { name: '预设名称', exact: true })
  await expect(gameInput).toHaveValue('')
  const stage = dialog.getByRole('button', { name: '加入游戏预设', exact: true })
  await expect(stage).toBeDisabled()
  await gameInput.fill(gameName)
  await stage.click()
  await expect(dialog).toBeHidden()
  await expect(preset(page, gameName).getByText('待导出', { exact: true })).toBeVisible()
  await expect(local.getByText('本地', { exact: true })).toBeVisible()
}

async function renamePreset(page: Page, index: number, name: string, newName: string) {
  await preset(page, name, index).getByRole('button', { name: '编辑名称', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `编辑「${name}（记录 #${index}）」的名称` })
  const input = dialog.getByRole('textbox', { name: '预设名称', exact: true })
  await expect(input).toHaveValue(name)
  await input.fill(newName)
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  await expect(save).toBeEnabled()
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(preset(page, newName, index)).toBeVisible()
}

async function deletePreset(page: Page, index: number, name: string) {
  await preset(page, name, index).getByRole('button', { name: '删除', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `删除「${name}（记录 #${index}）」？` })
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(dialog).toBeHidden()
}

async function reimportSave(page: Page, path: string, exported: Buffer, hero = '追踪者') {
  await page.getByRole('button', { name: '关闭存档', exact: true }).click()
  const closeDialog = page.getByRole('dialog', { name: '关闭当前存档？', exact: true })
  if (await closeDialog.isVisible()) {
    await closeDialog.getByRole('button', { name: '关闭存档', exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: '导入存档副本', exact: true })).toBeVisible()
  await importSave(page, path)
  await navigate(page, '备份与导出')
  await expect(page.getByText(sha256(exported), { exact: true })).toBeVisible()
  await navigate(page, '预设管理')
  await selectHero(page, hero)
}

async function expectOriginalBackup(
  page: Page,
  input: string,
  original: Buffer,
  backupPath: string,
) {
  await expect(page.getByText(sha256(original), { exact: true })).toBeVisible()
  const backup = await downloadSave(page, '下载原始备份', backupPath)
  expect(backup.equals(original), 'original file as offered by the browser').toBe(true)
  expect((await readFile(input)).equals(original), 'original file on disk').toBe(true)
}

async function expectPresetLoadout(
  page: Page,
  index: number,
  name: string,
  order: readonly (number | null)[],
) {
  await preset(page, name, index).getByRole('button', { name: '载入配装', exact: true }).click()
  await expectLoadout(page, order)
  await navigate(page, '预设管理')
}

async function expectCurrentEquipment(page: Page) {
  await page.getByText('当前装备', { exact: true }).click()
  await page.getByRole('button', { name: '查看装备', exact: true }).click()
  await expectLoadout(page, NATIVE_EQUIPPED)
}

const scenarios = [
  { mode: 'ordinary', name: 'E2E Ordinary', order: [0, 1, 2, null, null, null] },
  { mode: 'deep', name: 'E2E Deep', order: [1, 0, 2, 4, 3, 5] },
] as const

const revenantLocalName = '复仇者离线配装'
const revenantGameName = 'Revenant Build'
const revenantWriteWarning = /尚不能确认复仇者的游戏预设写入资格/

function expectRevenantSource(original: Buffer, withVesselEquipment: boolean) {
  const { content } = openCharacterEntry(original)
  const hero = NATIVE_REVENANT_HERO_HEADER
  const starter = NATIVE_REVENANT_STARTER_ROW
  const chalice = NATIVE_REVENANT_VESSEL_ROW
  const oldPreset = NATIVE_REVENANT_ROWS_START
  expect(content[hero]).toBe(NATIVE_REVENANT.heroId)
  expect(content[hero + 1], 'selected native preset').toBe(0xff)
  expect(content.readUInt32LE(hero + 4)).toBe(content.readUInt32LE(starter))
  expect(content.readUInt32LE(starter)).toBe(6000)
  expect(content.subarray(starter + 4, starter + 28)).toEqual(Buffer.alloc(24))
  expect(content.readUInt32LE(chalice)).toBe(NATIVE_REVENANT.vesselId)
  const equipment = Buffer.alloc(24)
  if (withVesselEquipment) equipment.writeUInt32LE(nativeRelicHandle(0))
  expect(content.subarray(chalice + 4, chalice + 28)).toEqual(equipment)
  expect(content[oldPreset]).toBe(1)
  expect(content[oldPreset + 1]).toBe(NATIVE_REVENANT.heroId)
  expect(content.readUInt32LE(oldPreset + 44)).toBe(NATIVE_REVENANT.vesselId)
  expect(content.readUInt32LE(oldPreset + 56)).toBe(nativeRelicHandle(2))
}

async function solveRevenant(page: Page) {
  await navigate(page, '预设管理')
  await selectHero(page, '复仇者')
  await expectTotal(page, 1)
  const old = preset(page, NATIVE_REVENANT_PRESET_NAME, 0)
  await expect(old).toContainText('复仇者 · 追忆容器 · 已填 1 槽')
  await expect(old).not.toContainText('游戏当前选中')
  await navigate(page, '智能配装')
  await page
    .locator('label')
    .filter({ has: page.getByRole('radio', { name: '复仇者', exact: true }) })
    .click()
  await page.getByRole('button', { name: '生成方案', exact: true }).click()
  return page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: /复仇者 · 追忆容器/ }) })
    .first()
}

async function expectRevenantLoadout(page: Page) {
  await expect(page.getByRole('heading', { name: '手动配装', exact: true })).toBeVisible()
  await expect(page.getByRole('radio', { name: '复仇者', exact: true })).toBeChecked()
  await expect(
    page.getByRole('button', { name: '复仇者 · 追忆容器', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  for (const [slot, itemId] of NATIVE_REVENANT_RELIC_IDS.entries()) {
    await expect(slotButton(page, slot)).toContainText(`普通遗物 #${itemId}`)
  }
}

test('exports and reimports a solved Revenant preset with independent chalice equipment', async ({
  page,
  context,
}, testInfo) => {
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    revenantSolverSave(true),
  )
  expectRevenantSource(original, true)
  const result = await solveRevenant(page)
  const apply = result.getByRole('button', { name: '应用方案', exact: true })
  await expect(apply).toBeEnabled()
  await expect(result.getByText(/游戏预设预检未通过/)).toHaveCount(0)
  await apply.click()
  await expectRevenantLoadout(page)
  await saveLocalPreset(page, revenantLocalName)
  const startedAt = Date.now()
  await stageLocalPreset(page, revenantLocalName, revenantGameName)
  await expectTotal(page, 2)

  await navigate(page, '备份与导出')
  const path = testInfo.outputPath('synthetic-revenant.sl2')
  const exported = await downloadSave(page, '导出游戏存档', path)
  verifyNativeExport(original, exported, (expected, decrypted) => {
    writeExpectedAddition(
      expected,
      decrypted,
      1,
      revenantGameName,
      [0, 1, 2, null, null, null],
      startedAt,
      Date.now(),
      { ...NATIVE_REVENANT, rowsStart: NATIVE_REVENANT_ROWS_START },
    )
  })
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))

  await reimportSave(page, path, exported, '复仇者')
  await expectTotal(page, 2)
  await expect(preset(page, NATIVE_REVENANT_PRESET_NAME, 0)).toContainText('已填 1 槽')
  const added = preset(page, revenantGameName, 1)
  await expect(added.getByText('游戏原生', { exact: true })).toBeVisible()
  await added.getByRole('button', { name: '载入配装', exact: true }).click()
  await expectRevenantLoadout(page)
  expectPrivate()
})

test('warns before applying a solved Revenant preset backed only by ownership and history', async ({
  page,
  context,
}, testInfo) => {
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    revenantSolverSave(false),
  )
  expectRevenantSource(original, false)
  const result = await solveRevenant(page)
  const apply = result.getByRole('button', { name: '应用方案', exact: true })
  await expect(result.getByText(revenantWriteWarning)).toBeVisible()
  await expect(apply).toHaveAccessibleDescription(revenantWriteWarning)
  await expect(apply).toBeEnabled()
  await apply.click()
  await saveLocalPreset(page, revenantLocalName)

  const local = page.getByRole('article', { name: revenantLocalName, exact: true })
  await local.getByRole('button', { name: '加入游戏预设', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `将「${revenantLocalName}」加入游戏预设` })
  await dialog.getByRole('textbox', { name: '预设名称', exact: true }).fill(revenantGameName)
  await dialog.getByRole('button', { name: '加入游戏预设', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText(revenantWriteWarning)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expectTotal(page, 1)
  await expect(preset(page, revenantGameName)).toHaveCount(0)

  await navigate(page, '备份与导出')
  await expect(page.getByRole('button', { name: '导出游戏存档', exact: true })).toBeDisabled()
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))
  expectPrivate()
})

for (const { mode, name, order } of scenarios) {
  test(`exports and reimports a modified ${mode} native preset offline`, async ({
    page,
    context,
  }, testInfo) => {
    const output = testInfo.outputPath('synthetic-modified.sl2')
    const { input, original, expectPrivate } = await importOfflineFixture(
      page,
      context,
      testInfo,
      nativeExportSave(),
    )
    await buildLoadout(page, order)
    await navigate(page, '预设管理')
    await selectHero(page, '追踪者')
    await expect(preset(page, NATIVE_EXISTING_NAME)).toContainText('记录 #0')
    await expect(preset(page, name)).toHaveCount(0)
    await expectTotal(page, 2)
    await addPreset(page, name)

    await navigate(page, '备份与导出')
    const startedAt = Date.now()
    const exported = await downloadSave(page, '导出游戏存档', output)
    verifyNativeExport(original, exported, (expected, decrypted) => {
      writeExpectedAddition(expected, decrypted, 2, name, order, startedAt, Date.now())
    })
    await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))

    await reimportSave(page, output, exported)
    await expectTotal(page, 3)
    await selectHero(page, '守护者')
    await expect(preset(page, NATIVE_OTHER_HERO_NAME)).toContainText('记录 #1')
    await selectHero(page, '追踪者')
    await expectPresetLoadout(page, 2, name, order)
    await expectPresetLoadout(page, 0, NATIVE_EXISTING_NAME, NATIVE_EXISTING)
    await expectCurrentEquipment(page)
    expectPrivate()
  })
}

test('stages the selected local preset for export without replacing the current loadout', async ({
  page,
  context,
}, testInfo) => {
  const localName = '本地测试配装'
  const gameName = 'Local to Game'
  const order = [1, 0, 2, 4, 3, 5] as const
  const output = testInfo.outputPath('synthetic-from-local.sl2')
  const { original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(),
  )
  await buildLoadout(page, order)
  await saveLocalPreset(page, localName)
  await expectTotal(page, 2)

  await navigate(page, '备份与导出')
  await expect(page.getByRole('button', { name: '导出游戏存档', exact: true })).toBeDisabled()
  await navigate(page, '预设管理')
  await expectCurrentEquipment(page)
  await navigate(page, '预设管理')

  await stageLocalPreset(page, localName, gameName)
  await expectTotal(page, 3)

  await navigate(page, '备份与导出')
  const startedAt = Date.now()
  const exported = await downloadSave(page, '导出游戏存档', output)
  verifyNativeExport(original, exported, (expected, decrypted) => {
    writeExpectedAddition(expected, decrypted, 2, gameName, order, startedAt, Date.now())
  })
  await reimportSave(page, output, exported)
  await expectPresetLoadout(page, 2, gameName, order)
  await expectCurrentEquipment(page)
  expectPrivate()
})

test('exports a local Scholar preset with an empty selected starter loadout offline', async ({
  page,
  context,
}, testInfo) => {
  const localName = '学者离线预设'
  const gameName = 'Scholar Local'
  const starter = '学者 · 初始容器'
  const empty = [null, null, null, null, null, null]
  const order = [0, null, null, null, null, null]
  const output = testInfo.outputPath('synthetic-scholar.sl2')
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(2, { selectedScholar: true }),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '学者')
  await expectTotal(page, 3)
  const selected = preset(page, NATIVE_SCHOLAR_PRESET_NAME, 2)
  await expect(selected).toContainText(`${starter} · 已填 0 槽`)
  await expect(selected).toContainText('游戏当前选中')
  await expect(preset(page, gameName)).toHaveCount(0)
  await expectPresetLoadout(page, 2, NATIVE_SCHOLAR_PRESET_NAME, empty)

  await buildLoadout(page, order)
  await expect(page.getByRole('radio', { name: '学者', exact: true })).toBeChecked()
  await expect(page.getByRole('button', { name: starter, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await saveLocalPreset(page, localName)
  await selectHero(page, '追踪者')
  await expectCurrentEquipment(page)
  await navigate(page, '预设管理')
  await selectHero(page, '学者')
  await stageLocalPreset(page, localName, gameName)
  await expectTotal(page, 4)
  await expect(selected).toContainText('游戏当前选中')

  await navigate(page, '手动配装')
  await expect(page.getByRole('radio', { name: '追踪者', exact: true })).toBeChecked()
  await expectLoadout(page, NATIVE_EQUIPPED)
  await navigate(page, '备份与导出')
  const startedAt = Date.now()
  const exported = await downloadSave(page, '导出游戏存档', output)
  verifyNativeExport(original, exported, (expected, decrypted) => {
    writeExpectedAddition(
      expected,
      decrypted,
      3,
      gameName,
      order,
      startedAt,
      Date.now(),
      NATIVE_SCHOLAR,
    )
  })
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))

  await reimportSave(page, output, exported, '学者')
  await expectTotal(page, 4)
  await expect(preset(page, gameName, 3).getByText('游戏原生', { exact: true })).toBeVisible()
  await expect(selected).toContainText('游戏当前选中')
  await expectPresetLoadout(page, 3, gameName, order)
  await expectPresetLoadout(page, 2, NATIVE_SCHOLAR_PRESET_NAME, empty)
  await selectHero(page, '追踪者')
  await expectCurrentEquipment(page)
  expectPrivate()
})

test('renames only the chosen same-name physical record and reimports all 43 presets', async ({
  page,
  context,
}, testInfo) => {
  const output = testInfo.outputPath('synthetic-renamed.sl2')
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(43),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expectTotal(page, 43)
  await expect(preset(page, NATIVE_DUPLICATE_NAME)).toHaveCount(2)
  const newName = 'New-2'
  await renamePreset(page, 2, NATIVE_DUPLICATE_NAME, newName)
  await expect(preset(page, NATIVE_DUPLICATE_NAME, 3)).toBeVisible()

  await navigate(page, '备份与导出')
  const exported = await downloadSave(page, '导出游戏存档', output)
  verifyNativeExport(original, exported, (expected) => writeExpectedName(expected, 2, newName))
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))

  await reimportSave(page, output, exported)
  await expectTotal(page, 43)
  await expect(preset(page, NATIVE_DUPLICATE_NAME)).toHaveCount(1)
  await expectPresetLoadout(page, 2, newName, NATIVE_EXISTING)
  await expectPresetLoadout(page, 3, NATIVE_DUPLICATE_NAME, NATIVE_TWIN)
  await expectCurrentEquipment(page)
  expectPrivate()
})

test('deletes an unselected middle record and exports again from the sparse reimport', async ({
  page,
  context,
}, testInfo) => {
  const deletedPath = testInfo.outputPath('synthetic-deleted.sl2')
  const editedPath = testInfo.outputPath('synthetic-sparse-edited.sl2')
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(43),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expectTotal(page, 43)
  await deletePreset(page, 2, NATIVE_DUPLICATE_NAME)
  await expectTotal(page, 42)
  await expect(preset(page, NATIVE_DUPLICATE_NAME, 2)).toHaveCount(0)
  await expect(preset(page, NATIVE_DUPLICATE_NAME, 3)).toBeVisible()

  await navigate(page, '备份与导出')
  const deleted = await downloadSave(page, '导出游戏存档', deletedPath)
  verifyNativeExport(original, deleted, (expected) => writeExpectedDeletion(expected, 2))
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))

  await reimportSave(page, deletedPath, deleted)
  await expectTotal(page, 42)
  await expect(preset(page, NATIVE_DUPLICATE_NAME)).toHaveCount(1)
  await expect(preset(page, NATIVE_DUPLICATE_NAME, 2)).toHaveCount(0)
  await selectHero(page, '守护者')
  await expect(preset(page, 'Selected Guardian', 4)).toContainText('游戏当前选中')
  await selectHero(page, '追踪者')
  await expectPresetLoadout(page, 3, NATIVE_DUPLICATE_NAME, NATIVE_TWIN)
  const sparseRename = 'Sparse Twin'
  const sparseAdd = 'Sparse New'
  await renamePreset(page, 3, NATIVE_DUPLICATE_NAME, sparseRename)
  await addPreset(page, sparseAdd)
  await navigate(page, '备份与导出')
  const startedAt = Date.now()
  const edited = await downloadSave(page, '导出游戏存档', editedPath)
  verifyNativeExport(deleted, edited, (expected, decrypted) => {
    writeExpectedName(expected, 3, sparseRename)
    writeExpectedAddition(expected, decrypted, 2, sparseAdd, NATIVE_TWIN, startedAt, Date.now())
  })
  await expectOriginalBackup(
    page,
    deletedPath,
    deleted,
    testInfo.outputPath('synthetic-sparse-backup.sl2'),
  )

  await reimportSave(page, editedPath, edited)
  await expectTotal(page, 43)
  await expect(preset(page, NATIVE_DUPLICATE_NAME)).toHaveCount(0)
  await expectPresetLoadout(page, 3, sparseRename, NATIVE_TWIN)
  await expectPresetLoadout(page, 2, sparseAdd, NATIVE_TWIN)
  await expectCurrentEquipment(page)
  expectPrivate()
})

test('exports one delete, rename and add batch from a full slot and reimports all changes @production', async ({
  page,
  context,
}, testInfo) => {
  const output = testInfo.outputPath('synthetic-batch.sl2')
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(100),
  )
  const order = [1, 0, 2, 4, 3, 5]
  await buildLoadout(page, order)
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expectTotal(page, 100)
  await expect(page.getByRole('button', { name: '新增原生预设', exact: true })).toHaveCount(0)
  await deletePreset(page, 2, NATIVE_DUPLICATE_NAME)
  await expectTotal(page, 99)
  const renamed = 'Batch Twin'
  await renamePreset(page, 3, NATIVE_DUPLICATE_NAME, renamed)
  const added = 'Batch New'
  await addPreset(page, added)
  await expectTotal(page, 100)
  await expect(page.getByRole('button', { name: '新增原生预设', exact: true })).toHaveCount(0)

  await navigate(page, '备份与导出')
  const startedAt = Date.now()
  const exported = await downloadSave(page, '导出游戏存档', output)
  verifyNativeExport(original, exported, (expected, decrypted) => {
    writeExpectedDeletion(expected, 2)
    writeExpectedName(expected, 3, renamed)
    // At capacity the deleted row is the only free physical record.
    writeExpectedAddition(expected, decrypted, 2, added, order, startedAt, Date.now())
  })
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))

  await reimportSave(page, output, exported)
  await expectTotal(page, 100)
  await expect(preset(page, NATIVE_DUPLICATE_NAME)).toHaveCount(0)
  await expectPresetLoadout(page, 2, added, order)
  await expectPresetLoadout(page, 3, renamed, NATIVE_TWIN)
  await expect(preset(page, 'Synthetic #99', 99)).toBeVisible()
  await expectCurrentEquipment(page)
  expectPrivate()
})

test('user action order determines the physical row for a dense add and an original deletion', async ({
  browser,
  baseURL,
}, testInfo) => {
  const original = nativeExportSave(6)
  const added = 'Ordered Add'
  for (const sequence of ['delete then add', 'add then delete'] as const) {
    await test.step(sequence, async () => {
      const page = await browser.newPage({ baseURL, serviceWorkers: 'block' })
      try {
        const { input, expectPrivate } = await importOfflineFixture(
          page,
          page.context(),
          testInfo,
          original,
        )
        await navigate(page, '预设管理')
        await selectHero(page, '追踪者')
        await expectPresetLoadout(page, 3, NATIVE_DUPLICATE_NAME, NATIVE_TWIN)
        const addFirst = sequence === 'add then delete'
        if (addFirst) await addPreset(page, added)
        await deletePreset(page, 2, NATIVE_DUPLICATE_NAME)
        if (!addFirst) await addPreset(page, added)
        await expectTotal(page, 6)

        await navigate(page, '备份与导出')
        const output = testInfo.outputPath(`${sequence}.sl2`)
        const startedAt = Date.now()
        const exported = await downloadSave(page, '导出游戏存档', output)
        const addedIndex = addFirst ? 6 : 2
        verifyNativeExport(original, exported, (expected, decrypted) => {
          expect(
            [decrypted[rowOffset(2)], decrypted[rowOffset(6)]],
            `occupied flags at the original row and the first unused tail row after ${sequence}`,
          ).toEqual(addFirst ? [0, 1] : [1, 0])
          if (!addFirst) writeExpectedDeletion(expected, 2)
          writeExpectedAddition(
            expected,
            decrypted,
            addedIndex,
            added,
            NATIVE_TWIN,
            startedAt,
            Date.now(),
          )
          if (addFirst) writeExpectedDeletion(expected, 2)
        })
        await expectOriginalBackup(
          page,
          input,
          original,
          testInfo.outputPath(`${sequence}-backup.sl2`),
        )
        await reimportSave(page, output, exported)
        await expectTotal(page, 6)
        await expectPresetLoadout(page, addedIndex, added, NATIVE_TWIN)
        await expect(preset(page, NATIVE_DUPLICATE_NAME, 3)).toBeVisible()
        expectPrivate()
      } finally {
        await page.close()
      }
    })
  }
})

test('user action order preserves the renamed UTF-16 name in the deleted physical row', async ({
  page,
  context,
}, testInfo) => {
  const { original, input, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(6),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  const renamed = 'QA-2'
  await renamePreset(page, 2, NATIVE_DUPLICATE_NAME, renamed)
  await deletePreset(page, 2, renamed)
  await expectTotal(page, 5)

  await navigate(page, '备份与导出')
  const output = testInfo.outputPath('synthetic-renamed-then-deleted.sl2')
  const exported = await downloadSave(page, '导出游戏存档', output)
  verifyNativeExport(original, exported, (expected, decrypted) => {
    writeExpectedName(expected, 2, renamed)
    writeExpectedDeletion(expected, 2)
    const start = rowOffset(2) + 4
    expect(decrypted.subarray(start, start + 36), 'complete name buffer in the tombstone').toEqual(
      expected.subarray(start, start + 36),
    )
  })
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))
  await reimportSave(page, output, exported)
  await expectTotal(page, 5)
  await expect(preset(page, renamed)).toHaveCount(0)
  await expect(preset(page, NATIVE_DUPLICATE_NAME)).toHaveCount(1)
  await expectPresetLoadout(page, 3, NATIVE_DUPLICATE_NAME, NATIVE_TWIN)
  expectPrivate()
})

test('reuses an exact trailing tombstone to restore the dense layout', async ({
  page,
  context,
}, testInfo) => {
  const output = testInfo.outputPath('synthetic-tail-reused.sl2')
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(6),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expectPresetLoadout(page, 3, NATIVE_DUPLICATE_NAME, NATIVE_TWIN)
  await deletePreset(page, 5, 'Synthetic #5')
  const added = 'Tail New'
  await addPreset(page, added)
  await expectTotal(page, 6)

  await navigate(page, '备份与导出')
  const startedAt = Date.now()
  const exported = await downloadSave(page, '导出游戏存档', output)
  verifyNativeExport(original, exported, (expected, decrypted) => {
    writeExpectedDeletion(expected, 5)
    writeExpectedAddition(expected, decrypted, 5, added, NATIVE_TWIN, startedAt, Date.now())
  })
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))
  await reimportSave(page, output, exported)
  await expectTotal(page, 6)
  await expect(preset(page, 'Synthetic #5')).toHaveCount(0)
  await expectPresetLoadout(page, 5, added, NATIVE_TWIN)
  await expectCurrentEquipment(page)
  expectPrivate()
})

test('preflights future holes across the batch and allows rename and delete on a multi-hole reimport', async ({
  page,
  context,
}, testInfo) => {
  const holesPath = testInfo.outputPath('synthetic-two-holes.sl2')
  const editedPath = testInfo.outputPath('synthetic-holes-edited.sl2')
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(43),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expectPresetLoadout(page, 3, NATIVE_DUPLICATE_NAME, NATIVE_TWIN)
  await deletePreset(page, 2, NATIVE_DUPLICATE_NAME)
  await deletePreset(page, 3, NATIVE_DUPLICATE_NAME)
  await expectTotal(page, 41)
  await addPreset(page, 'Blocked Add')
  await expectTotal(page, 42)

  await navigate(page, '备份与导出')
  const exportButton = page.getByRole('button', { name: '导出游戏存档', exact: true })
  await expect(page.getByText(/记录 #2 · 删除 /)).toBeVisible()
  await expect(page.getByText(/记录 #3 · 删除 /)).toBeVisible()
  await expect(page.getByText(/新增 Blocked Add/)).toBeVisible()
  await expect(
    exportButton,
    'both pending deletions must count toward the hole limit',
  ).toBeDisabled()
  await expect(page.getByText(/空洞|空行/)).toBeVisible()
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))

  // Removing the staged addition leaves the two independently eligible deletions.
  await navigate(page, '预设管理')
  await preset(page, 'Blocked Add').getByRole('button', { name: '删除', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确认删除', exact: true }).click()
  await expectTotal(page, 41)
  await navigate(page, '备份与导出')
  const holes = await downloadSave(page, '导出游戏存档', holesPath)
  verifyNativeExport(original, holes, (expected) => {
    writeExpectedDeletion(expected, 2)
    writeExpectedDeletion(expected, 3)
  })

  await reimportSave(page, holesPath, holes)
  await expectTotal(page, 41)
  await expect(preset(page, NATIVE_DUPLICATE_NAME)).toHaveCount(0)
  const renamed = 'Sparse Survivor'
  await renamePreset(page, 5, 'Synthetic #5', renamed)
  await deletePreset(page, 6, 'Synthetic #6')
  await navigate(page, '备份与导出')
  const edited = await downloadSave(page, '导出游戏存档', editedPath)
  verifyNativeExport(holes, edited, (expected) => {
    writeExpectedName(expected, 5, renamed)
    writeExpectedDeletion(expected, 6)
  })

  await reimportSave(page, editedPath, edited)
  await expectTotal(page, 40)
  await expect(preset(page, 'Synthetic #6')).toHaveCount(0)
  await expectPresetLoadout(page, 5, renamed, NATIVE_EQUIPPED)
  await expectCurrentEquipment(page)
  expectPrivate()
})

test('refuses to stage deletion of selected physical rows and allows independent rows', async ({
  page,
  context,
}, testInfo) => {
  const { expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(43),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  const selected = preset(page, NATIVE_EXISTING_NAME, 0)
  await expect(selected).toContainText('游戏当前选中')
  await expect(selected.getByRole('button', { name: '删除', exact: true })).toBeDisabled()
  const independent = preset(page, NATIVE_DUPLICATE_NAME, 2)
  await expect(independent.getByRole('button', { name: '删除', exact: true })).toBeEnabled()
  await selectHero(page, '守护者')
  const selectedGuardian = preset(page, 'Selected Guardian', 4)
  await expect(selectedGuardian).toContainText('游戏当前选中')
  await expect(selectedGuardian.getByRole('button', { name: '删除', exact: true })).toBeDisabled()
  expectPrivate()
})

test('keeps the original and blocks the entire batch when one deletion has opaque bytes', async ({
  page,
  context,
}, testInfo) => {
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(43),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  const renamed = 'Pending Twin'
  await renamePreset(page, 3, NATIVE_DUPLICATE_NAME, renamed)
  await navigate(page, '备份与导出')
  const exportButton = page.getByRole('button', { name: '导出游戏存档', exact: true })
  await expect(exportButton).toBeEnabled()
  await navigate(page, '预设管理')
  await selectHero(page, '守护者')
  await deletePreset(page, 1, NATIVE_OTHER_HERO_NAME)

  await navigate(page, '备份与导出')
  await expect(page.getByText(/记录 #1 · 删除 /)).toBeVisible()
  await expect(page.getByText(/记录 #3 · .*→ Pending Twin/)).toBeVisible()
  await expect(exportButton).toBeDisabled()
  await expect(page.getByText(/未知的保留字节/)).toBeVisible()
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))
  expectPrivate()
})

test('preflight refuses addition when an apparent empty row has an unknown shape', async ({
  page,
  context,
}, testInfo) => {
  const { input, original, expectPrivate } = await importOfflineFixture(
    page,
    context,
    testInfo,
    nativeExportSave(2, { opaqueEmptyRow: 2 }),
  )
  await navigate(page, '预设管理')
  await selectHero(page, '追踪者')
  await expectTotal(page, 2)
  await expectPresetLoadout(page, 0, NATIVE_EXISTING_NAME, NATIVE_EXISTING)
  await addPreset(page, 'Blocked Add')
  await navigate(page, '备份与导出')
  await expect(page.getByText(/新增 Blocked Add/)).toBeVisible()
  await expect(page.getByRole('button', { name: '导出游戏存档', exact: true })).toBeDisabled()
  await expectOriginalBackup(page, input, original, testInfo.outputPath('synthetic-backup.sl2'))
  expectPrivate()
})
