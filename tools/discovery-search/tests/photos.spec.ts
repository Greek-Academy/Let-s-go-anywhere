import { test, expect, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import { driveQuery, driveTheme } from '../../../src/domain/driveSearch'
import { parseWebSearchResult } from '../../../src/domain/webSearch'
import { fromWebSpot } from '../../../src/sharing/candidates'
// @ts-expect-error Synthetic provider fixtures, no external calls.
import { runComparison } from '../../spot-comparison/providers.mjs'

const drive = driveQuery('default', undefined, ['自然'])
const query = { stationId: '1130208', region: '東京都 新宿駅周辺', theme: driveTheme(drive), drive }
async function fixture() {
  const result = await runComparison({ query, demo: true, searchProvider: 'brave' })
  result.mode = 'live'
  result.spots = result.spots.slice(0, 2)
  for (const spot of result.spots) spot.travel.status = 'calculated'
  result.spots[0].name = '写真表示の検証スポット'
  const now = Date.now()
  result.spots[0].googlePhoto = {
    imageUrl: 'https://lh3.googleusercontent.com/fixture-photo',
    sourceUrl: 'https://www.google.com/maps/photoviewer?photo=fixture',
    authors: [{ name: '検証用の撮影者', url: 'https://www.google.com/maps/contrib/123' }],
    checkedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 600000).toISOString(),
  }
  return result
}
async function enter(page: Page, result: unknown, fail = false) {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['自然']
  state.discover.region = 'station'
  state.discover.stationId = query.stationId
  await page.addInitScript((s) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
  }, state)
  await page.route('https://lh3.googleusercontent.com/**', (r) =>
    fail
      ? r.abort()
      : r.fulfill({ path: 'public/images/search-journey/oirase.jpg', contentType: 'image/jpeg' }),
  )
  await page.route('**/api/spot-search/comparison-status', (r) =>
    r.fulfill({
      json: {
        demo: false,
        configured: true,
        searchProvider: 'brave',
        busy: false,
        token: 'a'.repeat(64),
        maxAttempts: null,
        attempts: [],
      },
    }),
  )
  await page.route('**/api/spot-search/compare', (r) => r.fulfill({ json: result }))
  await page.goto('/#/discover')
  await page.getByRole('button', { name: 'この出発地からドライブ先を探す', exact: true }).click()
  await expect(page.locator('.web-spot-card')).toHaveCount(2)
}

test('show loaded photos with linked attribution in cards and details; save/share without photo data', async ({
  page,
}, info) => {
  const result = await fixture()
  await enter(page, result)
  const card = page.locator('.web-spot-card').first()
  const image = card.getByRole('img', { name: '写真表示の検証スポットに登録された写真' })
  await expect(image).toBeVisible()
  await expect
    .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  await expect(card.getByText('イメージ', { exact: true })).toHaveCount(0)
  await expect(card.getByRole('link', { name: '検証用の撮影者' })).toHaveAttribute(
    'href',
    result.spots[0].googlePhoto.authors[0].url,
  )
  await expect(card.getByRole('link', { name: '写真の出典' })).toHaveAttribute(
    'href',
    result.spots[0].googlePhoto.sourceUrl,
  )
  await expect(card.locator('button a')).toHaveCount(0)
  await expect(page.locator('.web-spot-card').nth(1).locator('.spot-illustration')).toBeVisible()
  if (process.env.CAPTURE_SEARCH_PHOTOS && info.project.name === 'desktop') {
    await card.scrollIntoViewIfNeeded()
    await page
      .locator('.mobile-frame')
      .screenshot({ path: 'docs/reviews/search-result-photos/card.png' })
  }
  await card.getByRole('button', { name: '写真表示の検証スポットの詳細を見る' }).click()
  await expect(page.locator('.detail-hero .web-spot-photo img')).toBeVisible()
  // Measure both elements in one frame while the screen slides into place.
  const creditClearance = await page
    .locator('.detail-hero .web-spot-photo-credit')
    .evaluate(
      (credit) =>
        document.querySelector('.detail-body')!.getBoundingClientRect().top -
        credit.getBoundingClientRect().bottom,
    )
  expect(creditClearance).toBeGreaterThanOrEqual(0)
  if (process.env.CAPTURE_SEARCH_PHOTOS && info.project.name === 'desktop') {
    await page
      .locator('.mobile-frame')
      .screenshot({ path: 'docs/reviews/search-result-photos/detail.png' })
  }
  await page
    .locator('.detail-body')
    .getByRole('button', { name: '行きたいに保存', exact: true })
    .click()
  const stored = await page.evaluate(() => localStorage.getItem('driveplus.mock.v1')!)
  for (const value of ['googlePhoto', 'googleusercontent.com', 'photoviewer', '検証用の撮影者'])
    expect(stored).not.toContain(value)
  const parsed = await parseWebSearchResult(result, query)
  expect(JSON.stringify(fromWebSpot(parsed.spots[0]))).not.toContain('googlePhoto')
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(page.locator('.web-spot-card').first().locator('.web-spot-photo img')).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  await page.reload()
  await expect(page.locator('.saved-web-spot')).toHaveCount(1)
  await expect(page.locator('.web-spot-photo')).toHaveCount(0)
})

