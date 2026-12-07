import type { Page } from '@playwright/test'
import { expect, test } from './support/mapFixture'
import { createInitialState } from '../src/state/model'
import { decodeStoredState, STORAGE_KEY } from '../src/state/storage'
import { addVisitedPlace, rateVisitedPlace, webDestination } from '../src/domain/visitedPlaces'
import type { VisitedPlace } from '../src/domain/visitedPlaces'
import type { WebSpot } from '../src/domain/webSearch'

const stamp = '2026-09-16T03:00:00.000Z'
const spot: WebSpot = {
  id: `web_sample_${'a'.repeat(64)}`,
  name: '思い出のカフェ（架空サンプル）',
  area: '東京都・検証用',
  summary: '操作確認のための架空のカフェです。',
  matchReason: '休日のお出かけ候補です。',
  sourceUrl: 'https://example.com/visited-cafe',
  retrievedAt: stamp,
  verification: 'unconfirmed',
  mode: 'sample',
  recommendations: [
    {
      provider: 'gemini',
      sourceUrl: 'https://example.com/visited-cafe',
      reason: '検証用の候補です。',
    },
  ],
  tags: ['カフェ'],
}
const visit: VisitedPlace = { ...webDestination(spot), recordedAt: stamp }

async function seed(page: Page, patch: Record<string, unknown> = {}, path = '/visited') {
  await page.addInitScript(
    ({ key, value }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value))
    },
    { key: STORAGE_KEY, value: { ...createInitialState(), onboarded: true, ...patch } },
  )
  await page.goto('/#' + path)
}
const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY)
const visitedTab = (page: Page) =>
  page.getByRole('navigation').getByRole('button', { name: '行ったところ', exact: true })

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(stamp) })
})
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed' && page.url() !== 'about:blank')
    await info.attach('操作後の画面', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
})

test('legacy data gains an empty collection; visits round-trip without transient Google data', () => {
  const legacy = { profile: { name: '以前の利用者' }, savedEvents: ['fuji'] }
  const decoded = decodeStoredState(JSON.stringify(legacy))
  expect(decoded.problem).toBeNull()
  expect(decoded.state.visitedPlaces).toEqual([])
  expect(decoded.state.savedEvents).toEqual(['fuji'])
  const transient = {
    ...spot,
    googleRating: {
      rating: 4.5,
      count: 100,
      mapsUrl: 'https://maps.google.com/?cid=1',
      checkedAt: stamp,
      expiresAt: '2026-09-16T03:10:00Z',
      attributions: [],
    },
    travel: { status: 'unconfirmed' as const },
  }
  const visits = addVisitedPlace([], webDestination(transient), stamp)
  const data = { ...createInitialState(), visitedPlaces: visits }
  expect(decodeStoredState(JSON.stringify(data))).toEqual({ state: data, problem: null })
  expect(JSON.stringify(visits)).not.toMatch(/googleRating|travel/)
})

test('repeated searches keep one visit and the original date; separate branches remain separate', () => {
  const first = addVisitedPlace([], webDestination(spot), stamp)
  const same = {
    ...spot,
    id: `web_sample_${'b'.repeat(64)}`,
    sourceUrl: 'https://example.com/other',
  }
  expect(addVisitedPlace(first, webDestination(same), '2026-10-01T00:00:00Z')).toEqual(first)
  expect(
    addVisitedPlace(first, webDestination({ ...same, area: '大阪府・別の支店' }), stamp),
  ).toHaveLength(2)
})

