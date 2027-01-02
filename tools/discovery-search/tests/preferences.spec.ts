import { test, expect, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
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
  }, state)
  await page.goto(path)
}
const normalCards = (page: Page) =>
  page.locator('.web-search-results > .comparison-results .web-spot-card')
const panel = (page: Page) => page.getByRole('region', { name: PREFERENCE_CARD_LABEL })
const switchTab = (page: Page, name = 'あなたへのおすすめ') =>
  page.getByRole('tab', { name, exact: true }).click()
const completed = (page: Page) =>
  expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
async function expectIntroAboveTabs(page: Page, personal = false) {
  await expect(page.getByRole('heading', { name: /^次のドライブ、\s*ここから。$/ })).toBeVisible()
  await expect(page.locator('.drive-results-intro')).toHaveCount(1)
  await expect(page.locator('.drive-results-kicker')).toHaveText(
    personal ? 'あなたの「好き」から' : '選んだ趣味から',
  )
  if (personal) {
    await expect(page.locator('.drive-results-caption')).toContainText(
      '保存した場所や訪れた場所、星の評価',
    )
    await expect(page.locator('.drive-results-distance')).toHaveCount(0)
  }
  const layout = await page.evaluate(() => {
    const intro = document.querySelector('.drive-results-intro')!.getBoundingClientRect()
    const tabs = document.querySelector('[role="tablist"]')!.getBoundingClientRect()
    const content = document
      .querySelector('[role="tabpanel"]:not([hidden])')!
      .getBoundingClientRect()
    const buttons = [...document.querySelectorAll('[role="tab"]')].map((el) =>
      el.getBoundingClientRect(),
    )
    return {
      ordered: intro.bottom <= tabs.top && tabs.bottom <= content.top,
      horizontal: buttons[0].top === buttons[1].top && buttons[0].right <= buttons[1].left,
      fits: document.documentElement.scrollWidth <= innerWidth,
    }
  })
  expect(layout).toEqual({ ordered: true, horizontal: true, fits: true })
}
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('通常検索と好みのおすすめ', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
})

