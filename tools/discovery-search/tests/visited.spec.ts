import { test, expect, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import { placeLookupQuery } from '../../../src/domain/placeLookup'
import { parseWebSearchResult } from '../../../src/domain/webSearch'
// @ts-expect-error Offline provider fixtures, no external calls.
import { runComparison } from '../../spot-comparison/providers.mjs'

const query = placeLookupQuery('高尾山')
const name = '高尾山（検索サンプル）'
test('lookup decoder accepts matching queries and rejects mixed origins or purposes', async () => {
  const result = await runComparison({ query, demo: true })
  expect((await parseWebSearchResult(result, query)).spots[0].name).toBe(name)
  await expect(
    parseWebSearchResult({ ...result, query: { ...query, stationId: '1130208' } }, query),
  ).rejects.toThrow()
  await expect(
    parseWebSearchResult({ ...result, query: { ...query, purpose: undefined } }, query),
  ).rejects.toThrow()
})
async function enter(page: Page) {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['自然', '音楽']
  state.discover.search = 'ホームの検索語'
  state.discover.stationId = '1130208'
  await page.addInitScript((s) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
  }, state)
  await page.goto('/#/visited')
  await page.getByRole('button', { name: '場所を検索して追加', exact: true }).click()
}
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('場所名検索と自分の評価', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
})

test('search a place without likes, select it, rate it and reopen after reload through the real demo server', async ({
  page,
}) => {
  const requests: unknown[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) requests.push(r.postDataJSON())
  })
  await enter(page)
  const dialog = page.getByRole('dialog', { name: '行った場所を検索' })
  await dialog.getByRole('searchbox', { name: '場所の名前' }).fill('高尾山')
  expect(requests).toHaveLength(0)
  await dialog.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect(dialog.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(dialog).toContainText('日本・確認用の所在地')
  expect(requests).toEqual([query])
  await dialog.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '追加済み', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: '一覧に戻る' }).click()
  const rating = page.getByRole('group', { name: `${name}の自分の評価` })
  await rating.getByRole('button', { name: '4つ星' }).click()
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('driveplus.mock.v1')!).visitedPlaces[0].rating,
      ),
    )
    .toBe(4)
  await page.reload()
  await expect(rating).toContainText('4 / 5')
  await page.getByRole('button', { name: `${name}の詳細を見る` }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))
  expect(stored.savedWebSpots).toEqual([])
  expect(stored.savedEvents).toEqual([])
  expect(stored.discover.search).toBe('ホームの検索語')
  expect(stored.discover.stationId).toBe('1130208')
  expect(stored.profile.interests).toEqual(['自然', '音楽'])
  expect(requests).toHaveLength(1)
})

test('empty names, zero results, errors and a closed dialog never retry or add invented places', async ({
  page,
}) => {
  let requests = 0
  const result = await runComparison({ query, demo: true })
  await page.route('**/api/spot-search/compare', (route) => {
    requests++
    return requests === 1
      ? route.fulfill({
          json: {
            ...result,
            spots: [],
            reports: result.reports.map((r: Record<string, unknown>) => ({ ...r, count: 0 })),
          },
        })
      : route.fulfill({ status: 503, json: { error: '検索に接続できませんでした。' } })
  })
  await enter(page)
  await page.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('1〜80文字')
  expect(requests).toBe(0)
  await page.getByRole('searchbox', { name: '場所の名前' }).fill('高尾山')
  await page.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect(
    page.getByText(
      '場所が見つかりませんでした。正式な名前で探すか、市区町村名を加えてみてください。',
    ),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '行ったところに追加', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('検索に接続できませんでした')
  await page.getByRole('button', { name: '一覧に戻る' }).click()
  await page.getByRole('button', { name: '場所を検索して追加' }).click()
  expect(requests).toBe(2)
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!).visitedPlaces),
  ).toEqual([])
})

test('closing an in-flight search discards its late result; narrow phones prevent duplicate additions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const result = await runComparison({ query, demo: true })
  let release: (() => void) | undefined
  let requests = 0
  await page.route('**/api/spot-search/compare', async (route) => {
    requests++
    if (requests === 1)
      await new Promise<void>((resolve) => {
        release = resolve
      })
    await route.fulfill({ json: result }).catch(() => {})
  })
  await enter(page)
  await page.getByRole('searchbox', { name: '場所の名前' }).fill('高尾山')
  await page.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect.poll(() => requests).toBe(1)
  await page.getByRole('button', { name: '一覧に戻る' }).click()
  release!()
  await page.getByRole('button', { name: '場所を検索して追加' }).click()
  await expect(page.locator('.visited-search-result')).toHaveCount(0)
  await page.getByRole('searchbox', { name: '場所の名前' }).fill('高尾山')
  await page.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect(page.locator('.visited-search-result')).toHaveCount(1)
  expect(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await page.getByRole('button', { name: '一覧に戻る' }).click()
  await page.getByRole('button', { name: '場所を検索して追加' }).click()
  await page.getByRole('searchbox', { name: '場所の名前' }).fill('高尾山')
  await page.getByRole('button', { name: '場所を検索', exact: true }).click()
  await expect(page.getByRole('button', { name: '追加済み' })).toBeDisabled()
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('driveplus.mock.v1')!).visitedPlaces.length,
    ),
  ).toBe(1)
})