test('malformed, duplicate and oversized visits protect the stored record', () => {
  for (const visits of [
    null,
    {},
    [null],
    [visit, visit],
    [{ ...visit, kind: 'unknown' }],
    [{ ...visit, recordedAt: '2026-02-30T00:00:00Z' }],
    [{ ...visit, id: 'mismatched-id' }],
    ...[0, 6, 1.5, '5', null].map((rating) => [{ ...visit, rating }]),
    [{ ...visit, spot: { ...spot, sourceUrl: 'javascript:alert(1)' } }],
    [{ ...visit, spot: { ...spot, googleRating: { rating: 4.5 } } }],
    Array.from({ length: 501 }, (_, index) => ({
      kind: 'outing',
      id: `place-${index}`,
      title: '場所',
      area: '地域',
      recordedAt: stamp,
    })),
  ]) {
    const decoded = decodeStoredState(
      JSON.stringify({ ...createInitialState(), savedEvents: ['fuji'], visitedPlaces: visits }),
    )
    expect(decoded.problem).toBe('invalid')
    expect(decoded.state.visitedPlaces).toEqual([])
    expect(decoded.state.savedEvents).toEqual(['fuji'])
  }
})

test('empty tab explains how to collect places and opens the wishlist', async ({ page }) => {
  await seed(page)
  await expect(visitedTab(page)).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page.getByRole('heading', { name: '最初の思い出を残そう' })).toBeVisible()
  await page.getByRole('button', { name: '行きたいから選ぶ' }).click()
  await expect(page).toHaveURL(/#\/saved$/)
})

test('personal ratings round-trip without changing the snapshot, date or legacy unrated visits', () => {
  const before = { ...createInitialState(), visitedPlaces: [visit], savedWebSpots: [spot] }
  const rated = { ...before, visitedPlaces: rateVisitedPlace(before.visitedPlaces, visit, 5) }
  expect(rated.visitedPlaces[0]).toEqual({ ...visit, rating: 5 })
  expect(decodeStoredState(JSON.stringify(rated))).toEqual({ state: rated, problem: null })
  expect(before.visitedPlaces[0]).not.toHaveProperty('rating')
  expect(rateVisitedPlace(rated.visitedPlaces, visit, null)).toEqual([visit])
})

test('rate from one to five stars, edit from detail, clear and preserve across reload', async ({
  page,
}) => {
  await seed(page, { visitedPlaces: [visit] })
  const rating = page.getByRole('group', { name: `${spot.name}の自分の評価`, exact: true })
  await expect(rating).toContainText('未評価')
  for (const stars of [1, 2, 3, 4, 5]) {
    await rating.getByRole('button', { name: `${stars}つ星`, exact: true }).click()
    await expect.poll(async () => (await stored(page)).visitedPlaces[0].rating).toBe(stars)
  }
  await page.reload()
  await expect(rating.getByRole('button', { name: '5つ星' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: `${spot.name}の詳細を見る` }).click()
  await rating.getByRole('button', { name: '3つ星' }).click()
  await visitedTab(page).click()
  await expect(rating).toContainText('3 / 5')
  expect((await stored(page)).visitedPlaces[0].recordedAt).toBe(stamp)
  await rating.getByRole('button', { name: '評価を解除' }).click()
  await expect.poll(async () => (await stored(page)).visitedPlaces[0].rating).toBeUndefined()
  await page.reload()
  await expect(rating).toContainText('未評価')
  expect((await stored(page)).savedWebSpots).toEqual([])
})

test('sample outing can be collected without wishlist changes and survives reload', async ({
  page,
}) => {
  await seed(page, { savedEvents: ['fuji'] }, '/saved')
  await page.locator('.saved-outing > button').first().click()
  await expect(page).toHaveURL(/#\/events\/fuji$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('富士山と、湖畔の小さな旅')
  const title = await page.getByRole('heading', { level: 1 }).innerText()
  await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await expect.poll(async () => (await stored(page)).visitedPlaces.length).toBe(1)
  await page.getByRole('button', { name: '行きたいに保存済み', exact: true }).click()
  await visitedTab(page).click()
  await expect(page.locator('.visited-list strong')).toHaveText([title])
  await page.reload()
  await expect(page.locator('.visited-list strong')).toHaveText([title])
  await page.getByRole('button', { name: `${title}の詳細を見る`, exact: true }).click()
  await expect(visitedTab(page)).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: '行ったところに追加済み・一覧を見る' }).click()
  expect((await stored(page)).visitedPlaces).toHaveLength(1)
  expect((await stored(page)).savedEvents).toEqual([])
})

