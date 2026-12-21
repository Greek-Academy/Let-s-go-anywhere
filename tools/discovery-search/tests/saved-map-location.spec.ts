import { test, expect } from '../../../tests/support/mapFixture'
import {
  data,
  spot,
  position,
  seed,
  stored,
  count,
  stamp,
  target,
  selectFromList,
} from '../../../tests/helpers/savedMap'
import { webDestination } from '../../../src/domain/visitedPlaces'

// Location lookup is a server feature. Test its mock transport in the development
// search configuration; the static preview intentionally disallows same-origin API calls.
test('unknown, loading, failure and zero results stay distinct; explicit confirmation persists position without repeated searches', async ({
  page,
}) => {
  const state = data()
  state.savedWebSpots = [spot(1)]
  state.visitedPlaces = []
  state.placeLocations = []
  state.links = [
    {
      id: 'sns-1',
      title: '気になる投稿',
      url: 'https://www.instagram.com/p/example/',
      source: 'Instagram',
      addedAt: stamp,
    },
  ]
  let mode: 'error' | 'zero' | 'found' = 'error'
  let requests = 0
  let release: (() => void) | undefined
  await page.route('**/api/spot-search/comparison-status', (r) =>
    r.fulfill({ json: { token: 'a'.repeat(64) } }),
  )
  await page.route('**/api/spot-search/saved-location', async (r) => {
    requests++
    if (requests === 1)
      await new Promise<void>((resolve) => {
        release = resolve
      })
    await r.fulfill(
      mode === 'error'
        ? { status: 502, json: { error: '検証用の通信失敗' } }
        : { json: { candidates: mode === 'zero' ? [] : [position(1)] } },
    )
  })
  await seed(page, state)
  await page.getByRole('button', { name: '位置未確認 2件', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('気になる投稿')
  await page
    .getByRole('dialog')
    .locator('article')
    .first()
    .getByRole('button', { name: '位置を確認する' })
    .click()
  await page.getByRole('button', { name: '位置候補を検索', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '位置候補を取得中です。' })).toBeVisible()
  await expect.poll(() => Boolean(release)).toBe(true)
  release!()
  await expect(page.getByRole('alert')).toContainText('取得失敗')
  mode = 'zero'
  await page.getByRole('button', { name: '再検索', exact: true }).click()
  await expect(page.getByText(/該当する施設は0件です/)).toBeVisible()
  mode = 'found'
  await page.getByRole('button', { name: '再検索', exact: true }).click()
  await page.getByRole('button', { name: /検証施設1 日本 東京都/ }).click()
  const save = page.getByRole('button', { name: 'この場所の位置を登録', exact: true })
  await expect(save).toBeDisabled()
  await page.getByRole('checkbox').check()
  await save.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await count(page, 1)
  await expect(page.getByRole('button', { name: '位置未確認 1件' })).toBeVisible()
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click()
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await page.reload()
  await count(page, 1)
  expect(requests).toBe(3)
  const after = await stored(page)
  expect(after.savedWebSpots).toEqual(state.savedWebSpots)
  expect(after.links).toEqual(state.links)
  expect(after.placeLocations).toHaveLength(1)
})

test('map locations and ratings coexist with reservation evidence and on-demand routes after detail navigation and reload', async ({
  page,
}) => {
  const state = data()
  const place = spot(1)
  place.reservation = {
    requirement: 'conditional',
    evidence: '検証施設1の土曜日の制作体験は要予約です。展示のみの見学は予約不要です。',
    sourceUrl: place.sourceUrl,
    checkedAt: '2026-12-08',
  }
  state.profile.stationId = '100216'
  state.savedWebSpots = [place]
  state.visitedPlaces = [{ ...webDestination(place), recordedAt: stamp, rating: 5 }]
  state.placeLocations = []
  let lookups = 0
  const routeRequests: unknown[] = []
  let searches = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/api/spot-search/routes'))
      routeRequests.push(request.postDataJSON())
    if (request.url().endsWith('/api/spot-search/compare')) searches++
  })
  await page.route('**/api/spot-search/saved-location', (route) => {
    lookups++
    return route.fulfill({ json: { candidates: [position(1)] } })
  })
  await seed(page, state)
  // APIRequestContext bypasses page routing: exercise the merged bridge and local
  // server as well. Demo lookup returns no candidates and never contacts a provider.
  const status = await (await page.request.get('/api/spot-search/comparison-status')).json()
  const lookup = await page.request.post('/api/spot-search/saved-location', {
    headers: { Origin: new URL(page.url()).origin, 'X-Pilot-Token': status.token },
    data: { name: place.name, area: place.area },
  })
  expect(lookup.status()).toBe(200)
  expect(await lookup.json()).toEqual({ candidates: [] })
  await page.getByRole('button', { name: '位置未確認 1件', exact: true }).click()
  await page.getByRole('button', { name: '位置を確認する', exact: true }).click()
  await page.getByRole('button', { name: '位置候補を検索', exact: true }).click()
  await page.getByRole('button', { name: /検証施設1 日本 東京都/ }).click()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'この場所の位置を登録', exact: true }).click()
  await target(page, '行ったところ').click()
  await page.locator('.saved-map-ratings').getByRole('button', { name: '★5', exact: true }).click()
  await count(page, 1)
  await selectFromList(page, place.name)
  const view = (await stored(page)).savedMap
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click()
  const reservation = page.getByRole('region', { name: '予約について' })
  await expect(reservation.getByRole('heading')).toHaveText('予約が必要（条件あり）')
  await expect(reservation).toContainText(place.reservation.evidence)
  await expect(reservation.getByRole('link')).toHaveAttribute('href', place.sourceUrl)
  const routes = page.getByRole('region', { name: '車のルート比較' })
  await expect(routes.getByRole('button', { name: 'ルートと交通情報を取得' })).toBeEnabled()
  expect(routeRequests).toHaveLength(0)
  await routes.getByRole('button', { name: 'ルートと交通情報を取得' }).click()
  await expect(routes.getByRole('listitem')).toHaveCount(3)
  expect(routeRequests).toEqual([
    {
      origin: { stationId: '100216' },
      destination: { name: place.name, area: place.area },
      avoidHighways: false,
      mode: 'live',
    },
  ])
  await page.getByRole('button', { name: '4つ星', exact: true }).click()
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await count(page, 0)
  const returned = (await stored(page)).savedMap
  expect(returned.filter).toBe('visited')
  expect(returned.ratings).toEqual([5])
  expect(returned.zoom).toBe(view.zoom)
  // Leaflet rounds restored centers to screen pixels; retain a one-pixel bound
  // at the actual zoom rather than imposing a fixed geographic precision.
  const pixelsPerDegree = (256 * 2 ** view.zoom) / 360
  expect(Math.abs(returned.center.lng - view.center.lng) * pixelsPerDegree).toBeLessThanOrEqual(1)
  expect(
    (Math.abs(returned.center.lat - view.center.lat) * pixelsPerDegree) /
      Math.cos((view.center.lat * Math.PI) / 180),
  ).toBeLessThanOrEqual(1)
  await page.locator('.saved-map-ratings').getByRole('button', { name: '★4', exact: true }).click()
  await count(page, 1)
  await page.reload()
  await count(page, 1)
  await selectFromList(page, place.name)
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click()
  await expect(reservation).toContainText(place.reservation.evidence)
  await expect(routes.getByRole('listitem')).toHaveCount(0)
  const after = await stored(page)
  expect(after.savedWebSpots[0].reservation).toEqual(place.reservation)
  expect(after.visitedPlaces[0].rating).toBe(4)
  expect(after.placeLocations).toHaveLength(1)
  expect(JSON.stringify(after)).not.toMatch(/currentSeconds|usualSeconds|サンプル高速道路/)
  expect(lookups).toBe(1)
  expect(routeRequests).toHaveLength(1)
  expect(searches).toBe(0)
})

test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('操作後の画面', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
})
