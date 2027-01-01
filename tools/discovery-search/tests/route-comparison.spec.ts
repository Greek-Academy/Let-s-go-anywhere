import { test, expect, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'

const panel = (page: Page) => page.getByRole('region', { name: '車のルート比較' })
async function enter(page: Page, personal = false) {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['自然']
  state.savedWebSpots = [
    {
      id: `web_sample_${'1'.repeat(64)}`,
      name: '履歴用カフェ',
      area: '京都府',
      tags: ['カフェ'],
      summary: '検証用',
      matchReason: '検証用',
      sourceUrl: 'https://example.com/route-history',
      retrievedAt: '2026-12-01T03:00:00Z',
      verification: 'unconfirmed',
      mode: 'sample',
      recommendations: [
        { provider: 'gemini', sourceUrl: 'https://example.com/route-history', reason: '検証用' },
      ],
    },
  ]
  await page.addInitScript((s) => {
    localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'granted' }) },
    })
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(success: (value: unknown) => void) {
          success({
            timestamp: Date.now(),
            coords: { latitude: 35.690921, longitude: 139.700258, accuracy: 20 },
          })
        },
      },
    })
  }, state)
  await page.goto('/#/discover')
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  if (personal) await page.getByRole('tab', { name: 'あなたへのおすすめ', exact: true }).click()
  const cards = personal
    ? page.locator('.personal-recommendations .web-spot-card')
    : page.locator('.web-search-results > .comparison-results .web-spot-card')
  await cards
    .first()
    .getByRole('button', { name: /の詳細を見る/ })
    .click()
  await expect(panel(page)).toBeVisible()
}
const stamp = (now = Date.now()) => {
  return {
    mode: 'live',
    departureAt: new Date(now).toISOString(),
    checkedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 300000).toISOString(),
  }
}
const row = {
  id: 'route-1',
  description: '検証高速道路 経由',
  usualSeconds: 7200,
  currentSeconds: 9000,
  distanceMeters: 120000,
}

test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('車のルート比較', { body: await page.screenshot(), contentType: 'image/png' })
})
for (const personal of [false, true]) {
  test(`${personal ? 'personal' : 'ordinary'} detail compares three routes on demand and never persists them`, async ({
    page,
  }) => {
    const requests: any[] = []
    page.on('request', (r) => {
      if (r.url().endsWith('/api/spot-search/routes')) requests.push(r.postDataJSON())
    })
    await enter(page, personal)
    expect(requests).toHaveLength(0)
    await panel(page).getByRole('button', { name: 'ルートと交通情報を取得' }).click()
    await expect(panel(page).getByRole('listitem')).toHaveCount(3)
    await expect(panel(page).getByText('約2時間30分', { exact: true })).toBeVisible()
    await expect(panel(page).getByText('通常より約30分長い')).toBeVisible()
    await expect(panel(page).getByText('交通情報を取得できません', { exact: true })).toBeVisible()
    await expect(panel(page).getByText(/取得時刻：/)).toBeVisible()
    await expect(panel(page).getByText('操作確認用の架空のルート・交通情報です。')).toBeVisible()
    expect(requests).toHaveLength(1)
    expect(requests[0].origin).toEqual({ location: { lat: 35.691, lng: 139.7 } })
    expect(requests[0].destination.name).toBe(
      await page.getByRole('heading', { level: 1 }).textContent(),
    )
    await page.getByRole('button', { name: '行きたいに保存', exact: true }).first().click()
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }))
    expect(stored).not.toMatch(/currentSeconds|usualSeconds|サンプル高速道路|35.691/)
    const overflow = await panel(page).evaluate((el) => el.scrollWidth > el.clientWidth)
    expect(overflow).toBe(false)
  })
}

