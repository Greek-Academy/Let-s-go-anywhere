import { test, expect, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import type { AppState } from '../../../src/state/model'
import { placeLookupQuery } from '../../../src/domain/placeLookup'
// @ts-expect-error Offline provider fixtures, no external calls.
import { runComparison } from '../../spot-comparison/providers.mjs'

const name = '高尾山（検索サンプル）'
const stored = (page: Page): Promise<AppState> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))
async function enter(page: Page, patch: Partial<AppState> = {}) {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['音楽']
  state.discover.search = '以前の検索語'
  state.discover.stationId = '1130208'
  await page.addInitScript(
    (s) => {
      if (!localStorage.getItem('driveplus.mock.v1'))
        localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: { query: async () => ({ state: 'granted' }) },
      })
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(success: (p: unknown) => void) {
            success({
              timestamp: Date.now(),
              coords: { latitude: 35.690921, longitude: 139.700258, accuracy: 20 },
            })
          },
        },
      })
    },
    { ...state, ...patch },
  )
  await page.goto('/#/saved')
}
async function lookup(page: Page) {
  await page.getByRole('button', { name: '場所・リストを探す', exact: true }).click()
  await page.getByRole('searchbox', { name: '場所の名前' }).fill('高尾山')
  await page.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('日本・確認用の所在地')
  await page
    .getByRole('button', { name: /カテゴリーを選んで保存|保存済み・カテゴリーを編集/ })
    .click()
}
async function detail(page: Page) {
  await page.locator('.saved-web-spot .saved-outing > button').first().click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}
async function edit(page: Page, categories: string[]) {
  await page.getByRole('button', { name: 'カテゴリーを編集', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'カテゴリーを編集' })
  const clear = dialog.getByRole('button', { name: 'カテゴリーを未指定にする' })
  if (await clear.isEnabled()) await clear.click()
  for (const category of categories)
    await dialog.getByRole('checkbox', { name: category, exact: true }).check()
  await dialog.getByRole('button', { name: 'カテゴリーを保存', exact: true }).click()
}
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('本人のカテゴリーと保存', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
})

test('name lookup saves multiple personal categories without a visit, persists and edits without searching again', async ({
  page,
}) => {
  const requests: unknown[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) requests.push(r.postDataJSON())
  })
  await enter(page)
  const before = await stored(page)
  await lookup(page)
  await page.getByRole('checkbox', { name: '自然', exact: true }).check()
  await page.getByRole('checkbox', { name: 'アウトドア', exact: true }).check()
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).click()
  await expect(page.locator('.saved-web-spot')).toContainText('自分のカテゴリー：自然・アウトドア')
  await page.reload()
  await expect(page.locator('.saved-web-spot')).toContainText('自然・アウトドア')
  const saved = await stored(page)
  expect(saved.visitedPlaces).toEqual([])
  expect(saved.profile).toEqual(before.profile)
  expect(saved.discover).toEqual(before.discover)
  await detail(page)
  await edit(page, ['温泉'])
  await expect(page.getByRole('region', { name: '本人のカテゴリー' })).toContainText(
    '自分のカテゴリー：温泉',
  )
  await page.reload()
  await expect(page.getByRole('region', { name: '本人のカテゴリー' })).toContainText('温泉')
  const after = await stored(page)
  expect(after.savedWebSpots[0].tags).toEqual(saved.savedWebSpots[0].tags)
  expect(after.savedWebSpots[0].retrievedAt).toBe(saved.savedWebSpots[0].retrievedAt)
  expect(after.visitedPlaces).toEqual([])
  expect(requests).toEqual([placeLookupQuery('高尾山')])
})

test('visits and ratings retain the edited classification after unsaving, reloading and liking the place again', async ({
  page,
}) => {
  await enter(page)
  await lookup(page)
  await page.getByRole('checkbox', { name: '自然', exact: true }).check()
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).click()
  await detail(page)
  await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await page.getByRole('button', { name: '1つ星', exact: true }).click()
  const visit = (await stored(page)).visitedPlaces[0]
  await edit(page, ['温泉'])
  await page.getByRole('button', { name: '行きたいから外す', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('region', { name: '本人のカテゴリー' })).toContainText('温泉')
  expect((await stored(page)).savedWebSpots).toEqual([])
  const retained = (await stored(page)).visitedPlaces[0]
  expect(retained).toMatchObject({ rating: 1, recordedAt: visit.recordedAt })
  expect(retained.kind === 'web' && retained.spot.manualCategories?.values).toEqual(['温泉'])
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).first().click()
  expect((await stored(page)).savedWebSpots[0].manualCategories?.values).toEqual(['温泉'])
  await page.getByRole('button', { name: '行ったところに追加済み・一覧を見る' }).click()
  await expect(page.locator('.visited-list strong')).toHaveText([name])
})

