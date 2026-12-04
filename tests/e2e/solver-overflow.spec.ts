import { expect, test, type Page } from '@playwright/test'
import type { SolveInput, SolverRequest } from '../../src/domain/solver'
import { FIXTURE_NAME, plannerSave } from '../fixtures/planner-save'

interface ObservedSolve {
  policy: SolveInput['stackingOverflowPolicy']
  excludedCurses: number[]
}

type ObservedWindow = Window & { observedSolves?: ObservedSolve[] }

function getObservedSolves(page: Page) {
  return page.evaluate(() => (window as ObservedWindow).observedSolves)
}

test('sends the three overflow strategies and only the selected high-risk curse exclusions to the real solver', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const messages: ObservedSolve[] = []
    const host: ObservedWindow = window
    host.observedSolves = messages
    const postMessage = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (
      message: unknown,
      transfer?: Transferable[] | StructuredSerializeOptions,
    ) {
      const request = message as SolverRequest | undefined
      if (request?.type === 'solve') {
        const { stackingOverflowPolicy, targets } = request.input
        const excludedCurses = targets.flatMap(({ selector, excludeRaw }) => {
          if (!excludeRaw || selector.polarity !== 'negative') return []
          if ('effectId' in selector) return [selector.effectId]
          if ('effectIds' in selector) return [...selector.effectIds]
          return []
        })
        messages.push({ policy: stackingOverflowPolicy ?? 'warn', excludedCurses })
      }
      Reflect.apply(postMessage, this, transfer === undefined ? [message] : [message, transfer])
    }
  })
  await page.goto('/')
  await page.getByLabel('选择存档', { exact: true }).setInputFiles({
    name: FIXTURE_NAME,
    mimeType: 'application/octet-stream',
    buffer: plannerSave(),
  })
  await expect(page.getByText('存档导入成功。')).toBeVisible()
  await page
    .getByRole('navigation', { name: '主导航' })
    .getByRole('button', { name: '智能配装' })
    .click()
  const tips = page.getByRole('group', { name: '智能配装操作' })
  const avoidOverflow = tips.getByRole('button', { name: '避开不叠加重复' })
  const excludeHighRisk = tips.getByRole('button', { name: '屏蔽高危负面' })
  await expect(avoidOverflow).toHaveAttribute('aria-pressed', 'false')
  await expect(excludeHighRisk).toHaveAttribute('aria-pressed', 'false')
  const generate = page.getByRole('button', { name: '生成方案', exact: true })
  await generate.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()

  await avoidOverflow.click()
  await excludeHighRisk.click()
  await expect(avoidOverflow).toHaveAttribute('aria-pressed', 'true')
  await expect(excludeHighRisk).toHaveAttribute('aria-pressed', 'true')
  await generate.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()

  await tips.getByLabel('更多求解规则').click()
  const strict = tips.getByRole('checkbox', { name: '严格排除不叠加重复' })
  await strict.check()
  await expect(strict).toBeChecked()
  await generate.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()

  await strict.uncheck()
  await excludeHighRisk.click()
  await generate.click()
  await expect(page.getByText('搜索完成', { exact: true })).toBeVisible()

  const deadly = [6_850_500, 6_850_700, 6_850_800]
  await expect
    .poll(() => getObservedSolves(page))
    .toEqual([
      { policy: 'warn', excludedCurses: [] },
      { policy: 'penalize', excludedCurses: deadly },
      { policy: 'forbid', excludedCurses: deadly },
      { policy: 'penalize', excludedCurses: [] },
    ])
})
