import { test, expect } from '../../../tests/support/mapFixture'
import { data, spot, position, seed, stored, count, stamp } from '../../../tests/helpers/savedMap'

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

test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('操作後の画面', {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    })
})
