import { spot } from './helpers/savedMap'
import { openHomeForTest } from './helpers/onboarding'
import { expectMapStationCount } from './support/mapFixture'
import { expect, test } from './support/mapFixture'
import type { Page } from '@playwright/test'
import {
  createRealMapState,
  filterRealStations,
  findPilotArea,
  insideBounds,
  stationRegions,
  realStations,
  stationSnapshot,
} from '../src/domain/realStations'
import { railStation } from '../src/domain/railStations'
import { distanceMetres, nearbyRadius } from '../src/domain/nearbyStations'
import { evaluateExternalRequest } from '../src/domain/externalLinks'
import { createInitialState } from '../src/state/model'
import { decodeStoredState } from '../src/state/storage'
import { mapPattern, mapFixture } from './support/mapFixture'

async function enter(page: Page) {
  await page.goto('/#/welcome')
  await openHomeForTest(page)
  await page.getByRole('navigation').getByRole('button', { name: '車を探す', exact: true }).click()
}
const state = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))

test('snapshot is bounded, traceable, and rental/sharing filters use coordinates without inventing availability', () => {
  expect(realStations).toHaveLength(2927)
  expect(new Set(realStations.map((station) => station.id)).size).toBe(2927)
  expect(stationSnapshot.osm3s.copyright).toContain('ODbL')
  for (const region of stationRegions) {
    const stations = realStations.filter((station) => station.region === region.name)
    expect(stations).toHaveLength(region.snapshot.elements.length)
    for (const station of stations) {
      expect(station.sourceUrl).toMatch(
        /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/,
      )
      expect(insideBounds(station, findPilotArea(region.name)!.bounds)).toBe(true)
      expect(station).not.toHaveProperty('available')
    }
  }
  const map = { ...createRealMapState(), bounds: findPilotArea('京都中心部')!.bounds }
  expect(filterRealStations({ ...map, type: 'カーシェア' })).toHaveLength(2)
  expect(filterRealStations({ ...map, providers: ['トヨタレンタカー'] })).toHaveLength(1)
  expect(filterRealStations({ ...map, unsupported: true })).toHaveLength(0)
  expect(filterRealStations({ ...map, bounds: findPilotArea('京都駅')!.bounds })).toHaveLength(6)
  expect(findPilotArea('東京')?.name).toBe('東京駅')
})

test('legacy data survives the map upgrade; invalid coordinates and unknown outbound station IDs fail closed', () => {
  const old = createInitialState()
  old.savedStations = ['times-shibuya']
  const { realMap: _, ...legacy } = old
  const parsed = decodeStoredState(JSON.stringify(legacy))
  expect(parsed.problem).toBeNull()
  expect(parsed.state.realMap).toEqual(createRealMapState())
  expect(parsed.state.savedStations).toEqual(['times-shibuya'])
  expect(
    decodeStoredState(
      JSON.stringify({ ...old, realMap: { ...old.realMap, center: { lat: 500, lng: 100 } } }),
    ).problem,
  ).toBe('invalid')
  expect(
    evaluateExternalRequest({ type: 'station-snapshot', id: 'https://evil.example', target: 'map' })
      .block,
  ).toBe('invalid')
  const decision = evaluateExternalRequest({
    type: 'station-snapshot',
    id: 'osm-node-3188028961',
    target: 'map',
  })
  expect(new URL(decision.destination!.url).searchParams.get('query')).toBe('35.010531,135.758918')
  expect(
    evaluateExternalRequest({ type: 'listing', catalogSource: 'sample', kind: 'map' }).block,
  ).toBe('sample')
})

