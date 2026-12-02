import { expect, type Locator } from '@playwright/test'

export async function dropdownList(trigger: Locator) {
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const listId = await trigger.getAttribute('aria-controls')
  expect(listId).toBeTruthy()
  return trigger
    .page()
    .getByRole('listbox')
    .and(trigger.page().locator(`[id="${listId}"]`))
}

export async function openDropdown(trigger: Locator) {
  await trigger.click()
  return dropdownList(trigger)
}

export async function selectDropdown(trigger: Locator, optionName: string) {
  const list = await openDropdown(trigger)
  await list.getByRole('option', { name: optionName, exact: true }).click()
  await expect(list).toBeHidden()
}
