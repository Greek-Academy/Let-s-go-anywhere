import { test, expect, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import { restStopTargets } from '../../../src/domain/restStops'

const panel = (page: Page) => page.getByRole('region', { name: '道中のひと休み' })
const cards = (page: Page, personal = false) =>
  page.locator(
    personal
      ? '.personal-recommendations .web-spot-card'
      : '.web-search-results > .comparison-results .web-spot-card',
  )
async function enter(page: Page, personal = false, station = false) {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['自然']
  if (station) {
    state.profile.stationId = '100216'
    state.discover.stationId = '100216'
  }
  state.savedWebSpots = [
    {
      id: `web_sample_${'1'.repeat(64)}`,
      name: '履歴用カフェ',
      area: '京都府',
      tags: ['カフェ'],
      summary: '検証用',
      matchReason: '検証用',
      sourceUrl: 'https://example.com/rest-history',
      retrievedAt: '2026-12-01T03:00:00Z',
      verification: 'unconfirmed',
      mode: 'sample',
      recommendations: [
        { provider: 'gemini', sourceUrl: 'https://example.com/rest-history', reason: '検証用' },
      ],
    },
  ]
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
        getCurrentPosition(success: (v: unknown) => void, error: (v: unknown) => void) {
          if (s.profile.stationId) {
            error({ code: 1 })
            return
          }
          success({
            timestamp: Date.now(),
            coords: { latitude: 35.690921, longitude: 139.700258, accuracy: 20 },
          })
        },
      },
    })
  }, state)
  await page.goto('/#/discover')
  if (station)
    await page.getByRole('button', { name: 'この出発地からドライブ先を探す', exact: true }).click()
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  if (personal) await page.getByRole('tab', { name: 'あなたへのおすすめ', exact: true }).click()
  await cards(page, personal)
    .first()
    .getByRole('button', { name: /の詳細を見る/ })
    .click()
  await expect(panel(page)).toBeVisible()
}
const result = (duration = 7200, now = Date.now()) => ({
  mode: 'live',
  checkedAt: new Date(now).toISOString(),
  expiresAt: new Date(now + 600000).toISOString(),
  route: { description: '検証道路', durationSeconds: duration },
  slots: restStopTargets(duration).map((targetSeconds, i) => ({
    targetSeconds,
    status: 'found',
    stop: {
      id: `rest-${i}`,
      name: `検証休憩所${i + 1}`,
      kind: 'rest-area',
      fromOriginSeconds: targetSeconds + 120,
      remainingSeconds: duration - targetSeconds,
      detourSeconds: 120,
      mapsUrl: 'https://www.google.com/maps/search/?api=1&query=rest',
      attributions: ['検証情報提供者'],
    },
  })),
})
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('道中のひと休み', { body: await page.screenshot(), contentType: 'image/png' })
})
for (const personal of [false, true]) {
  test(`${personal ? 'personal' : 'ordinary'} detail shows ordered illustrated stops on demand and preserves saves, visits, rating and back navigation`, async ({
    page,
  }) => {
    let calls = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/rest-stops')) calls++
    })
    await enter(page, personal)
    expect(calls).toBe(0)
    await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
    await expect(panel(page).getByRole('listitem')).toHaveCount(3)
    await expect(panel(page).getByText('出発地から車で約32分')).toBeVisible()
    await expect(panel(page).getByText('出発地から車で約1時間2分')).toBeVisible()
    await expect(panel(page).getByRole('img', { name: /イメージイラスト/ })).toHaveCount(3)
    await expect(panel(page).getByText('操作確認用の架空の休憩候補・所要時間です。')).toBeVisible()
    await panel(page).getByRole('button', { name: '地図・経路と施設情報を確認' }).first().click()
    await expect(
      page.getByRole('dialog').getByRole('link', { name: '出典ページを開く' }),
    ).toHaveAttribute('href', /https:\/\/www.google.com\/maps/)
    await page.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).click()
    await page.getByRole('button', { name: '戻る', exact: true }).click()
    await cards(page, personal)
      .first()
      .getByRole('button', { name: /の詳細を見る/ })
      .click()
    await expect(panel(page).getByRole('listitem')).toHaveCount(3)
    expect(calls).toBe(1)
    await page.getByRole('button', { name: '行きたいに保存', exact: true }).first().click()
    await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
    await page.getByRole('button', { name: '4つ星', exact: true }).click()
    await expect(page.getByRole('button', { name: '4つ星' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }))
    expect(storage).not.toMatch(
      /fromOriginSeconds|remainingSeconds|detourSeconds|サンプル道の駅|sample-rest|35.691/,
    )
    expect(await panel(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false)
  })
}
test('a long route has more than three intervals and distinguishes missing places from failed lookups at 320px', async ({
  page,
}) => {
  let calls = 0
  await page.setViewportSize({ width: 320, height: 780 })
  await page.route('**/api/spot-search/rest-stops', (r) => {
    calls++
    const data = result(18000)
    const slots = data.slots.map((s, i) =>
      i === 2
        ? { ...s, status: 'none', stop: null }
        : i === 4
          ? { ...s, status: 'unavailable', stop: null }
          : s,
    )
    return r.fulfill({ json: { ...data, slots } })
  })
  await enter(page)
  await page.evaluate(() => (document.documentElement.style.fontSize = '20px'))
  await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(9)
  await expect(
    panel(page).getByText('立ち寄りやすい休憩候補は見つかりませんでした。'),
  ).toBeVisible()
  await expect(panel(page).getByText('この区間の情報を取得できませんでした。')).toBeVisible()
  await expect(panel(page).getByText('出発地から車で約4時間32分')).toBeVisible()
  expect(await panel(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false)
  await panel(page).getByRole('button', { name: '休憩候補を再取得' }).click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(9)
  expect(calls).toBe(2)
})
test('leaving and reopening while loading reuses one request; another destination never receives its result', async ({
  page,
}) => {
  let release: (() => void) | undefined,
    calls = 0
  await page.route('**/api/spot-search/rest-stops', async (r) => {
    calls++
    await new Promise<void>((resolve) => {
      release = resolve
    })
    await r.fulfill({ json: result() })
  })
  await enter(page)
  await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
  await expect(panel(page)).toHaveAttribute('aria-busy', 'true')
  await expect.poll(() => calls).toBe(1)
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await cards(page)
    .nth(1)
    .getByRole('button', { name: /の詳細を見る/ })
    .click()
  await expect(panel(page).getByRole('button', { name: '道中の休憩候補を探す' })).toBeVisible()
  release!()
  await expect(panel(page).getByRole('listitem')).toHaveCount(0)
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await cards(page)
    .first()
    .getByRole('button', { name: /の詳細を見る/ })
    .click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(3)
  expect(calls).toBe(1)
})
test('expiry requires a manual update and session changes discard in-memory results', async ({
  page,
}) => {
  let calls = 0
  await page.clock.install()
  await page.route('**/api/spot-search/rest-stops', async (r) => {
    calls++
    return r.fulfill({ json: result(7200, await page.evaluate(() => Date.now())) })
  })
  await enter(page, false, true)
  await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(3)
  await page.clock.fastForward(600001)
  await expect(panel(page).getByRole('listitem')).toHaveCount(0)
  await expect(panel(page).getByText(/10分が経過/)).toBeVisible()
  expect(calls).toBe(1)
  await panel(page).getByRole('button', { name: '休憩候補を更新' }).click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(3)
  expect(calls).toBe(2)
  await page.clock.setSystemTime(new Date((await page.evaluate(() => Date.now())) + 600001))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(panel(page).getByRole('listitem')).toHaveCount(0)
  expect(calls).toBe(2)
  await page.evaluate(() => window.dispatchEvent(new Event('driveplus-search-session-change')))
  await expect(panel(page).getByRole('listitem')).toHaveCount(0)
  await expect(panel(page).getByRole('button', { name: '道中の休憩候補を探す' })).toBeVisible()
})
test('failed lookup leaves details usable and allows explicit retry', async ({ page }) => {
  let calls = 0
  await page.route('**/api/spot-search/rest-stops', (r) =>
    ++calls === 1
      ? r.fulfill({ status: 502, json: { error: '休憩候補を取得できませんでした。' } })
      : r.fulfill({ json: result() }),
  )
  await enter(page)
  await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
  await expect(panel(page).getByRole('alert')).toContainText('休憩候補を取得できませんでした。')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(
    page.getByRole('button', { name: '行きたいに保存', exact: true }).first(),
  ).toBeVisible()
  await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(3)
  expect(calls).toBe(2)
})
for (const empty of ['short', 'no-route'] as const) {
  test(`${empty} does not invent intermediate stops`, async ({ page }) => {
    await page.route('**/api/spot-search/rest-stops', (r) =>
      r.fulfill({ json: { ...result(1200), ...(empty === 'no-route' ? { route: null } : {}) } }),
    )
    await enter(page)
    await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
    await expect(
      panel(page).getByText(
        empty === 'short'
          ? '短い移動のため、途中の休憩候補はありません。'
          : '車で移動できる経路が見つかりませんでした。',
      ),
    ).toBeVisible()
    await expect(panel(page).getByRole('listitem')).toHaveCount(0)
  })
}
test('a saved place without its search origin offers origin selection without spending', async ({
  page,
}) => {
  let calls = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/rest-stops')) calls++
  })
  await enter(page)
  await page.goto(`/#/web-spots/web_sample_${'1'.repeat(64)}`)
  await expect(panel(page).getByText(/検索に使った出発地を確認できません/)).toBeVisible()
  await panel(page).getByRole('button', { name: '出発地を選ぶ' }).click()
  await page.getByText('駅を出発地にする', { exact: true }).click()
  await page.getByRole('combobox', { name: '出発する駅' }).fill('しんじゅく')
  await page.getByRole('option').filter({ hasText: '新宿駅（東京都）' }).first().click()
  await page.getByRole('button', { name: 'この駅を出発地にする', exact: true }).click()
  await expect(page).toHaveURL(/web-spots/)
  await expect(page.locator('.route-endpoints')).toContainText('新宿駅')
  await expect(page.locator('.rest-stop-endpoints')).toContainText('新宿駅')
  await page.reload()
  await page.getByRole('button', { name: 'ルート・休憩', exact: true }).click()
  await expect(page.locator('.spot-trip')).toBeFocused()
  await expect(page.locator('.route-endpoints')).toContainText('新宿駅')
  await expect(page.locator('.rest-stop-endpoints')).toContainText('新宿駅')
  expect(calls).toBe(0)
})