test('Web visit retains its detail after unsaving and reload; deletion can be cancelled', async ({
  page,
}) => {
  await seed(page, { savedWebSpots: [spot] }, `/web-spots/${spot.id}`)
  await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await page.getByRole('button', { name: '行きたいから外す', exact: true }).click()
  await expect.poll(async () => (await stored(page)).savedWebSpots.length).toBe(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: spot.name, exact: true })).toBeVisible()
  await visitedTab(page).click()
  const detail = page.getByRole('button', { name: `${spot.name}の詳細を見る`, exact: true })
  await detail.click()
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(detail).toBeFocused()
  await page.getByRole('button', { name: `${spot.name}の訪問記録を削除`, exact: true }).click()
  await page.getByRole('button', { name: 'キャンセル', exact: true }).click()
  expect((await stored(page)).visitedPlaces).toHaveLength(1)
  await detail.click()
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).last().click()
  await visitedTab(page).click()
  await page.getByRole('button', { name: `${spot.name}の訪問記録を削除`, exact: true }).click()
  await page.getByRole('button', { name: '訪問記録を削除', exact: true }).click()
  await expect.poll(async () => (await stored(page)).visitedPlaces.length).toBe(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: '最初の思い出を残そう' })).toBeVisible()
  expect((await stored(page)).savedWebSpots[0].name).toBe(spot.name)
})

test('newest records come first, missing catalog entries stay readable, and narrow screens fit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await seed(page, {
    visitedPlaces: [
      visit,
      {
        kind: 'outing',
        id: 'retired-place',
        title: '以前のお出かけ',
        area: '神奈川県',
        recordedAt: '2026-09-17T03:00:00Z',
      },
    ],
  })
  await expect(page.locator('.visited-list strong')).toHaveText(['以前のお出かけ', spot.name])
  await expect(page.getByText('現在の掲載情報はありません')).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(5)
  expect(
    await page.locator('.phone-screen').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
  await page.getByRole('button', { name: `${spot.name}の訪問記録を削除`, exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
})

test('protected storage disables additions and removals without rewriting original bytes', async ({
  page,
}) => {
  await seed(page, { visitedPlaces: [visit], memo: null }, `/web-spots/${spot.id}`)
  const before = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)
  await visitedTab(page).click()
  await expect(
    page.getByRole('button', { name: `${spot.name}の訪問記録を削除`, exact: true }),
  ).toBeDisabled()
  await expect(page.getByRole('button', { name: '4つ星', exact: true })).toBeDisabled()
  await page.goto('/#/events/fuji')
  await expect(page.getByRole('button', { name: '行ったところに追加', exact: true })).toBeDisabled()
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(before)
})

test('failed write keeps the last stored version and retry persists the visit', async ({
  page,
}) => {
  await seed(page, {}, '/events/fuji')
  const before = await stored(page)
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem
    window.storageTest = { fail: true, writes: 0, read: () => localStorage.getItem(key) }
    Storage.prototype.setItem = function (name, value) {
      if (name === key && window.storageTest.fail)
        throw new DOMException('test quota', 'QuotaExceededError')
      return original.call(this, name, value)
    }
  }, STORAGE_KEY)
  await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(await stored(page)).toEqual(before)
  await page.getByRole('button', { name: '保存の状態を確認' }).click()
  await page.evaluate(() => {
    window.storageTest.fail = false
  })
  await page.getByRole('button', { name: '保存をもう一度試す' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await visitedTab(page).click()
  await page.reload()
  await expect(page.locator('.visited-list article')).toHaveCount(1)
})