test('real map pins open a sheet, then detail, save, persist, and return to map and saved cars', async ({
  page,
}) => {
  await enter(page)
  await page.getByRole('button', { name: '京都中心部', exact: true }).click()
  await expectMapStationCount(page, 10)
  await expect(page.locator('.real-map-credits')).toContainText('OpenStreetMap contributors')
  await page.getByRole('button', { name: '車の事業者フィルター' }).click()
  await page.getByRole('checkbox', { name: 'トヨタレンタカー', exact: true }).check()
  await page.getByRole('button', { name: 'この条件で表示', exact: true }).click()
  await page
    .getByRole('button', { name: 'トヨタレンタカー・レンタカーの詳細カード', exact: true })
    .click()
  await expect(page.getByRole('dialog')).toContainText('空き状況・料金')
  await page.getByRole('button', { name: '拠点の詳細・保存へ' }).click()
  await expect(page.getByRole('heading', { name: 'トヨタレンタカー', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '車候補に保存', exact: true }).click()
  await page.getByRole('button', { name: '公式で空き状況・予約を確認' }).click()
  await expect(page.getByRole('link', { name: '公式の検索ページを開く' })).toHaveAttribute(
    'href',
    'https://rent.toyota.co.jp/shop/',
  )
  await expect(page.getByRole('dialog')).toContainText('自動で引き継がれません')
  await page.getByRole('button', { name: 'アプリに戻る', exact: true }).click()
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(page.locator('.real-map-pin.selected')).toHaveCount(1)
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  await page.getByRole('button', { name: '車候補 1', exact: true }).click()
  await expect(page.locator('.real-station-card')).toContainText('トヨタレンタカー')
  await page.reload()
  await page.locator('.real-station-main').click()
  await expect(page.getByRole('button', { name: '車候補から外す', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '車候補から外す', exact: true }).click()
  expect((await state(page)).savedStations).toEqual([])
})

test('area, type and provider filters apply equally to map and list; unknown areas have no invented pins', async ({
  page,
}) => {
  await enter(page)
  await page.getByLabel('駅名・地域から車を探す', { exact: true }).fill('京都駅')
  await page.getByRole('button', { name: '地域を検索', exact: true }).click()
  await expectMapStationCount(page, 6)
  await page.getByRole('button', { name: 'カーシェア', exact: true }).click()
  await expectMapStationCount(page, 0)
  await page.getByRole('button', { name: '全国の掲載拠点を表示', exact: true }).click()
  await page.getByRole('button', { name: '京都中心部', exact: true }).click()
  await page.getByRole('button', { name: '車の事業者フィルター' }).click()
  await page.getByRole('checkbox', { name: 'トヨタレンタカー', exact: true }).check()
  await page.getByRole('button', { name: 'この条件で表示', exact: true }).click()
  await expectMapStationCount(page, 1)
  await page.getByRole('button', { name: '一覧で見る', exact: true }).click()
  await expect(page.locator('.real-station-card')).toHaveCount(1)
  await page.locator('.real-station-main').click()
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(page.locator('.real-station-main')).toBeFocused()
  await page.getByRole('main').getByRole('button', { name: '地図で見る', exact: true }).click()
  await page.getByLabel('駅名・地域から車を探す', { exact: true }).fill('未登録の地名テスト')
  await page.getByRole('button', { name: '地域を検索', exact: true }).click()
  await expectMapStationCount(page, 0)
  await expect(
    page.getByRole('status').filter({ hasText: 'この地名・拠点名は見つかりませんでした' }),
  ).toBeVisible()
  await page.getByRole('button', { name: '掲載外の地域・拠点を探す', exact: true }).click()
  await expect(page.getByLabel('探す駅・地域', { exact: true })).toHaveValue('未登録の地名テスト')
})

test('zoom and explicit viewport search persist without fetching new stations or leaking private data', async ({
  page,
  context,
}) => {
  const external: string[] = []
  context.on('request', (request) => {
    if (request.url().startsWith('https://')) external.push(request.url())
  })
  await enter(page)
  await page.getByLabel('駅名・地域から車を探す', { exact: true }).fill('京都駅')
  await page.getByRole('button', { name: '地域を検索', exact: true }).click()
  await expect
    .poll(async () => Math.abs((await state(page)).realMap.center.lat - railStation('100216')!.lat))
    .toBeLessThan(0.001)
  const zoom = (await state(page)).realMap.zoom
  await page.getByRole('button', { name: '地図を拡大', exact: true }).click()
  await expect.poll(async () => (await state(page)).realMap.zoom).toBe(zoom + 1)
  await page.getByRole('button', { name: '移動したエリアで検索', exact: true }).click()
  const before = (await state(page)).realMap
  expect(before.appliedArea).toBe('表示中の地図範囲')
  const count = filterRealStations(before).length
  expect(count).toBeLessThan(10)
  await page.getByRole('button', { name: '一覧で見る', exact: true }).click()
  await page.getByRole('main').getByRole('button', { name: '地図で見る', exact: true }).click()
  await expectMapStationCount(page, count)
  expect((await state(page)).realMap.zoom).toBe(before.zoom)
  expect(Math.abs((await state(page)).realMap.center.lat - before.center.lat)).toBeLessThan(0.001)
  await page.setViewportSize({ width: 360, height: 740 })
  await expect
    .poll(async () => Math.abs((await state(page)).realMap.center.lat - before.center.lat))
    .toBeLessThan(0.001)
  await page.reload()
  await expectMapStationCount(page, count)
  expect((await state(page)).realMap.bounds).toEqual(before.bounds)
  expect(external.length).toBeGreaterThan(0)
  expect(
    external.every((url) =>
      /^https:\/\/cyberjapandata\.gsi\.go\.jp\/xyz\/experimental_bvmap\/\d+\/\d+\/\d+\.pbf$/.test(
        url,
      ),
    ),
  ).toBe(true)
})

test('tile failure offers retry and retains usable station list', async ({ page, context }) => {
  await context.route(mapPattern, (route) => route.abort())
  await enter(page)
  await page.getByRole('button', { name: '京都中心部', exact: true }).click()
  await expect(page.locator('.real-map-status')).toContainText('地図を読み込めません')
  await context.route(mapPattern, (route) =>
    route.fulfill({ body: mapFixture, contentType: 'application/vnd.mapbox-vector-tile' }),
  )
  await page.getByRole('button', { name: '地図を再読み込み' }).click()
  await expect(page.locator('[data-map-ready="true"]').first()).toBeVisible()
  await expect(page.locator('.real-map-status')).toHaveCount(0)
  await page.getByRole('button', { name: '一覧で見る', exact: true }).click()
  await expect(page.locator('.real-station-card')).toHaveCount(10)
  await page.locator('.real-station-main').first().click()
  await page.getByRole('button', { name: 'この拠点の出典を開く', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('公開地図の登録情報')
  await expect(page.getByRole('link', { name: '拠点の出典を開く', exact: true })).toHaveAttribute(
    'href',
    filterRealStations({ ...createRealMapState(), bounds: findPilotArea('京都中心部')!.bounds })[0]
      .sourceUrl,
  )
})

test('small screens, attribution, filters and map source data remain accessible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await enter(page)
  await page.getByRole('button', { name: '京都中心部', exact: true }).click()
  await expect(page.getByRole('button', { name: '一覧で見る', exact: true })).toBeInViewport()
  await expect(page.locator('.real-map-credits')).toBeInViewport()
  expect(
    await page.locator('.real-cars-screen').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
  await page.getByRole('button', { name: '車の事業者フィルター' }).click()
  await page.getByRole('checkbox', { name: 'タイムズカー', exact: true }).check()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '車の事業者フィルター' })).toBeFocused()
  await expectMapStationCount(page, 10)
  await page.getByRole('button', { name: '出典・掲載範囲', exact: true }).click()
  await expect(page.getByRole('heading', { name: '全国の公開地図に登録された拠点' })).toBeVisible()
  await page.getByText('元データを表示', { exact: true }).click()
  await expect(page.locator('details[open] pre')).toContainText('timestamp_osm_base')
  await expect(page.getByRole('link', { name: '拠点データのODbL 1.0' })).toHaveAttribute(
    'href',
    'https://opendatacommons.org/licenses/odbl/1-0/',
  )
})

test('without a departure, wait for the rider and search around the selected railway station, including kana and ambiguous names', async ({
  page,
  context,
}) => {
  const requests: string[] = []
  context.on('request', (request) => {
    if (request.url().startsWith('https://')) requests.push(request.url())
  })
  await enter(page)
  await expect(page.getByRole('heading', { name: 'どこで車を借りますか？' })).toBeVisible()
  await expect(page.getByRole('button', { name: '現在地から探す' })).toBeVisible()
  await expect(page.locator('.real-map-area')).toHaveCount(0)
  expect(requests).toEqual([])
  const search = async (name: string) => {
    await page.getByLabel('駅名・地域から車を探す', { exact: true }).fill(name)
    await page.getByRole('button', { name: '地域を検索', exact: true }).click()
  }
  await search('いけぶくろ')
  await expect(page.locator('.real-map-heading')).toContainText('池袋駅周辺（東京都）')
  const around = filterRealStations((await state(page)).realMap)
  expect(around.some((station) => !station.name.includes('池袋'))).toBe(true)
  const departure = railStation('1130212')!
  const distances = around.map((s) =>
    distanceMetres(departure, { lat: s.latitude, lng: s.longitude }),
  )
  expect(distances).toEqual([...distances].sort((a, b) => a - b))
  expect(Math.max(...distances)).toBeLessThanOrEqual(nearbyRadius)
  await expectMapStationCount(page, around.length)
  await search('日本橋駅')
  await expect(page.getByRole('dialog')).toContainText('日本橋駅（東京都）')
  await page.getByRole('button', { name: /日本橋駅（大阪府）/ }).click()
  await expect(page.locator('.real-map-heading')).toContainText('日本橋駅周辺（大阪府）')
  await page.reload()
  await expect(page.locator('.real-map-heading')).toContainText('日本橋駅周辺（大阪府）')
  expect((await state(page)).realMap.center.lng).toBeCloseTo(135.5066, 2)
  await page.getByRole('button', { name: '掲載外の地域・拠点を探す', exact: true }).click()
  await expect(page.getByLabel('探す駅・地域', { exact: true })).toHaveValue('大阪府 日本橋駅周辺')
})

test('rental search and the optional driving check both return to the outing that opened them', async ({
  page,
}) => {
  const initial = createInitialState()
  initial.onboarded = true
  initial.discover.region = 'station'
  initial.discover.stationId = '100201'
  await page.addInitScript(
    (data) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(data)),
    initial,
  )
  await page.goto('/#/events/fuji')
  const back = page.getByRole('button', { name: '富士山と、湖畔の小さな旅に戻る', exact: true })
  await page.getByRole('button', { name: '東京駅周辺で車を探す' }).click()
  await expect(page.locator('.real-map-heading')).toContainText('東京駅周辺（東京都）')
  await back.click()
  await expect(page).toHaveURL(/#\/events\/fuji$/)
  await expect(page.getByText('運転に不安があるときは（任意）', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '運転の不安・知識をチェック' }).click()
  await page.getByRole('button', { name: '知識チェックをせずに整理を見る' }).click()
  await back.click()
  await expect(page).toHaveURL(/#\/events\/fuji$/)
  await expect(page.getByRole('heading', { name: '富士山と、湖畔の小さな旅' })).toBeVisible()
})

test('the car tab reuses an active discovery position once, without persisting or renewing it', async ({
  page,
}) => {
  const initial = createInitialState()
  initial.onboarded = true
  await page.clock.install()
  await page.addInitScript((data) => {
    localStorage.setItem('driveplus.mock.v1', JSON.stringify(data))
    let calls = 0
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition(success: (position: unknown) => void) {
          if (++calls > 1) throw new Error('Unexpected location request')
          success({
            timestamp: Date.now(),
            coords: { latitude: 35.690921, longitude: 139.700258, accuracy: 25 },
          })
        },
      },
    })
  }, initial)
  await page.goto('/#/discover')
  await page.getByRole('button', { name: '出発地を選ぶ・変更する', exact: true }).click()
  await page.getByRole('button', { name: /現在地から出発/ }).click()
  await page.getByRole('button', { name: '現在地を取得して設定', exact: true }).click()
  await expect(page.locator('.drive-origin-card strong')).toHaveText('取得した現在地')
  await page.clock.fastForward(360000)
  await page.getByRole('navigation').getByRole('button', { name: '車を探す', exact: true }).click()
  await expect(page.getByRole('img', { name: '取得した現在地' })).toBeVisible()
  await expect(page.locator('.real-map-heading')).toContainText('現在地から約2km')
  const stored = await page.evaluate(() => JSON.stringify([localStorage, history.state]))
  expect(stored).not.toMatch(/35\.69|139\.7/)
  await page.clock.fastForward(241000)
  await expect(page.getByRole('img', { name: '取得した現在地' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'どこで車を借りますか？' })).toBeVisible()
})

