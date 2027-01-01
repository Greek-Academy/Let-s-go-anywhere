import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import { finishGuideForTest } from '../../../tests/helpers/onboarding'

async function enter(page: Page, location: 'success' | 'denied' | 'pending' = 'success') {
  const state = createInitialState()
  await page.addInitScript(
    ({ state, location }) => {
      if (!localStorage.getItem('driveplus.mock.v1'))
        localStorage.setItem('driveplus.mock.v1', JSON.stringify(state))
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: { query: async () => ({ state: 'granted' }) },
      })
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(success: (v: unknown) => void, error: (v: unknown) => void) {
            if (location === 'denied') return error({ code: 1 })
            const value = {
              timestamp: Date.now(),
              coords: { latitude: 35.690921, longitude: 139.700258, accuracy: 20 },
            }
            if (location === 'pending') {
              Object.assign(window, { finishLocation: () => success(value) })
            } else success(value)
          },
          watchPosition() {
            throw new Error('must not track')
          },
        },
      })
    },
    { state, location },
  )
  await page.goto('/#/welcome')
  await page.getByRole('button', { name: 'はじめる', exact: true }).click()
  await finishGuideForTest(page)
  await page.getByRole('button', { name: '自然', exact: true }).click()
  await page.getByRole('button', { name: 'グルメ', exact: true }).click()
  await page.getByRole('button', { name: '現在地から探す', exact: true }).click()
}

test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('趣味設定から検索待ち画面', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
})

test('onboarding waits for the real response, reaches 100%, then shows panels without another search', async ({
  page,
}, info) => {
  const bodies: any[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/spot-search/compare', async (route) => {
    bodies.push(route.request().postDataJSON())
    const response = await route.fetch()
    await held
    await route.fulfill({ response })
  })
  await page.clock.install()
  await enter(page)
  await expect(page).toHaveURL(/#\/search\/journey$/)
  await expect.poll(() => bodies.length).toBe(1)
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await expect(page.locator('.journey-story')).toContainText('現在地から行ける')
  await expect(page.locator('.journey-story')).toContainText('自然・グルメ')
  await expect(page.getByText('検索結果とは別の写真です。')).toBeVisible()
  const progress = page.getByRole('progressbar')
  await page.clock.fastForward(60000)
  await expect(page).toHaveURL(/#\/search\/journey$/)
  expect(Number(await progress.getAttribute('aria-valuenow'))).toBeLessThan(100)
  expect(Number(await progress.getAttribute('aria-valuenow'))).toBeGreaterThan(50)
  const layout = await page.evaluate(() => {
    const screen = document.querySelector('.phone-screen')!.getBoundingClientRect()
    const photo = document.querySelector('.journey-scenery')!.getBoundingClientRect()
    const story = document.querySelector('.journey-story')!.getBoundingClientRect()
    const road = document.querySelector('.journey-road')!.getBoundingClientRect()
    return {
      photoBelowProgress: photo.top > road.bottom && photo.width < screen.width,
      noOverlap: story.bottom < road.top,
      carVisible: road.bottom < screen.bottom,
    }
  })
  expect(layout).toEqual({ photoBelowProgress: true, noOverlap: true, carVisible: true })
  await info.attach('検索内容と待ち時間の風景', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })
  release()
  await expect(progress).toHaveAttribute('aria-valuenow', '100')
  await info.attach('実際の応答後に100%', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  const firstVisible = await page
    .locator('.web-spot-card')
    .first()
    .evaluate(
      (el) =>
        el.getBoundingClientRect().top <
        document.querySelector('.bottom-nav')!.getBoundingClientRect().top,
    )
  expect(firstVisible).toBe(true)
  expect(bodies).toHaveLength(1)
  expect(bodies[0].drive.hobbies).toEqual(['自然', 'グルメ'])
  const guide = page.getByRole('button', { name: 'このアプリの使い方', exact: true })
  await guide.scrollIntoViewIfNeeded()
  const scroll = await page.locator('#app-scroll').evaluate((el) => el.scrollTop)
  await guide.click()
  await expect(page).toHaveURL(/#\/guide$/)
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await page.getByRole('button', { name: '使い方を閉じる', exact: true }).click()
  await expect(guide).toBeFocused()
  expect(
    Math.abs((await page.locator('#app-scroll').evaluate((el) => el.scrollTop)) - scroll),
  ).toBeLessThanOrEqual(1)
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  expect(bodies).toHaveLength(1)
  const saved = await page.evaluate(() => localStorage.getItem('driveplus.mock.v1')!)
  expect(saved).not.toContain('35.691')
  expect(saved).not.toContain('durationSeconds')
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: '見つける', exact: true }).click()
  expect(bodies).toHaveLength(1)
})

