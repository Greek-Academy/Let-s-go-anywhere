import { test, expect, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import type { WebSpot } from '../../../src/domain/webSearch'
import { PREFERENCE_CARD_LABEL } from '../../../src/domain/preferenceQuery'
// @ts-expect-error Offline provider fixture.
import { runComparison } from '../../spot-comparison/providers.mjs'

const stamp = '2026-12-01T03:00:00Z'
const saved = (id: number, tags: string[]): WebSpot => ({
  id: `web_sample_${id.toString(16).padStart(64, '0')}`,
  name: `履歴用サンプル${id}`,
  area: '東京都・確認用',
  tags,
  summary: '架空の説明',
  matchReason: '架空の理由',
  sourceUrl: `https://example.com/personal-history/${id}`,
  retrievedAt: stamp,
  verification: 'unconfirmed',
  mode: 'sample',
  recommendations: [
    {
      provider: 'gemini',
      sourceUrl: `https://example.com/personal-history/${id}`,
      reason: '架空の理由',
    },
  ],
})
async function enter(page: Page, history = true, path = '/#/discover') {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['音楽']
  if (history) {
    state.savedWebSpots = [saved(1, ['カフェ'])]
    const spot = saved(2, ['自然'])
    state.visitedPlaces = [{ kind: 'web', id: spot.id, spot, recordedAt: stamp, rating: 5 }]
  }
  await page.addInitScript((s) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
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
  }, state)
  await page.goto(path)
}
const normalCards = (page: Page) =>
  page.locator('.web-search-results > .comparison-results .web-spot-card')
const panel = (page: Page) => page.getByRole('region', { name: PREFERENCE_CARD_LABEL })
const completed = (page: Page) =>
  expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('通常検索と好みのおすすめ', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
})

test('ordinary cards remain first; history drives an independent second search and personal cards open, save and record', async ({
  page,
}) => {
  const queries: any[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) queries.push(r.postDataJSON())
  })
  await enter(page)
  await completed(page)
  await expect(normalCards(page)).toHaveCount(10)
  await expect(panel(page).locator('.web-spot-card')).toHaveCount(6)
  expect(queries).toHaveLength(2)
  expect(queries[0].drive.hobbies).toEqual(['音楽'])
  expect(queries[1]).toMatchObject({
    purpose: 'preferences',
    preferenceTags: ['自然', 'カフェ'],
    location: queries[0].location,
    drive: { hobbies: [], activities: [], duration: queries[0].drive.duration },
  })
  expect(JSON.stringify(queries[1])).not.toMatch(
    /履歴用|音楽|recordedAt|rating|sourceUrl|savedWebSpots/,
  )
  expect(
    await panel(page).evaluate(
      (el) =>
        !!(
          document
            .querySelector('.web-search-results > .comparison-results')!
            .compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING
        ),
    ),
  ).toBe(true)
  await expect(panel(page).locator('.personal-recommendation-label')).toHaveCount(6)
  await page.setViewportSize({ width: 320, height: 568 })
  expect(await panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(panel(page).locator('[aria-label^="この候補に反映した趣味"]')).toHaveCount(0)
  const first = panel(page).locator('.web-spot-card').first()
  const title = await first.locator('h3').innerText()
  await first.getByRole('button', { name: title + 'の詳細を見る', exact: true }).click()
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(page.locator('.event-detail .personal-recommendation-label')).toHaveText(
    PREFERENCE_CARD_LABEL,
  )
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).first().click()
  await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await page.getByRole('button', { name: '4つ星', exact: true }).click()
  await page
    .getByRole('navigation')
    .getByRole('button', { name: '行ったところ', exact: true })
    .click()
  await expect(page.getByRole('group', { name: title + 'の自分の評価' })).toContainText('4 / 5')
  await page.getByRole('navigation').getByRole('button', { name: '見つける', exact: true }).click()
  expect(queries).toHaveLength(2)
  const raw = await page.evaluate(() => localStorage.getItem('driveplus.mock.v1')!)
  expect(raw).not.toMatch(/preferenceTags|35\.691|139\.7|durationSeconds/)
})