test('a saved web destination keeps its name across rental search, notes and a completed check', async ({
  page,
}) => {
  const initial = createInitialState()
  initial.onboarded = true
  initial.settings.largeText = true
  initial.settings.extraLargeText = true
  await page.setViewportSize({ width: 320, height: 568 })
  initial.profile.stationId = '1130205'
  initial.profile.area = '渋谷駅（東京都）'
  const place = spot(1, '国営昭和記念公園')
  initial.savedWebSpots = [place]
  await page.addInitScript((data) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(data))
  }, initial)
  await page.goto('/#/web-spots/' + place.id)
  const back = page.getByRole('button', { name: '国営昭和記念公園に戻る', exact: true })
  await page.getByRole('button', { name: '渋谷駅周辺で車を探す' }).click()
  await expect(page.locator('.real-map-heading')).toContainText('渋谷駅周辺（東京都）')
  await expect(page.getByRole('button', { name: '車の事業者フィルター' })).toBeInViewport()
  await expect(page.getByRole('button', { name: '一覧で見る', exact: true })).toBeInViewport()
  expect(
    await page.locator('.real-cars-screen').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
  await back.click()
  await page.getByRole('button', { name: 'あとで確認することをメモ' }).click()
  await page.getByLabel('自分用メモ', { exact: true }).fill('公園の駐車場を確認する')
  await back.click()
  expect((await state(page)).placeNotes[place.id].text).toBe('公園の駐車場を確認する')
  expect((await state(page)).memo.questions).toBe('')
  await page.getByRole('button', { name: '運転の不安・知識をチェック' }).click()
  await page.getByRole('button', { name: '知識チェックをはじめる' }).click()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '未回答のまま次へ' }).click()
  await back.click()
  await expect(page).toHaveURL(new RegExp('/web-spots/' + place.id + '$'))
  await expect(page.getByRole('heading', { name: place.name, exact: true })).toBeVisible()
})

test('switching tabs keeps the filters for the same station and an explicit departure opens its map', async ({
  page,
}) => {
  const initial = createInitialState()
  initial.onboarded = true
  initial.profile.stationId = '100201'
  await page.addInitScript(
    (data) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(data)),
    initial,
  )
  await page.goto('/#/discover')
  const tab = (name: string) =>
    page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  await tab('車を探す')
  await expect(page.locator('.real-map-heading')).toContainText('東京駅周辺（東京都）')
  await page.getByRole('button', { name: 'レンタカー', exact: true }).click()
  await page.getByRole('button', { name: '一覧で見る', exact: true }).click()
  await tab('行きたい')
  await tab('車を探す')
  await expect(page.getByRole('button', { name: 'レンタカー', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.locator('.real-list-content')).toBeVisible()
  await tab('行きたい')
  await page
    .getByRole('button', { name: /東京駅周辺で車を探す/ })
    .first()
    .click()
  await expect(page.locator('.real-map-area')).toBeVisible()
  await page.getByRole('button', { name: '行きたいに戻る', exact: true }).click()
  await expect(page).toHaveURL(/#\/saved$/)
})