test('denied location offers station search and enters home with the chosen origin and hobbies', async ({
  page,
}) => {
  const bodies: any[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) bodies.push(r.postDataJSON())
  })
  await enter(page, 'denied')
  await expect(page.getByRole('alert')).toContainText('出発地を選んで')
  expect(bodies).toHaveLength(0)
  await page.getByRole('button', { name: '駅を選んで探す', exact: true }).click()
  await page.getByRole('combobox', { name: '出発する駅' }).fill('しんじゅく')
  await page.getByRole('option').filter({ hasText: '新宿駅（東京都）' }).first().click()
  await page.getByRole('button', { name: 'この駅から探す', exact: true }).click()
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  expect(bodies).toHaveLength(1)
  expect(bodies[0]).toMatchObject({ stationId: '1130208', drive: { hobbies: ['自然', 'グルメ'] } })
  expect(bodies[0]).not.toHaveProperty('location')
  await expect(page.locator('.drive-origin-card')).toContainText('新宿駅（東京都）')
})

for (const kind of ['network', 'provider', 'empty'] as const) {
  test(`${kind} failure stays on recovery without 100% or automatic retries; explicit retry succeeds`, async ({
    page,
  }) => {
    let calls = 0
    await page.route('**/api/spot-search/compare', async (route) => {
      calls++
      if (calls > 1) return route.continue()
      if (kind === 'network')
        return route.fulfill({ status: 503, json: { error: '検証用の通信失敗' } })
      const response = await route.fetch()
      const data = await response.json()
      data.spots = []
      if (kind === 'provider')
        data.reports = data.reports.map((report: Record<string, unknown>) => ({
          ...report,
          state: 'failed',
          count: 0,
          omitted: 0,
          error:
            'Brave検索サービスに接続できませんでした。インターネット接続を確認して、もう一度お試しください。',
        }))
      await route.fulfill({ json: data })
    })
    await enter(page)
    await expect(page.getByRole('alert')).toContainText(
      kind === 'empty' ? '見つかりませんでした' : '検索を完了できませんでした',
    )
    await expect(page).toHaveURL(/#\/search\/journey$/)
    await expect(page.getByRole('progressbar')).toHaveCount(0)
    if (kind !== 'empty') {
      await page.getByText('詳しい状況', { exact: true }).click()
      await expect(page.locator('.journey-recovery details')).toContainText(
        kind === 'provider' ? 'Brave検索サービスに接続できませんでした' : '検証用の通信失敗',
      )
      await expect(page.locator('.journey-recovery .button-primary')).toHaveText(
        '同じ条件でもう一度探す',
      )
    } else await expect(page.getByText('詳しい状況', { exact: true })).toHaveCount(0)
    await page.waitForTimeout(1300)
    expect(calls).toBe(1)
    await page.getByRole('button', { name: '同じ条件でもう一度探す', exact: true }).click()
    await expect(page).toHaveURL(/#\/discover$/)
    await expect(page.locator('.web-spot-card')).toHaveCount(10)
    expect(calls).toBe(2)
  })
}

test('leaving during GPS acquisition cancels startup and ignores a late position', async ({
  page,
}) => {
  let calls = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) calls++
  })
  await enter(page, 'pending')
  await expect(page.getByText('現在地を確認しています')).toBeVisible()
  await page.waitForFunction(() => typeof (window as any).finishLocation === 'function')
  await page.getByRole('button', { name: '検索をやめる', exact: true }).click()
  await page.evaluate(() => (window as unknown as { finishLocation: () => void }).finishLocation())
  await expect(page).toHaveURL(/#\/discover$/)
  await page.waitForTimeout(800)
  expect(calls).toBe(0)
  await expect(page.locator('.web-spot-card')).toHaveCount(0)
})

test('credits, reduced motion and image failure preserve the search flow', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/images/search-journey/fuji.jpg', (r) => r.abort())
  await enter(page, 'pending')
  await expect(page.getByText('写真を読み込めませんでした')).toBeVisible()
  await expect(page.locator('.journey-car-body')).toHaveCSS('animation-name', 'none')
  await page.getByRole('button', { name: '写真の出典：Manishprabhune', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('CC BY-SA 4.0')
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  await page.evaluate(() => (window as unknown as { finishLocation: () => void }).finishLocation())
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
})

test('cancelling a pending search ignores its late response and never starts another paid request', async ({
  page,
}) => {
  let calls = 0
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/spot-search/compare', async (route) => {
    calls++
    const response = await route.fetch()
    await held
    await route.fulfill({ response }).catch(() => {})
  })
  await enter(page)
  await expect.poll(() => calls).toBe(1)
  await page.getByRole('button', { name: '検索をやめる', exact: true }).click()
  release()
  await expect(page).toHaveURL(/#\/discover$/)
  await page.waitForTimeout(1300)
  expect(calls).toBe(1)
  await expect(page.locator('.web-spot-card')).toHaveCount(0)
  await expect(page.getByRole('progressbar')).toHaveCount(0)
})