test('車の地図から戻っても詳細で変更した駅から経路と休憩を調べられる', async ({ page }) => {
  await enter(page)
  await page.locator('.spot-trip-origin').getByRole('button', { name: '出発地を変更' }).click()
  await page.getByText('駅を出発地にする', { exact: true }).click()
  await page.getByRole('combobox', { name: '出発する駅' }).fill('しんじゅく')
  await page.getByRole('option').filter({ hasText: '新宿駅（東京都）' }).first().click()
  await page.getByRole('button', { name: 'この駅を出発地にする', exact: true }).click()
  await page.getByRole('button', { name: '新宿駅周辺で車を探す' }).click()
  await page.locator('.real-car-return').click()
  await expect(page.locator('.route-endpoints')).toContainText('新宿駅')
  await expect(page.locator('.rest-stop-endpoints')).toContainText('新宿駅')
  await expect(page.getByRole('button', { name: '新宿駅周辺で車を探す' })).toBeVisible()
})

test('a late lookup never extends GPS retention and reacquiring the same location cannot revive it', async ({
  page,
}) => {
  let calls = 0
  await page.clock.install()
  await page.route('**/api/spot-search/rest-stops', async (r) => {
    calls++
    return r.fulfill({ json: result(7200, await page.evaluate(() => Date.now())) })
  })
  await enter(page)
  await page.clock.fastForward(240000)
  await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(3)
  await page.clock.fastForward(360001)
  await expect(panel(page).getByText(/検索に使った出発地を確認できません/)).toBeVisible()
  await panel(page).getByRole('button', { name: '出発地を選ぶ', exact: true }).click()
  await page.getByRole('button', { name: '現在地を取得して設定', exact: true }).click()
  await expect(page.locator('.route-endpoints')).toContainText('現在地')
  await expect(page.locator('.rest-stop-endpoints')).toContainText('現在地')
  await expect(panel(page).getByRole('listitem')).toHaveCount(0)
  await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(3)
  expect(calls).toBe(2)
})

