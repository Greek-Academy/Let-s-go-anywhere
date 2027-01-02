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

test('editing either location field invalidates the selected branch and its confirmation', async ({
  page,
}) => {
  const state = data()
  state.savedWebSpots = []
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
  const branches = [
    position(1, { name: '検証喫茶 新宿店', address: '東京都新宿区' }),
    position(2, { name: '検証喫茶 池袋店', address: '東京都豊島区' }),
  ]
  await page.route('**/api/spot-search/comparison-status', (r) =>
    r.fulfill({ json: { token: 'a'.repeat(64) } }),
  )
  await page.route('**/api/spot-search/saved-location', (r) =>
    r.fulfill({
      json: { candidates: branches.filter((b) => b.name === r.request().postDataJSON().name) },
    }),
  )
  await seed(page, state)
  await page.getByRole('button', { name: '最初の1件を確認する' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '位置を確認する' }).click()
  const name = page.getByLabel('施設名', { exact: true })
  const area = page.getByLabel('所在地・市区町村')
  const submit = page.getByRole('button', { name: 'この場所の位置を登録', exact: true })
  const search = async (branch: string) => {
    await page.getByRole('button', { name: '位置候補を検索', exact: true }).click()
    await page.locator('.location-candidate').filter({ hasText: branch }).click()
    await expect(submit).toBeDisabled()
    await page.getByRole('checkbox').check()
    await expect(submit).toBeEnabled()
  }
  await name.fill(branches[0].name)
  await area.fill(branches[0].address)
  await search('新宿店')
  await name.fill(branches[1].name)
  await expect(submit).toHaveCount(0)
  await expect(page.locator('.location-candidate')).toHaveCount(0)
  await expect(page.getByText(/もう一度検索してください/)).toBeVisible()
  await search('池袋店')
  await area.fill(branches[1].address)
  await expect(submit).toHaveCount(0)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  expect((await stored(page)).placeLocations).toEqual([])
  await search('池袋店')
  await submit.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await stored(page)).placeLocations).toEqual([
    {
      recordKey: 'link_sns-1',
      location: expect.objectContaining({ sourceId: 'node/2', name: branches[1].name }),
    },
  ])
})

test('opening the map automatically places unambiguous saved spots, omitting SNS links, street addresses and personal data', async ({
  page,
}) => {
  const state = data()
  state.savedWebSpots = [{ ...spot(1, 'みたらい渓谷'), area: '奈良県吉野郡天川村北角' }]
  state.links = [
    {
      id: 'post',
      title: '名前を送らない投稿',
      url: 'https://example.com/sns',
      source: 'web',
      addedAt: stamp,
    },
  ]
  state.visitedPlaces = []
  state.placeLocations = []
  const requests: unknown[] = []
  await page.route('**/api/spot-search/comparison-status', (route) =>
    route.fulfill({ json: { token: 'a'.repeat(64), demo: false } }),
  )
  await page.route('**/api/spot-search/saved-location', (route) => {
    requests.push(route.request().postDataJSON())
    return route.fulfill({
      json: {
        candidates: [
          position(1, {
            name: 'みたらい渓谷',
            address: 'みたらい渓谷, 天川村, 吉野郡, 奈良県, 日本',
            confirmedAt: undefined,
          }),
        ],
      },
    })
  })
  await seed(page, state)
  await count(page, 1)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '位置未確認 1件' })).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: '行きたい' }).click()
  await page.getByRole('button', { name: '行ったところへ移動' }).click()
  await page.getByRole('navigation').getByRole('button', { name: '地図で見る' }).click()
  await page.reload()
  await count(page, 1)
  await expect(page.locator('.saved-map-pin.visited')).toHaveCount(1)
  expect(requests).toEqual([{ name: 'みたらい渓谷', area: '天川村, 奈良県' }])
})

test('a delayed automatic lookup cannot resurrect a place removed while the request was running', async ({
  page,
}) => {
  const state = data()
  state.savedWebSpots = [{ ...spot(1), area: '東京都新宿区' }]
  state.visitedPlaces = []
  state.placeLocations = []
  let release: (() => void) | undefined
  await page.route('**/api/spot-search/comparison-status', (route) =>
    route.fulfill({ json: { token: 'a'.repeat(64), demo: false } }),
  )
  await page.route('**/api/spot-search/saved-location', async (route) => {
    await new Promise<void>((resolve) => {
      release = resolve
    })
    await route.fulfill({ json: { candidates: [position(1, { address: '東京都新宿区' })] } })
  })
  await seed(page, state)
  await expect.poll(() => !!release).toBe(true)
  await page.getByRole('navigation').getByRole('button', { name: '行きたい' }).click()
  await page.getByRole('button', { name: '検証施設1を保存解除' }).click()
  await expect.poll(async () => (await stored(page)).savedWebSpots.length).toBe(0)
  const response = page.waitForResponse('**/api/spot-search/saved-location')
  release!()
  await response
  await page.getByRole('navigation').getByRole('button', { name: '地図で見る' }).click()
  await expect(page.locator('.saved-map-pin')).toHaveCount(0)
  expect((await stored(page)).placeLocations).toEqual([])
})

test('automatic lookups follow the map filter, and a fresh save can reacquire its removed pin', async ({
  page,
}) => {
  const state = data()
  const place = { ...spot(1), area: '東京都新宿区' }
  state.savedWebSpots = [place]
  state.visitedPlaces = [
    { ...webDestination({ ...spot(2), area: '東京都渋谷区' }), recordedAt: stamp },
  ]
  state.placeLocations = []
  state.savedMap.filter = 'visited'
  const names: string[] = []
  await page.route('**/api/spot-search/detail-photos', (route) =>
    route.fulfill({ json: { photos: [] } }),
  )
  await page.route('**/api/spot-search/comparison-status', (route) =>
    route.fulfill({ json: { demo: false, token: 'a'.repeat(64) } }),
  )
  await page.route('**/api/spot-search/saved-location', (route) => {
    const { name, area } = route.request().postDataJSON()
    names.push(name)
    return route.fulfill({
      json: { candidates: [position(name === place.name ? 1 : 2, { address: area })] },
    })
  })
  await seed(page, state)
  await count(page, 1)
  expect(names).toEqual(['検証施設2'])
  await target(page, '行きたい').click()
  await expect.poll(() => names.length).toBe(2)
  await count(page, 1)
  await selectFromList(page, place.name)
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click()
  await page.getByRole('button', { name: '行きたいから外す', exact: true }).click()
  await expect.poll(async () => (await stored(page)).placeLocations.length).toBe(1)
  await page
    .locator('.detail-body')
    .getByRole('button', { name: '行きたいに保存', exact: true })
    .click()
  await expect.poll(async () => (await stored(page)).placeLocations.length).toBe(2)
  expect(names).toEqual(['検証施設2', '検証施設1', '検証施設1'])
})