test('failed image falls back to the matching illustration and remains navigable, without re-searching', async ({
  page,
}) => {
  let imageRequests = 0
  page.on('request', (r) => {
    if (r.url().includes('fixture-photo')) imageRequests++
  })
  await enter(page, await fixture(), true)
  const card = page.locator('.web-spot-card').first()
  await expect(card.locator('.spot-illustration')).toBeVisible()
  await expect(card.locator('.web-spot-photo-credit')).toHaveCount(0)
  expect(imageRequests).toBe(1)
  await card.getByRole('button', { name: '写真表示の検証スポットの詳細を見る' }).click()
  await expect(
    page.getByRole('heading', { name: '写真表示の検証スポット', exact: true }),
  ).toBeVisible()
})

test('expiry removes photos and attribution without requesting replacements', async ({ page }) => {
  const now = Date.now()
  await page.clock.install({ time: now })
  const result = await fixture()
  result.spots[0].googlePhoto.checkedAt = new Date(now - 300000).toISOString()
  result.spots[0].googlePhoto.expiresAt = new Date(now + 300000).toISOString()
  let searches = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/compare')) searches++
  })
  await enter(page, result)
  await expect(page.locator('.web-spot-photo')).toHaveCount(1)
  await page.clock.fastForward(300001)
  await expect(page.locator('.web-spot-photo')).toHaveCount(0)
  await expect(page.locator('.web-spot-card').first().locator('.spot-illustration')).toBeVisible()
  expect(searches).toBe(1)
})

test('invalid photo URLs and synthetic search results never become real place photos', async () => {
  const result = await fixture()
  for (const imageUrl of [
    'javascript:alert(1)',
    'https://lh3.googleusercontent.com.evil.example/photo',
    'https://secret@lh3.googleusercontent.com/photo',
  ]) {
    result.spots[0].googlePhoto.imageUrl = imageUrl
    const parsed = await parseWebSearchResult(result, query)
    expect(parsed.spots).toHaveLength(2)
    expect(parsed.spots[0].googlePhoto).toBeUndefined()
  }
  const sample = await fixture()
  sample.mode = 'sample'
  for (const spot of sample.spots) spot.travel.status = 'sample'
  expect((await parseWebSearchResult(sample, query)).spots[0].googlePhoto).toBeUndefined()
})

test('保存直後は同じ検索の写真・所要時間・評価を表示。地図の外部確認と検索を分け、期限切れでも場所は残る', async ({
  page,
}) => {
  const now = Date.now()
  await page.clock.install({ time: now })
  const result = await fixture()
  const place = result.spots[0]
  place.googleRating = {
    rating: 4.2,
    count: 22,
    mapsUrl: 'https://maps.google.com/?cid=444',
    checkedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 600000).toISOString(),
    attributions: [],
  }
  const searches: (typeof query)[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/compare'))
      searches.push(request.postDataJSON())
  })
  await enter(page, result)
  const first = page.locator('.web-spot-card').first()
  const duration = await first.locator('.drive-travel-info span').first().innerText()
  await first.getByRole('button', { name: place.name + 'の詳細を見る' }).click()
  const detail = page.locator('.detail-body')
  await expect(detail.getByRole('button').first()).toHaveText('行きたいに保存')
  await detail.getByRole('button', { name: '行きたいに保存', exact: true }).click()
  await detail.getByRole('button', { name: '行きたいに保存済み・一覧を見る' }).click()
  const saved = page.locator('.saved-web-spot')
  await expect(saved.locator('.web-spot-photo img')).toBeVisible()
  await expect(saved.locator('button a')).toHaveCount(0)
  await saved.getByRole('button', { name: '経路を調べる' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('新宿駅（東京都）')
  await expect(dialog).toContainText(place.name)
  const href = await dialog.getByRole('link', { name: 'Google マップを開く' }).getAttribute('href')
  const route = new URL(href!)
  expect(route.origin + route.pathname).toBe('https://www.google.com/maps/dir/')
  expect(Object.fromEntries(route.searchParams)).toEqual({
    api: '1',
    origin: '東京都 新宿駅',
    destination: place.area + ' ' + place.name,
    travelmode: 'driving',
  })
  await dialog.getByRole('button', { name: 'アプリに戻る' }).click()
  await saved.getByRole('button', { name: place.name + 'の詳細を見る' }).click()
  await expect(page.locator('.detail-hero .web-spot-photo img')).toBeVisible()
  await expect(detail.locator('.drive-travel-info')).toContainText(duration)
  await expect(detail.locator('.google-place-rating')).toContainText('4.2')
  await expect(detail.getByRole('button', { name: '共有を試す（この端末のみ）' })).toBeVisible()
  await page.clock.fastForward(601000)
  await expect(page.locator('.web-spot-photo, .google-place-rating')).toHaveCount(0)
  await expect(detail.locator('.drive-travel-info')).not.toContainText(duration)
  await expect(detail.locator('.spot-expiry')).toContainText(
    '場所は保存されています。Google Mapsの写真・評価・所要時間は取得から10分が過ぎたため表示を終了しました。',
  )
  await detail.getByRole('button', { name: 'Google マップでルートを見る' }).click()
  await dialog.getByRole('button', { name: 'アプリに戻る' }).click()
  expect(searches).toHaveLength(1)
  await detail.getByRole('button', { name: '同じ条件で探し直す' }).click()
  // After saving, a separate preference query may follow the repeated search.
  const normalSearches = () =>
    searches.filter((s) => !('purpose' in s && s.purpose === 'preferences'))
  await expect.poll(() => normalSearches().length).toBe(2)
  await expect(page.locator('.web-spot-card')).toHaveCount(2)
  expect(normalSearches()).toEqual([searches[0], searches[0]])
})