test('an explicit return to hobby setup searches the new hobbies instead of replaying the old result', async ({
  page,
}) => {
  const bodies: any[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) bodies.push(r.postDataJSON())
  })
  await enter(page)
  await expect(page).toHaveURL(/#\/discover$/)
  await page.getByRole('button', { name: 'マイページを開く', exact: true }).click()
  // Client navigation preserves the provider's previous result, unlike a document reload.
  await page.evaluate(() => {
    location.hash = '/onboarding/1'
  })
  await page.getByRole('button', { name: '温泉', exact: true }).click()
  await page.getByRole('button', { name: '現在地から探す', exact: true }).click()
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  expect(bodies).toHaveLength(2)
  expect(bodies[1].drive.hobbies).toEqual(['自然', 'グルメ', '温泉'])
})

test('shortcut and station-first search never request GPS, including after reload', async ({
  page,
}) => {
  const queries: { stationId?: string; location?: unknown; drive: { hobbies: string[] } }[] = []
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'granted' }) },
    })
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition() {
          sessionStorage.setItem('unexpectedGPS', 'true')
        },
      },
    })
  })
  await page.route('**/api/spot-search/compare', async (route) => {
    queries.push(route.request().postDataJSON())
    const response = await route.fetch()
    await route.fulfill({ response })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'はじめる', exact: true }).click()
  await page.getByRole('button', { name: 'すぐに趣味を選ぶ' }).click()
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(page.locator('.guide-counter b')).toHaveText('01')
  await page.getByRole('button', { name: 'すぐに趣味を選ぶ' }).click()
  await expect(page.getByText('0個選択中', { exact: true })).toBeVisible()
  await expect(page.getByText(/趣味を選ばずに/)).toBeVisible()
  await page.getByRole('button', { name: '位置情報の使い方を見る' }).click()
  await expect(page.getByRole('dialog')).toContainText('10分')
  await page.getByRole('button', { name: '閉じる', exact: true }).click()
  await page.getByRole('button', { name: '駅を選んで探す' }).click()
  await expect(page.getByRole('button', { name: 'この駅から探す' })).toBeDisabled()
  await page.getByRole('combobox', { name: '出発する駅' }).fill('とうきょう')
  await page.getByRole('option').filter({ hasText: '東京駅（東京都）' }).first().click()
  expect(queries).toHaveLength(0)
  await page.getByRole('button', { name: 'この駅から探す' }).click()
  await expect(page.locator('.journey-story')).toContainText('東京駅')
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  expect(queries).toHaveLength(1)
  expect(queries[0]).not.toHaveProperty('location')
  expect(queries[0].drive.hobbies).toEqual([])
  await page.reload()
  await expect(page.locator('.drive-origin-card')).toContainText('東京駅')
  expect(await page.evaluate(() => sessionStorage.getItem('unexpectedGPS'))).toBeNull()
  expect(queries).toHaveLength(1)
})

test('a pending search cannot restart from a browser reload', async ({ page }) => {
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) posts.push(r.url())
  })
  await enter(page, 'pending')
  await expect(page.getByText('現在地を確認しています')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: '駅を選んで探す', exact: true })).toBeVisible()
  expect(await page.evaluate(() => 'finishLocation' in window)).toBe(false)
  expect(posts).toHaveLength(0)
})

test('only a seasonal omission offers adding nature and the explicit retry keeps the same station', async ({
  page,
}) => {
  const attempts: { stationId?: string; drive: { hobbies: string[] } }[] = []
  await page.route('**/api/spot-search/compare', async (route) => {
    attempts.push(route.request().postDataJSON())
    const response = await route.fetch()
    const result = await response.json()
    if (attempts.length === 1) {
      result.spots = []
      result.omitted = 3
      result.seasonalOmitted = 3
    }
    await route.fulfill({ json: result })
  })
  await page.goto('/#/onboarding/1')
  await page.getByRole('button', { name: '季節イベント', exact: true }).click()
  await page.getByRole('button', { name: '駅を選んで探す' }).click()
  await page.getByRole('combobox', { name: '出発する駅' }).fill('しんじゅく')
  await page.getByRole('option').filter({ hasText: '新宿駅（東京都）' }).first().click()
  await page.getByRole('button', { name: 'この駅から探す' }).click()
  await expect(page.getByRole('alert')).toContainText('今の時期')
  await expect(page.getByRole('button', { name: '条件を変更する' })).toBeVisible()
  expect(attempts).toHaveLength(1)
  await page.getByRole('button', { name: '「自然」も含めて探す' }).click()
  await expect.poll(() => attempts.length).toBe(2)
  expect(attempts[1]).toMatchObject({
    stationId: '1130208',
    drive: { hobbies: ['季節イベント', '自然'] },
  })
})

test('changing a failed search opens the condition editor without searching again', async ({
  page,
}) => {
  let attempts = 0
  await page.route('**/api/spot-search/compare', async (route) => {
    attempts++
    await route.abort('connectionfailed')
  })
  await enter(page)
  await expect(page.getByRole('alert')).toContainText('検索を完了できませんでした')
  await page.getByRole('button', { name: '条件を変更する' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('条件を変更する')
  await expect(sheet.getByRole('button', { name: '自然', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(attempts).toBe(1)
})
