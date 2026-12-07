import { expect, test } from '@playwright/test'
import { interests } from '../src/data/options'
import { driveActivities } from '../src/domain/driveSearch'

for (const [name, viewport] of [
  ['project viewport', undefined],
  ['short mobile', { width: 375, height: 667 }],
  ['narrow mobile', { width: 320, height: 568 }],
  ['scaled desktop frame', { width: 1000, height: 720 }],
] as const) {
  test(`hobby cards scroll above the actions without overlap: ${name}`, async ({ page }) => {
    if (viewport) await page.setViewportSize(viewport)
    // Completing setup must not call a live search provider during this layout test.
    await page.route('**/api/**', (route) => route.fulfill({ status: 503, body: '{}' }))
    await page.goto('/#/onboarding/1')
    const choices = page.getByRole('group', { name: '趣味を選ぶ' })
    const content = page.locator('.hobbies-onboarding .onboarding-content')
    const footer = page.locator('.hobbies-onboarding .onboarding-footer')
    const next = page.getByRole('button', { name: 'ドライブ先を見つける', exact: true })
    const skip = page.getByRole('button', { name: 'スキップ', exact: true })
    await expect(choices).toBeVisible()
    await page.evaluate(() => document.fonts.ready)

    const initialFooter = (await footer.boundingBox())!
    const contentBox = (await content.boundingBox())!
    const mainBox = (await page.locator('#app-scroll').boundingBox())!
    // Also catches WebKit placing a sticky footer in the middle of the scaled phone.
    expect(contentBox.y + contentBox.height).toBeLessThanOrEqual(initialFooter.y + 1)
    expect(mainBox.y + mainBox.height - initialFooter.y - initialFooter.height).toBeLessThan(25)
    // The scaled frame produces fractional pixels in intersection and scroll geometry.
    await expect(next).toBeInViewport({ ratio: 0.99 })
    await expect(skip).toBeInViewport({ ratio: 0.99 })

    for (const hobby of interests) {
      const card = choices.getByRole('button', { name: hobby.name, exact: true })
      await card.scrollIntoViewIfNeeded()
      await expect(card).toBeInViewport({ ratio: 0.99 })
      const cardBox = (await card.boundingBox())!
      expect(cardBox.y).toBeGreaterThanOrEqual(contentBox.y - 2)
      expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(initialFooter.y + 2)
      await card.click()
      await expect(card).toHaveAttribute('aria-pressed', 'true')
      const footerBox = (await footer.boundingBox())!
      expect(Math.abs(footerBox.y - initialFooter.y)).toBeLessThanOrEqual(1)
    }
    expect(await content.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await expect(
      page.getByText(`${interests.length}個の趣味を選択中`, { exact: true }),
    ).toBeVisible()
    const moods = page.getByRole('group', { name: '今日の気分 任意・6つまで' })
    for (const activity of driveActivities.slice(0, 6)) {
      const chip = moods.getByRole('button', { name: activity, exact: true })
      await chip.click()
      await expect(chip).toHaveAttribute('aria-pressed', 'true')
      const chipBox = (await chip.boundingBox())!
      expect(chipBox.y + chipBox.height).toBeLessThanOrEqual(initialFooter.y + 2)
    }
    await expect(
      moods.getByRole('button', { name: driveActivities[6], exact: true }),
    ).toBeDisabled()
    await moods.getByRole('button', { name: driveActivities[0], exact: true }).click()
    await expect(
      moods.getByRole('button', { name: driveActivities[0], exact: true }),
    ).toHaveAttribute('aria-pressed', 'false')
    await expect(moods.getByRole('button', { name: driveActivities[6], exact: true })).toBeEnabled()
    await moods.getByRole('button', { name: '気分をすべて解除', exact: true }).click()
    await expect(moods.locator('[aria-pressed="true"]')).toHaveCount(0)
    expect(await content.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.reload()
    await expect(choices.locator('[aria-pressed="true"]')).toHaveCount(interests.length)
    await expect(next).toBeInViewport({ ratio: 0.99 })
    await next.click()
    await expect(page).toHaveURL(/#\/search\/journey$/)
  })
}