test('保存した順で並べ替え、絞り込み中に誤って外した場所も追加検索なしで元に戻せる', async ({
  page,
}) => {
  const result = await fixture()
  result.spots[1].name = '森のキャンプ場'
  await enter(page, result)
  for (const spot of result.spots)
    await page.getByRole('button', { name: spot.name + 'を保存', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  const saved = page.locator('.saved-web-spot .saved-outing strong')
  await expect(saved).toHaveText(['森のキャンプ場', '写真表示の検証スポット'])
  await page.getByRole('combobox', { name: '種類ごとの並び順' }).selectOption('oldest')
  await expect(saved).toHaveText(['写真表示の検証スポット', '森のキャンプ場'])
  await page.getByRole('searchbox', { name: '保存した場所を絞り込む' }).fill('森')
  await expect(saved).toHaveText(['森のキャンプ場'])
  await page.getByRole('button', { name: '森のキャンプ場を保存解除' }).click()
  await expect(saved).toHaveCount(0)
  await page.getByRole('button', { name: '元に戻す', exact: true }).click()
  await expect(saved).toHaveText(['森のキャンプ場'])
  await page.getByRole('button', { name: '絞り込みを解除' }).click()
  await expect(saved).toHaveCount(2)
  await page.reload()
  await expect(saved).toHaveCount(2)
  await page.locator('.saved-outing > button').first().click()
  await expect(page.locator('.spot-expiry')).toContainText('場所は保存されています。')
  await expect(page.locator('.spot-expiry')).not.toContainText('過ぎたため')
  await expect(page.getByRole('button', { name: '同じ条件で探し直す' })).toHaveCount(0)
})

test('詳細を開いた時だけ追加の写真を読み込み、スワイプ・拡大・矢印で切り替えて出典を表示する', async ({
  page,
}) => {
  const result = await fixture()
  const spot = result.spots[0]
  spot.googlePhoto.hasMore = true
  const photos = [2, 3].map((i) => ({
    ...spot.googlePhoto,
    imageUrl: spot.googlePhoto.imageUrl + i,
    sourceUrl: spot.googlePhoto.sourceUrl + i,
    authors: [{ name: '撮影者' + i, url: 'https://www.google.com/maps/contrib/' + i }],
  }))
  const requests: unknown[] = []
  await page.route('**/api/spot-search/detail-photos', (r) => {
    requests.push(r.request().postDataJSON())
    return r.fulfill({
      json: { photos: [spot.googlePhoto, ...photos, { ...photos[0], imageUrl: 'data:malformed' }] },
    })
  })
  await enter(page, result)
  expect(requests).toHaveLength(0)
  await page.getByRole('button', { name: spot.name + 'の詳細を見る' }).click()
  const hero = page.locator('.detail-hero')
  await expect(hero.getByText('1 / 3')).toBeVisible()
  expect(requests).toEqual([{ name: spot.name, area: spot.area, hasCover: true }])
  const picture = hero.getByRole('button', { name: spot.name + 'の写真を拡大' })
  await picture.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('1 / 3')).toBeVisible()
  await dialog.getByRole('button', { name: '次の写真' }).click()
  await expect(dialog.getByText('2 / 3')).toBeVisible()
  await expect(dialog.getByRole('link', { name: '撮影者2' })).toHaveAttribute(
    'href',
    photos[0].authors[0].url,
  )
  await expect(dialog.getByRole('link', { name: '写真の出典' })).toHaveAttribute(
    'href',
    photos[0].sourceUrl,
  )
  await dialog.getByRole('button', { name: '前の写真' }).click()
  await expect(dialog.getByText('1 / 3')).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(dialog.getByText('3 / 3')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(hero.getByText('3 / 3')).toBeVisible()
  const bounds = (await picture.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width / 2 + 55, bounds.y + 74)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2 - 55, bounds.y + 75, { steps: 4 })
  await page.mouse.up()
  await expect(hero.getByText('1 / 3')).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await page
    .locator('.detail-body')
    .getByRole('button', { name: '行きたいに保存', exact: true })
    .click()
  expect(requests).toHaveLength(1)
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toMatch(
    /googleusercontent|photoviewer|撮影者2/,
  )
})
