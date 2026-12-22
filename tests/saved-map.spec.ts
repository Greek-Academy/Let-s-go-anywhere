import { test, expect } from './support/mapFixture'
import type { AppState } from '../src/state/model'
import { decodeStoredState } from '../src/state/storage'
import { savedMapPlaces, filterSavedMapPlaces } from '../src/domain/savedMap'
import { decodePlaceLocation } from '../src/domain/placeLocation'
import {
  data,
  spot,
  position,
  seed,
  stored,
  target,
  count,
  selectFromList,
} from './helpers/savedMap'

test('legacy records keep all saves, visits and ratings; only confirmed identity combines different records', () => {
  const state = data()
  const legacy = { ...state } as Partial<AppState>
  delete legacy.savedMap
  delete legacy.placeLocations
  const decoded = decodeStoredState(JSON.stringify(legacy))
  expect(decoded.problem).toBeNull()
  expect(decoded.state.savedWebSpots).toEqual(state.savedWebSpots)
  expect(decoded.state.visitedPlaces).toEqual(state.visitedPlaces)
  expect(savedMapPlaces(decoded.state, [])).toHaveLength(4)
  const sameName = { ...spot(2), name: spot(1).name, area: spot(1).area }
  state.savedWebSpots = [spot(1), sameName]
  state.visitedPlaces = []
  expect(savedMapPlaces(state, [])).toHaveLength(2)
  state.placeLocations[1].location = position(1)
  const merged = savedMapPlaces(state, [])
  expect(merged).toHaveLength(1)
  expect(merged[0].recordKeys).toHaveLength(2)
  state.savedWebSpots = [spot(1), spot(2)]
  expect(decodeStoredState(JSON.stringify(state)).problem).toBeNull()
  expect(() => decodePlaceLocation({ ...position(1), latitude: NaN })).toThrow()
  expect(() => decodePlaceLocation({ ...position(1), sourceId: 'https://evil.test' })).toThrow()
})

test('ratings use OR, include unrated, and never filter all or wishlist', () => {
  const places = savedMapPlaces(data(), [])
  expect(filterSavedMapPlaces(places, { filter: 'visited', ratings: [4, 5] })).toHaveLength(2)
  expect(
    filterSavedMapPlaces(places, { filter: 'visited', ratings: [4] }).map((p) => p.title),
  ).toEqual(['検証施設2'])
  expect(filterSavedMapPlaces(places, { filter: 'visited', ratings: [5, 'unrated'] })).toHaveLength(
    2,
  )
  expect(filterSavedMapPlaces(places, { filter: 'all', ratings: [3] })).toHaveLength(4)
  expect(filterSavedMapPlaces(places, { filter: 'saved', ratings: [3] })).toHaveLength(2)
})