test('休憩候補の写真は最初から表示し、読めないときだけイラストを使う', async ({ page }) => {
  const data = result()
  const slots = data.slots.map((s, i) =>
    i === 2
      ? s
      : {
          ...s,
          stop: {
            ...s.stop,
            googlePhoto: {
              checkedAt: data.checkedAt,
              expiresAt: data.expiresAt,
              imageUrl: 'https://lh3.googleusercontent.com/rest-test' + i,
              sourceUrl: 'https://www.google.com/maps/photoviewer?photo=rest' + i,
              authors: [
                { name: '休憩スポット撮影者', url: 'https://www.google.com/maps/contrib/1' },
              ],
            },
          },
        },
  )
  await page.route('**/api/spot-search/rest-stops', (r) => r.fulfill({ json: { ...data, slots } }))
  await page.route('https://lh3.googleusercontent.com/**', (r) =>
    r.request().url().endsWith('1')
      ? r.abort()
      : r.fulfill({ path: 'public/images/search-journey/oirase.jpg', contentType: 'image/jpeg' }),
  )
  await enter(page)
  await panel(page).getByRole('button', { name: '道中の休憩候補を探す' }).click()
  await expect(panel(page).getByRole('img', { name: '検証休憩所1に登録された写真' })).toBeVisible()
  await expect(panel(page).getByRole('link', { name: '休憩スポット撮影者' })).toHaveCount(1)
  await expect(panel(page).getByRole('img', { name: /イメージイラスト/ })).toHaveCount(2)
  await panel(page).getByRole('button', { name: '検証休憩所1の写真を拡大' }).click()
  await expect(page.getByRole('dialog').getByRole('link', { name: '写真の出典' })).toHaveAttribute(
    'href',
    /photo=rest0/,
  )
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toMatch(
    /googleusercontent|photoviewer|休憩スポット撮影者/,
  )
})