test('no history sends only ordinary search; liking or editing hobbies waits until the next search', async ({
  page,
}) => {
  const queries: any[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) queries.push(r.postDataJSON())
  })
  await enter(page, false)
  await completed(page)
  await expect(panel(page)).toContainText('おすすめが育ちます')
  expect(queries).toHaveLength(1)
  await normalCards(page)
    .first()
    .getByRole('button', { name: 'サンプル01・小さな喫茶店を保存', exact: true })
    .click()
  await expect(panel(page)).toContainText('次の検索で')
  expect(queries).toHaveLength(1)
  await page.getByRole('textbox', { name: 'お出かけを検索' }).fill('音楽を楽しみたい')
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await completed(page)
  await expect(panel(page).locator('.web-spot-card')).toHaveCount(6)
  expect(queries).toHaveLength(3)
  expect(queries[1].theme).toBe('音楽を楽しみたい')
  expect(queries[2].preferenceTags).toEqual(['カフェ', 'コーヒー', '落ち着いた雰囲気'])
  expect(JSON.stringify(queries[2])).not.toContain('音楽を楽しみたい')
  await page.getByRole('button', { name: '趣味のおすすめ', exact: true }).click()
  await page.getByRole('button', { name: '自由入力の結果', exact: true }).click()
  expect(queries).toHaveLength(3)
})

test('delayed or failed personal search leaves normal cards usable and never retries', async ({
  page,
}) => {
  let release: (() => void) | undefined
  const queries: any[] = []
  await page.route('**/api/spot-search/compare', async (route) => {
    const query = route.request().postDataJSON()
    queries.push(query)
    if (query.purpose === 'preferences') {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      await route.fulfill({
        status: 503,
        json: { error: 'おすすめの接続を確認できませんでした。' },
      })
    } else await route.fulfill({ json: await runComparison({ query, demo: true }) })
  })
  await enter(page)
  await expect(normalCards(page)).toHaveCount(10)
  await expect(panel(page)).toContainText('上の検索結果から先に')
  await expect.poll(() => typeof release).toBe('function')
  release!()
  await completed(page)
  await expect(panel(page).getByRole('alert')).toContainText('おすすめの接続を確認できませんでした')
  await expect(normalCards(page)).toHaveCount(10)
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: '見つける', exact: true }).click()
  expect(queries).toHaveLength(2)
})

test('zero or duplicate-only personal results show no fabricated recommendations on narrow phones', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  let normal: any
  await page.route('**/api/spot-search/compare', async (route) => {
    const query = route.request().postDataJSON()
    const response = await runComparison({ query, demo: true })
    if (query.purpose === 'preferences') {
      const spots = normal.spots.map((s: any) => {
        const { hobby, matchedHobbies, ...plain } = s
        return plain
      })
      await route.fulfill({ json: { ...response, spots } })
    } else {
      normal = response
      await route.fulfill({ json: response })
    }
  })
  await enter(page)
  await completed(page)
  await expect(panel(page)).toContainText('別の候補が見つかりませんでした')
  await expect(panel(page).locator('.web-spot-card')).toHaveCount(0)
  await expect(normalCards(page)).toHaveCount(10)
  expect(await panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('journey opens ordinary results while recommendations load; resetting discards a late personal response', async ({
  page,
}) => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let posts = 0
  await page.route('**/api/spot-search/compare', async (route) => {
    const query = route.request().postDataJSON()
    posts++
    const result = await runComparison({ query, demo: true })
    if (query.purpose === 'preferences') await held
    await route.fulfill({ json: result }).catch(() => {})
  })
  await enter(page, true, '/#/search/journey')
  await expect.poll(() => posts).toBe(2)
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(normalCards(page)).toHaveCount(10)
  await expect(panel(page)).toContainText('上の検索結果から先に')
  await page.evaluate(() => {
    location.hash = '#/settings'
  })
  await page.getByRole('button', { name: 'モックの保存データを削除', exact: true }).click()
  await page.getByRole('button', { name: '削除して最初から始める', exact: true }).click()
  await expect(page).toHaveURL(/#\/welcome$/)
  release()
  await expect(page.locator('.web-spot-card')).toHaveCount(0)
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!).visitedPlaces),
  ).toEqual([])
  expect(posts).toBe(2)
})

test('switching from sample to live mode never sends sample preferences to the live service', async ({
  page,
}) => {
  let reads = 0
  let posts = 0
  await page.route('**/api/spot-search/comparison-status', (route) => {
    reads++
    return route.fulfill({
      json: {
        demo: reads === 1,
        configured: true,
        busy: false,
        token: 'a'.repeat(64),
        maxAttempts: null,
        attempts: [],
      },
    })
  })
  await page.route('**/api/spot-search/compare', async (route) => {
    posts++
    await route.fulfill({
      json: await runComparison({ query: route.request().postDataJSON(), demo: true }),
    })
  })
  await enter(page)
  await completed(page)
  await expect(normalCards(page)).toHaveCount(10)
  await expect(panel(page).getByRole('alert')).toContainText('検索の接続先が変わりました')
  expect(posts).toBe(1)
})