test('tabs separate ordinary search from balanced personal results and retain details, saves and visits', async ({
  page,
}, info) => {
  const queries: any[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) queries.push(r.postDataJSON())
  })
  await enter(page)
  await completed(page)
  await expect(normalCards(page)).toHaveCount(10)
  await expect(page.getByRole('tab', { name: '通常検索', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(panel(page)).toBeHidden()
  await expectIntroAboveTabs(page)
  await page.getByRole('textbox', { name: 'お出かけを検索' }).fill('海を眺めたい')
  const titles = await normalCards(page).locator('h3').allTextContents()
  if (process.env.DRIVEPLUS_CAPTURE_TABS && info.project.name === 'mobile') {
    await mkdir('docs/reviews/discovery-tabs', { recursive: true })
    await page.locator('#app-scroll').evaluate((el) => {
      el.scrollTop = 0
    })
    await page.screenshot({ path: 'docs/reviews/discovery-tabs/normal.png' })
  }
  await switchTab(page)
  await expect(page.getByRole('tabpanel', { name: '通常検索', exact: true })).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'お出かけを検索' })).toBeHidden()
  await expect(panel(page).locator('.web-spot-card')).toHaveCount(10)
  await expectIntroAboveTabs(page, true)
  for (const group of ['ご飯・カフェ', 'お出かけスポット'])
    await expect(
      panel(page).getByRole('region', { name: group, exact: true }).locator('.web-spot-card'),
    ).toHaveCount(5)
  if (process.env.DRIVEPLUS_CAPTURE_TABS && info.project.name === 'mobile') {
    await page.screenshot({ path: 'docs/reviews/discovery-tabs/personal.png' })
    await panel(page)
      .getByRole('heading', { name: 'お出かけスポット', exact: true })
      .evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.screenshot({ path: 'docs/reviews/discovery-tabs/places.png' })
  }
  await switchTab(page, '通常検索')
  await expect(page.getByRole('textbox', { name: 'お出かけを検索' })).toHaveValue('海を眺めたい')
  expect(await normalCards(page).locator('h3').allTextContents()).toEqual(titles)
  await expectIntroAboveTabs(page)
  await page.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
  await page.getByRole('button', { name: '海を見たい', exact: true }).click()
  await switchTab(page)
  await switchTab(page, '通常検索')
  await expect(page.getByRole('button', { name: '海を見たい', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await switchTab(page)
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
  await expect(panel(page).locator('.personal-recommendation-label')).toHaveCount(10)
  await page.setViewportSize({ width: 320, height: 568 })
  await expectIntroAboveTabs(page, true)
  expect(await panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  for (const tab of await page.getByRole('tab').all()) {
    const box = await tab.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }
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
  await expect(page.getByRole('tab', { name: 'あなたへのおすすめ', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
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
  await switchTab(page)
  await expect(panel(page)).toContainText('おすすめが育ちます')
  await expectIntroAboveTabs(page, true)
  expect(queries).toHaveLength(1)
  await switchTab(page, '通常検索')
  await normalCards(page)
    .first()
    .getByRole('button', { name: 'サンプル01・小さな喫茶店を保存', exact: true })
    .click()
  await switchTab(page)
  await expect(panel(page)).toContainText('次の検索からおすすめに反映')
  await expect(panel(page).getByRole('button', { name: '現在地からおすすめを探す' })).toBeVisible()
  await switchTab(page, '通常検索')
  expect(queries).toHaveLength(1)
  await page.getByRole('textbox', { name: 'お出かけを検索' }).fill('音楽を楽しみたい')
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await completed(page)
  await switchTab(page)
  await expect(panel(page).locator('.web-spot-card')).toHaveCount(10)
  await switchTab(page, '通常検索')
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
  await switchTab(page)
  await expect(panel(page)).toContainText('先に届いた結果')
  await expectIntroAboveTabs(page, true)
  await switchTab(page, '通常検索')
  await expect(normalCards(page).first()).toBeVisible()
  await switchTab(page)
  await expect.poll(() => typeof release).toBe('function')
  release!()
  await completed(page)
  await expect(panel(page).getByRole('alert')).toContainText('おすすめの接続を確認できませんでした')
  await expectIntroAboveTabs(page, true)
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
  await switchTab(page)
  await expect(panel(page)).toContainText('別の候補が見つかりませんでした')
  await expectIntroAboveTabs(page, true)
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
  await enter(page, true, '/#/onboarding/1')
  await page.getByRole('button', { name: '現在地から探す', exact: true }).click()
  await expect.poll(() => posts).toBe(2)
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(normalCards(page)).toHaveCount(10)
  await switchTab(page)
  await expect(panel(page)).toContainText('先に届いた結果')
  await page.evaluate(() => {
    location.hash = '#/settings'
  })
  await page.getByRole('button', { name: 'この端末の保存データを削除', exact: true }).click()
  await page.getByRole('button', { name: '削除して最初から始める', exact: true }).click()
  await expect(page).toHaveURL(/#\/welcome$/)
  release()
  await expect(page.locator('.web-spot-card')).toHaveCount(0)
  await expect
    .poll(() =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem('driveplus.mock.v1') ?? 'null')?.visitedPlaces,
      ),
    )
    .toEqual([])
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
  await switchTab(page)
  await expect(panel(page).getByRole('alert')).toContainText('検索の接続先が変わりました')
  expect(posts).toBe(1)
})

test('tabs support arrow keys and return focus; reload starts with ordinary search', async ({
  page,
}) => {
  await enter(page, false)
  await completed(page)
  const normal = page.getByRole('tab', { name: '通常検索', exact: true })
  const personal = page.getByRole('tab', { name: 'あなたへのおすすめ', exact: true })
  await normal.focus()
  await page.keyboard.press('ArrowRight')
  await expect(personal).toBeFocused()
  await expect(personal).toHaveAttribute('aria-selected', 'true')
  await expect(normal).toHaveAttribute('tabindex', '-1')
  await expect(panel(page)).toContainText('おすすめが育ちます')
  await page.keyboard.press('Home')
  await expect(normal).toBeFocused()
  await page.keyboard.press('End')
  await expect(personal).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(normal).toBeFocused()
  await switchTab(page)
  await page.getByRole('button', { name: '通常検索で条件を確認する', exact: true }).click()
  await expect(normal).toBeFocused()
  await switchTab(page)
  await page.reload()
  await expect(normal).toHaveAttribute('aria-selected', 'true')
})

test('one-sided and partial-failure results explain the missing group without filling it', async ({
  page,
}) => {
  let posts = 0
  await page.route('**/api/spot-search/compare', async (route) => {
    posts++
    const query = route.request().postDataJSON()
    const response = await runComparison({ query, demo: true })
    if (query.purpose === 'preferences') {
      response.spots = response.spots.filter((s: WebSpot) =>
        s.tags?.some((tag) => ['カフェ', '和食', '洋食'].includes(tag)),
      )
      response.reports[1] = {
        ...response.reports[1],
        state: 'failed',
        count: 0,
        error: '接続のテストエラー',
      }
    }
    await route.fulfill({ json: response })
  })
  await enter(page)
  await completed(page)
  await switchTab(page)
  await expect(
    panel(page)
      .getByRole('region', { name: 'ご飯・カフェ', exact: true })
      .locator('.web-spot-card'),
  ).toHaveCount(5)
  const places = panel(page).getByRole('region', { name: 'お出かけスポット', exact: true })
  await expect(places.locator('.web-spot-card')).toHaveCount(0)
  await expect(places).toContainText('候補が見つかりませんでした')
  await expect(panel(page).getByRole('alert')).toContainText('接続のテストエラー')
  await switchTab(page, '通常検索')
  await switchTab(page)
  expect(posts).toBe(2)
})

test('a failed ordinary request is explained on the recommendations tab without a second request', async ({
  page,
}) => {
  let posts = 0
  await page.route('**/api/spot-search/compare', async (route) => {
    posts++
    await route.fulfill({ status: 503, json: { error: '接続のテストエラー' } })
  })
  await enter(page)
  await completed(page)
  await switchTab(page)
  await expect(panel(page).getByRole('alert')).toContainText('通常検索を完了できなかったため')
  await switchTab(page, '通常検索')
  await switchTab(page)
  expect(posts).toBe(1)
})

test('personal candidates can be hidden, undone and restored without extra searches or losing history', async ({
  page,
}) => {
  const queries: unknown[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/spot-search/compare')) queries.push(request.postDataJSON())
  })
  await enter(page)
  await completed(page)
  const ordinaryTitles = await normalCards(page).locator('h3').allTextContents()
  await switchTab(page)
  const cards = panel(page).locator('.web-spot-card')
  await expect(cards).toHaveCount(10)
  const titles = await cards.locator('h3').allTextContents()
  const history = await page.evaluate(() => {
    const { savedWebSpots, visitedPlaces } = JSON.parse(localStorage.getItem('driveplus.mock.v1')!)
    return { savedWebSpots, visitedPlaces }
  })
  const hide = (name: string) =>
    panel(page)
      .getByRole('button', { name: `${name}を今後表示しない`, exact: true })
      .click()
  await hide(titles[0])
  await expect(cards).toHaveCount(titles.length - 1)
  await page.getByRole('button', { name: '元に戻す', exact: true }).click()
  await expect(cards).toHaveCount(10)
  for (const [index, name] of titles.entries()) {
    await hide(name)
    await expect(cards).toHaveCount(titles.length - index - 1)
    await page.getByRole('button', { name: '通知を閉じる', exact: true }).click()
  }
  await expect(
    panel(page).getByRole('heading', { name: 'この検索結果の候補はすべて非表示になっています' }),
  ).toBeVisible()
  await expect(panel(page).getByText(/別の候補が見つかりませんでした/)).toHaveCount(0)
  await switchTab(page, '通常検索')
  expect(await normalCards(page).locator('h3').allTextContents()).toEqual(ordinaryTitles)
  await switchTab(page)
  await page.getByRole('button', { name: '非表示にしたスポットを見る', exact: true }).click()
  await expect(page.locator('.hidden-spots-list li')).toHaveCount(titles.length)
  await page.getByRole('button', { name: `${titles[0]}を再び候補に表示する`, exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: '見つける', exact: true }).click()
  await expect(cards).toHaveCount(1)
  await expect(cards).toContainText(titles[0])
  expect(queries).toHaveLength(2)
  await page.reload()
  await completed(page)
  await switchTab(page)
  await expect(cards).toHaveCount(1)
  await expect(cards).toContainText(titles[0])
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))
  expect(state.savedWebSpots).toEqual(history.savedWebSpots)
  expect(state.visitedPlaces).toEqual(history.visitedPlaces)
  expect(state.hiddenWebSpots).toHaveLength(titles.length - 1)
  expect(queries).toHaveLength(4)
  expect(JSON.stringify(queries)).not.toMatch(/hiddenWebSpots|hiddenEvents/)
})

for (const departure of ['現在地', '新宿駅']) {
  test(
    departure + 'から初めての保存だけでは検索せず、利用者の操作で同じ出発地からおすすめを探す',
    async ({ page }) => {
      const requests: { stationId?: string; location?: unknown }[] = []
      page.on('request', (r) => {
        if (r.url().endsWith('/api/spot-search/compare')) requests.push(r.postDataJSON())
      })
      if (departure === '新宿駅') {
        const state = createInitialState()
        state.onboarded = true
        state.discover.region = 'station'
        state.discover.stationId = '1130208'
        await page.addInitScript(
          (s) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(s)),
          state,
        )
        await page.goto('/#/discover')
        await page
          .getByRole('button', { name: 'この出発地からドライブ先を探す', exact: true })
          .click()
      } else await enter(page, false)
      await completed(page)
      await normalCards(page)
        .first()
        .getByRole('button', { name: 'サンプル01・小さな喫茶店を保存', exact: true })
        .click()
      await switchTab(page)
      expect(requests).toHaveLength(1)
      await panel(page)
        .getByRole('button', { name: departure + 'からおすすめを探す' })
        .click()
      await expect(panel(page).locator('.web-spot-card')).toHaveCount(10)
      expect(requests).toHaveLength(3)
      for (const request of requests) {
        if (departure === '新宿駅') expect(request.stationId).toBe('1130208')
        else expect(request.location).toEqual(requests[0].location)
      }
      await expect(page.getByRole('tab', { name: 'あなたへのおすすめ' })).toHaveAttribute(
        'aria-selected',
        'true',
      )
    },
  )
}