test('five tabs, rating filters, combined pins and card agree; view survives detail, edits and reload without lookup', async ({
  page,
}) => {
  let lookups = 0
  await page.route('**/api/spot-search/**', (r) => {
    lookups++
    return r.fulfill({ status: 503, json: { error: 'Not requested by map' } })
  })
  await seed(page, data())
  await expect(page.getByRole('navigation').getByRole('button')).toHaveText([
    '見つける',
    '行きたい',
    '行ったところ',
    '地図で見る',
    '車を探す',
  ])
  await count(page, 4)
  for (const label of ['すべて', '行きたい', '行ったところ'])
    await expect(target(page, label)).toBeInViewport({ ratio: 1 })
  await target(page, '行ったところ').click()
  const stars = page.locator('.saved-map-ratings')
  await stars.getByRole('button', { name: '★4', exact: true }).click()
  await count(page, 1)
  await stars.getByRole('button', { name: '★5', exact: true }).click()
  await count(page, 2)
  await selectFromList(page, '検証施設1')
  await expect(page.locator('.saved-map-card')).toContainText('♥ 行きたい・✓ 行ったところ')
  await page.getByRole('button', { name: '地図を拡大', exact: true }).click()
  const before = (await stored(page)).savedMap
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('検証施設1')
  await page.getByRole('button', { name: '3つ星', exact: true }).click()
  await page.getByRole('button', { name: '行きたいから外す', exact: true }).click()
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await count(page, 1)
  // Leaflet rounds a restored view to sub-pixel coordinates.
  expect((await stored(page)).savedMap.center.lat).toBeCloseTo(before.center.lat, 5)
  expect((await stored(page)).savedMap.center.lng).toBeCloseTo(before.center.lng, 5)
  expect((await stored(page)).savedMap.zoom).toEqual(before.zoom)
  await expect(page.locator('.saved-map-card')).toHaveCount(0)
  await target(page, 'すべて').click()
  await count(page, 4)
  await target(page, '行きたい').click()
  await count(page, 1)
  await page.reload()
  await count(page, 1)
  await target(page, '行ったところ').click()
  await stars.getByRole('button', { name: 'すべて', exact: true }).click()
  await stars.getByRole('button', { name: '未評価', exact: true }).click()
  await count(page, 1)
  await stars.getByRole('button', { name: '★5', exact: true }).click()
  await count(page, 1)
  await stars.getByRole('button', { name: '未評価', exact: true }).click()
  await count(page, 0)
  await expect(
    page.getByText('この条件に合う場所は0件です。表示対象や自分の評価を変えてください。'),
  ).toBeVisible()
  expect(lookups).toBe(0)
  await page.getByRole('button', { name: 'マイページを開く', exact: true }).click()
  await expect(page).toHaveURL(/#\/profile$/)
})

test('coincident pins offer every place and visit deletion preserves the wishlist after reload', async ({
  page,
}) => {
  const state = data()
  state.placeLocations = state.placeLocations.map((b) => ({
    ...b,
    location: { ...b.location, latitude: 35.71, longitude: 139.78 },
  }))
  await seed(page, state)
  await page.getByRole('button', { name: '4か所の場所を選ぶ' }).click()
  await expect(page.getByRole('dialog').locator('article')).toHaveCount(4)
  await page
    .getByRole('dialog')
    .locator('article')
    .nth(1)
    .getByRole('button', { name: 'この場所を選ぶ' })
    .click()
  await expect(page.locator('.saved-map-card')).toContainText('検証施設2')
  await page
    .getByRole('navigation')
    .getByRole('button', { name: '行ったところ', exact: true })
    .click()
  await page.getByRole('button', { name: '検証施設2の訪問記録を削除', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '訪問記録を削除', exact: true })
    .click()
  await page
    .getByRole('navigation')
    .getByRole('button', { name: '地図で見る', exact: true })
    .click()
  await count(page, 4)
  await target(page, '行ったところ').click()
  await count(page, 3)
  await target(page, '行きたい').click()
  await count(page, 2)
  await page.reload()
  await count(page, 2)
  expect((await stored(page)).savedWebSpots).toHaveLength(2)
  expect((await stored(page)).visitedPlaces).toHaveLength(3)
})

test('saved link details coexist with the places and public lists entrance without losing map data', async ({
  page,
}) => {
  const state = data()
  state.links = [
    {
      id: 'map-link',
      title: '地図から開く保存リンク',
      url: 'https://example.com/map-link',
      source: 'web',
      addedAt: '2026-12-08T03:00:00.000Z',
    },
  ]
  state.placeLocations.push({ recordKey: 'link_map-link', location: position(5) })
  await seed(page, state)
  await target(page, '行きたい').click()
  await count(page, 3)
  await selectFromList(page, '地図から開く保存リンク')
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click()
  await expect(page).toHaveURL(/#\/saved\?link=map-link$/)
  await expect(page.getByRole('dialog')).toContainText('地図から開く保存リンク')
  await expect(page.getByRole('link', { name: '元のページを開く', exact: true })).toHaveAttribute(
    'href',
    'https://example.com/map-link',
  )
  await page.getByRole('button', { name: 'アプリに戻る', exact: true }).click()
  await page.getByRole('button', { name: '場所・リストを探す', exact: true }).click()
  await expect(page.getByRole('dialog').getByLabel('場所の名前')).toBeVisible()
  await page.getByRole('dialog').getByRole('tab', { name: 'みんなのリスト' }).click()
  await expect(
    page.getByText('この確認用画面では公開リストに接続していません。', { exact: false }),
  ).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: '地図で見る' }).click()
  await count(page, 3)
  await page.reload()
  await count(page, 3)
  const after = await stored(page)
  expect(after.savedMap.filter).toBe('saved')
  expect(after.links).toEqual(state.links)
  expect(after.savedWebSpots).toEqual(state.savedWebSpots)
  expect(after.visitedPlaces).toEqual(state.visitedPlaces)
  expect(after.placeLocations).toEqual(state.placeLocations)
})

test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed' && page.url() !== 'about:blank')
    await info.attach('操作後の画面', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
})