test('a candidate without AI tags can be saved unclassified, classified and cleared on a narrow large-text screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.route('**/api/spot-search/compare', async (route) => {
    const response = await runComparison({ query: route.request().postDataJSON(), demo: true })
    response.spots.forEach((s: Record<string, unknown>) => {
      s.tags = []
    })
    await route.fulfill({ json: response })
  })
  await enter(page, { settings: { ...createInitialState().settings, largeText: true } })
  await lookup(page)
  const dialog = page.getByRole('dialog')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).click()
  await expect(page.locator('.saved-web-spot')).toContainText('自分のカテゴリー：未指定')
  await detail(page)
  await edit(page, ['アウトドア', '温泉'])
  await page.reload()
  await expect(page.getByRole('region', { name: '本人のカテゴリー' })).toContainText(
    '温泉・アウトドア',
  )
  await edit(page, [])
  await page.reload()
  await expect(page.getByRole('region', { name: '本人のカテゴリー' })).toContainText('未指定')
  expect((await stored(page)).savedWebSpots[0].tags).toEqual([])
})

test('re-search and cancelled category edits never duplicate or change the stored place; keyboard focus stays in the dialog', async ({
  page,
}) => {
  await enter(page)
  await lookup(page)
  await page.getByRole('checkbox', { name: '自然', exact: true }).check()
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).click()
  const before = await stored(page)
  await lookup(page)
  await expect(page.getByRole('checkbox', { name: '自然', exact: true })).toBeChecked()
  await page.getByRole('checkbox', { name: '温泉', exact: true }).check()
  await page.getByRole('button', { name: '検索結果に戻る' }).click()
  await page.getByRole('button', { name: '一覧に戻る' }).click()
  expect(await stored(page)).toEqual(before)
  await detail(page)
  const editButton = page.getByRole('button', { name: 'カテゴリーを編集', exact: true })
  await editButton.click()
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press('Tab')
    expect(
      await page.getByRole('dialog').evaluate((el) => el.contains(document.activeElement)),
    ).toBe(true)
  }
  await page.getByRole('checkbox', { name: '温泉', exact: true }).check()
  await page.keyboard.press('Escape')
  await expect(editButton).toBeFocused()
  expect(await stored(page)).toEqual(before)
  await page.goto('/#/saved')
  await lookup(page)
  await page.getByRole('checkbox', { name: '温泉', exact: true }).check()
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).click()
  expect((await stored(page)).savedWebSpots).toHaveLength(1)
})

test('classification affects only the next personal search; usual results and hobby selection remain unchanged', async ({
  page,
}) => {
  const requests: any[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) requests.push(r.postDataJSON())
  })
  await enter(page)
  await lookup(page)
  await page.getByRole('checkbox', { name: '温泉', exact: true }).check()
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: '見つける', exact: true }).click()
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  expect(requests).toHaveLength(3)
  expect(requests[1].drive.hobbies).toEqual(['音楽'])
  expect(requests[2].preferenceTags).toEqual(['温泉'])
  expect(JSON.stringify(requests[2])).not.toMatch(
    /高尾山|manualCategories|updatedAt|rating|savedWebSpots/,
  )
  const panel = page.getByRole('region', { name: 'あなたの好みからのおすすめ' })
  await expect(panel).toBeHidden()
  await page.getByRole('tab', { name: 'あなたへのおすすめ', exact: true }).click()
  await expect(panel).toBeVisible()
  await expect(page.getByRole('tabpanel', { name: '通常検索', exact: true })).toBeHidden()
  await page.getByRole('tab', { name: '通常検索', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  await detail(page)
  await edit(page, ['アウトドア'])
  await page.getByRole('navigation').getByRole('button', { name: '見つける', exact: true }).click()
  expect(requests).toHaveLength(3)
  await page.getByRole('textbox', { name: 'お出かけを検索' }).fill('散歩を楽しみたい')
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  expect(requests).toHaveLength(5)
  expect(requests[4].preferenceTags).toEqual(['アウトドア'])
  expect((await stored(page)).profile.interests).toEqual(['音楽'])
})

test('protected storage prevents category changes and preserves the original data', async ({
  page,
}) => {
  await enter(page, { savedWebSpots: [{ invalid: true }] as unknown as AppState['savedWebSpots'] })
  const raw = await page.evaluate(() => localStorage.getItem('driveplus.mock.v1'))
  await page.getByRole('button', { name: '場所・リストを探す' }).click()
  await page.getByRole('searchbox', { name: '場所の名前' }).fill('高尾山')
  await page.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect(page.getByRole('button', { name: 'カテゴリーを選んで保存' })).toBeDisabled()
  expect(await page.evaluate(() => localStorage.getItem('driveplus.mock.v1'))).toBe(raw)
})
