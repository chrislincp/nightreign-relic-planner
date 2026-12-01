import { createDecipheriv, createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import {
  NATIVE_EQUIPPED,
  NATIVE_EXISTING,
  NATIVE_EXISTING_NAME,
  NATIVE_OTHER_HERO_NAME,
  NATIVE_RELIC_IDS,
  NATIVE_ROW_BYTES,
  NATIVE_ROWS_START,
  NATIVE_SLOT_INDEX,
  NATIVE_VESSEL,
  nativeExportSave,
  nativeRelicHandle,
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

function verifyAppend(
  original: Buffer,
  exported: Buffer,
  name: string,
  order: readonly (number | null)[],
  startedAt: number,
  finishedAt: number,
) {
  expect(exported.length).toBe(original.length)
  expect(sha256(exported)).not.toBe(sha256(original))
  const before = openCharacterEntry(original)
  const after = openCharacterEntry(exported)
  expect([after.start, after.end]).toEqual([before.start, before.end])
  expect(exported.subarray(0, before.start).equals(original.subarray(0, before.start))).toBe(true)
  expect(exported.subarray(before.end).equals(original.subarray(before.end))).toBe(true)

  const addedRow = NATIVE_ROWS_START + 2 * NATIVE_ROW_BYTES
  const filetime = after.content.readBigUInt64LE(addedRow + 72)
  expect(filetime % 10_000n).toBe(0n)
  const unixMs = filetime / 10_000n - 11_644_473_600_000n
  expect(unixMs).toBeGreaterThanOrEqual(BigInt(startedAt))
  expect(unixMs).toBeLessThanOrEqual(BigInt(finishedAt))

  const expected = Buffer.from(before.content)
  expected[NATIVE_ROWS_START + 3] = 2
  expected[NATIVE_ROWS_START + NATIVE_ROW_BYTES + 3] = 1
  expected[addedRow] = 1
  expected[addedRow + 1] = 1
  expected.write(name, addedRow + 4, 'utf16le')
  expected.writeUInt32LE(NATIVE_VESSEL, addedRow + 44)
  for (const [slot, relic] of order.entries()) {
    expected.writeUInt32LE(nativeRelicHandle(relic), addedRow + 48 + slot * 4)
  }
  expected.writeBigUInt64LE(filetime, addedRow + 72)
  expect(after.content.length).toBe(expected.length)
  expect(
    after.content.findIndex((value, offset) => value !== expected[offset]),
    'first unexpected character-entry plaintext offset',
  ).toBe(-1)
}

async function navigate(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}

async function importSave(page: Page, path: string) {
  await page.getByLabel('选择存档', { exact: true }).setInputFiles(path)
  await expect(page.getByRole('status').filter({ hasText: /^存档导入成功。$/ })).toBeVisible()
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

function preset(page: Page, name: string) {
  return page
    .getByRole('tabpanel')
    .getByRole('article')
    .filter({ has: page.getByText(name, { exact: true }) })
}

async function selectHero(page: Page, name: string) {
  await page
    .getByRole('tablist', { name: '出击角色' })
    .getByRole('tab', { name, exact: true })
    .click()
}

async function downloadSave(page: Page, buttonName: string, target: string) {
  const button = page.getByRole('button', { name: buttonName, exact: true })
  await expect(button).toBeEnabled()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    button.click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.sl2$/i)
  await download.saveAs(target)
  return readFile(target)
}

const scenarios = [
  { mode: 'ordinary', name: 'E2E Ordinary', order: [0, 1, 2, null, null, null] },
  { mode: 'deep', name: 'E2E Deep', order: [1, 0, 2, 4, 3, 5] },
] as const

for (const { mode, name, order } of scenarios) {
  test(`exports and reimports a modified ${mode} native preset offline`, async ({
    page,
    context,
  }, testInfo) => {
    const input = testInfo.outputPath('synthetic-original.sl2')
    const output = testInfo.outputPath('synthetic-modified.sl2')
    const original = nativeExportSave()
    await writeFile(input, original)

    const requests: string[] = []
    const sockets: string[] = []
    page.on('websocket', (socket) => sockets.push(socket.url()))
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '导入存档副本', exact: true })).toBeVisible()
    context.on('request', (request) => {
      if (/^https?:/.test(request.url())) requests.push(`${request.method()} ${request.url()}`)
    })
    await context.setOffline(true)

    await importSave(page, input)
    await buildLoadout(page, order)
    await navigate(page, '预设管理')
    await selectHero(page, '追踪者')
    await expect(preset(page, NATIVE_EXISTING_NAME)).toContainText('记录 #0')
    await expect(preset(page, name)).toHaveCount(0)
    await expect(page.getByText('此存档槽全部角色 2/100', { exact: true })).toBeVisible()
    await page.getByRole('textbox', { name: '原生预设名称', exact: true }).fill(name)
    await page.getByRole('button', { name: '新增原生预设', exact: true }).click()
    await expect(preset(page, name)).toBeVisible()

    await navigate(page, '备份与导出')
    await expect(page.getByText(sha256(original), { exact: true })).toBeVisible()
    const startedAt = Date.now()
    const exported = await downloadSave(page, '导出游戏存档', output)
    verifyAppend(original, exported, name, order, startedAt, Date.now())
    const backup = await downloadSave(
      page,
      '下载原始备份',
      testInfo.outputPath('synthetic-backup.sl2'),
    )
    expect(backup.equals(original), 'original file as offered by the browser').toBe(true)
    expect((await readFile(input)).equals(original), 'original file on disk').toBe(true)

    // Clear the pending in-memory edit before importing the downloaded file.
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: '关闭存档', exact: true }).click()
    await expect(page.getByRole('heading', { name: '导入存档副本', exact: true })).toBeVisible()
    await importSave(page, output)
    await navigate(page, '备份与导出')
    await expect(page.getByText(sha256(exported), { exact: true })).toBeVisible()
    await navigate(page, '预设管理')
    await expect(page.getByText('此存档槽全部角色 3/100', { exact: true })).toBeVisible()
    await selectHero(page, '守护者')
    await expect(preset(page, NATIVE_OTHER_HERO_NAME)).toContainText('记录 #1')
    await selectHero(page, '追踪者')
    await expect(preset(page, name)).toContainText('记录 #2')
    await preset(page, name).getByRole('button', { name: '载入配装', exact: true }).click()
    await expectLoadout(page, order)
    await navigate(page, '预设管理')
    const existing = preset(page, NATIVE_EXISTING_NAME)
    await expect(existing).toContainText('记录 #0')
    await existing.getByRole('button', { name: '载入配装', exact: true }).click()
    await expectLoadout(page, NATIVE_EXISTING)
    await navigate(page, '预设管理')
    await page.getByText('当前装备', { exact: true }).click()
    await page.getByRole('button', { name: '查看装备', exact: true }).click()
    await expectLoadout(page, NATIVE_EQUIPPED)

    expect(requests, 'HTTP(S) requests during import, export and reimport').toEqual([])
    expect(sockets, 'WebSocket connections').toEqual([])
  })
}