test('five-minute expiry and a background resume hide current ETAs without automatic paid requests', async ({
  page,
}) => {
  let calls = 0
  await page.clock.install()
  await page.route('**/api/spot-search/routes', async (r) => {
    calls++
    return r.fulfill({ json: { ...stamp(await page.evaluate(() => Date.now())), routes: [row] } })
  })
  await enter(page)
  await panel(page).getByRole('button', { name: 'ルートと交通情報を取得' }).click()
  await expect(panel(page).getByText('約2時間30分', { exact: true })).toBeVisible()
  await page.clock.fastForward(300001)
  await expect(panel(page).getByText('更新が必要です', { exact: true })).toBeVisible()
  await expect(panel(page).getByText('約2時間30分', { exact: true })).toHaveCount(0)
  await expect(panel(page).getByText('約2時間', { exact: true })).toBeVisible()
  expect(calls).toBe(1)
  await panel(page).getByRole('button', { name: '交通情報を更新' }).click()
  await expect(panel(page).getByText('約2時間30分', { exact: true })).toBeVisible()
  expect(calls).toBe(2)
  // Move wall time without firing timers, as on return from a suspended app.
  const now = await page.evaluate(() => Date.now())
  await page.clock.setSystemTime(new Date(now + 300001))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(panel(page).getByText('約2時間30分', { exact: true })).toHaveCount(0)
  expect(calls).toBe(2)
})

test('one route, no traffic, no routes, and a failed refresh keep unknowns explicit', async ({
  page,
}) => {
  let next: 'single' | 'empty' | 'failed' = 'single'
  let calls = 0
  await page.route('**/api/spot-search/routes', (r) => {
    calls++
    return next === 'failed'
      ? r.fulfill({ status: 502, json: { error: '経路・交通情報を取得できませんでした。' } })
      : r.fulfill({
          json: { ...stamp(), routes: next === 'empty' ? [] : [{ ...row, currentSeconds: null }] },
        })
  })
  await enter(page)
  await panel(page).getByRole('button', { name: 'ルートと交通情報を取得' }).click()
  await expect(panel(page).getByText(/取得できた経路は1本/)).toBeVisible()
  await expect(panel(page).getByText('交通情報を取得できません', { exact: true })).toBeVisible()
  await expect(panel(page).getByText('約2時間', { exact: true })).toBeVisible()
  next = 'failed'
  await panel(page).getByRole('button', { name: '交通情報を更新' }).click()
  await expect(panel(page).getByRole('alert')).toBeVisible()
  await expect(panel(page).getByText('更新が必要です', { exact: true })).toBeVisible()
  next = 'empty'
  await panel(page).getByRole('button', { name: '交通情報を更新' }).click()
  await expect(panel(page).getByText('車で移動できる経路が見つかりませんでした。')).toBeVisible()
  await expect(panel(page).getByRole('listitem')).toHaveCount(0)
  expect(calls).toBe(3)
})

test('leaving details cancels a pending route response and a later spot cannot inherit it', async ({
  page,
}) => {
  let finish: (() => void) | undefined
  await page.route('**/api/spot-search/routes', async (r) => {
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    await r.fulfill({ json: { ...stamp(), routes: [row] } })
  })
  await enter(page)
  await panel(page).getByRole('button', { name: 'ルートと交通情報を取得' }).click()
  await expect(panel(page)).toHaveAttribute('aria-busy', 'true')
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  finish?.()
  await page
    .locator('.web-search-results > .comparison-results .web-spot-card')
    .nth(1)
    .getByRole('button', { name: /の詳細を見る/ })
    .click()
  await expect(panel(page).getByRole('listitem')).toHaveCount(0)
  await expect(panel(page).getByRole('button', { name: 'ルートと交通情報を取得' })).toBeEnabled()
})

test('a saved place without an origin cannot request routes after reload', async ({ page }) => {
  let calls = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/routes')) calls++
  })
  await enter(page)
  await page.goto(`/#/web-spots/web_sample_${'1'.repeat(64)}`)
  await page.reload()
  await expect(panel(page).getByText(/出発地を確認できません/)).toBeVisible()
  await expect(panel(page).getByRole('button')).toHaveCount(0)
  expect(calls).toBe(0)
})

test('rounded minutes agree with the delay on a narrow phone with enlarged text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route('**/api/spot-search/routes', (r) =>
    r.fulfill({
      json: { ...stamp(), routes: [{ ...row, usualSeconds: 4878, currentSeconds: 4689 }] },
    }),
  )
  await enter(page)
  await page.evaluate(() => document.querySelector('.mobile-frame')!.classList.add('large-text'))
  await panel(page).getByRole('button', { name: 'ルートと交通情報を取得' }).click()
  await expect(panel(page).getByText('約1時間22分', { exact: true })).toBeVisible()
  await expect(panel(page).getByText('約1時間19分', { exact: true })).toBeVisible()
  await expect(panel(page).getByText('通常より約3分短い', { exact: true })).toBeVisible()
  expect(await panel(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false)
})
