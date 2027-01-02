import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { createInitialState } from '../../src/state/model'
import type { WebSpot } from '../../src/domain/webSearch'
import { webDestination } from '../../src/domain/visitedPlaces'
import { position } from '../../tests/helpers/savedMap'

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8086'
const endpoint = `http://${authHost}/identitytoolkit.googleapis.com/v1/`
const password = 'Public-list-test-123!'
const root = '/#/saved/explore'
test.use({ actionTimeout: 15000 })
async function account(request: APIRequestContext) {
  const email = `public-${crypto.randomUUID()}@example.test`
  const made = await request.post(`${endpoint}accounts:signUp?key=demo`, {
    data: { email, password, returnSecureToken: true },
  })
  expect(made.ok()).toBeTruthy()
  const user = await made.json()
  expect(
    (
      await request.post(`${endpoint}accounts:update?key=demo`, {
        headers: { Authorization: 'Bearer owner' },
        data: { localId: user.localId, emailVerified: true },
      })
    ).ok(),
  ).toBeTruthy()
  return email
}
async function credentials(page: Page, email: string) {
  await page.getByLabel('メールアドレス', { exact: true }).fill(email)
  await page.getByLabel('パスワード', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'メールでログイン', exact: true }).click()
}
async function login(page: Page, email: string, target = '/mine') {
  await page.goto(root + target)
  await page.getByRole('button', { name: 'ログイン・新規登録' }).click()
  await credentials(page, email)
}
async function add(page: Page, name: string) {
  await page.getByRole('button', { name: '場所をリストに追加', exact: true }).click()
  await page.getByLabel('場所の名前', { exact: true }).fill(name)
  await page.getByLabel('場所の地域', { exact: true }).fill('神奈川')
  await page
    .getByLabel('公開ページのURL', { exact: true })
    .fill(`https://example.com/places/${encodeURIComponent(name)}`)
  await page.getByRole('button', { name: '追加する内容を確認' }).click()
  await page
    .getByLabel('公開用の紹介文（任意）', { exact: true })
    .fill('散歩に行きたい場所（操作検証用）')
  await page.getByRole('button', { name: 'この場所をリストに追加', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}
async function navigate(page: Page, path: string) {
  await page.evaluate((hash) => {
    location.hash = hash
  }, '#/saved/explore' + path)
}
test.beforeEach(async ({ context }) => {
  await context.route(
    /https:\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com/,
    (route) => route.abort(),
  )
})
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('公開リストの操作後', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
})

test('two accounts and a guest: private -> publish -> search/save/like -> update -> unpublish -> delete', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(180_000)
  const a = await account(request),
    b = await account(request)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await context.route(
    /https:\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com/,
    (route) => route.abort(),
  )
  const other = await context.newPage()
  const title = `夏に行きたいリスト ${crypto.randomUUID().slice(0, 6)}`
  try {
    await login(page, a)
    await page.getByRole('button', { name: '個人リストを作る' }).click()
    await page.getByLabel('リストのタイトル', { exact: true }).fill(title)
    await page.getByLabel('タグ（空白・読点で区切る）', { exact: true }).fill('夏 雨の日 日帰り')
    await page.getByLabel('リストの説明・紹介', { exact: true }).fill('海辺を楽しむ休日')
    await page.getByLabel('公開用の作成者表示名', { exact: true }).fill('あおい')
    await page.getByLabel('地域', { exact: true }).fill('神奈川')
    await page.getByRole('button', { name: '非公開で作成', exact: true }).click()
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.getByText('非公開・自分だけ', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'リストを保存', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'リストにいいね', exact: true })).toHaveCount(0)
    const url = page.url()
    await add(page, '海辺の公園')
    await other.goto(url)
    await expect(other.getByText('現在表示できません。', { exact: true })).toBeVisible()
    await expect(other.getByText('海辺の公園', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'リストを公開', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('ログインしていない人も閲覧できます')
    await page.getByRole('button', { name: '確認して公開する', exact: true }).click()
    await expect(page.getByText('公開リスト', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'リストを保存', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'リストにいいね', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'リストを編集', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '非公開にする', exact: true })).toBeVisible()
    await navigate(page, '?tab=lists&q=' + encodeURIComponent(title))
    const ownCard = page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    await expect(ownCard.getByText('自分のリスト', { exact: true })).toBeVisible()
    await expect(ownCard.getByRole('button', { name: 'リストを保存', exact: true })).toHaveCount(0)
    await ownCard.getByRole('button').click()
    await expect(page.getByRole('button', { name: 'リストを編集', exact: true })).toBeVisible()
    await other.goto(root + '?tab=lists&q=夏')
    const card = other
      .locator('article')
      .filter({ has: other.getByRole('heading', { name: title, exact: true }) })
    await expect(card).toContainText('あおい · 神奈川 · 1スポット')
    await card.getByRole('button', { name: 'リストを保存', exact: true }).click()
    await credentials(other, b)
    await card.getByRole('button', { name: 'リストを保存', exact: true }).click()
    await expect(
      card.getByRole('button', { name: 'リストの保存を解除', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    const local = await other.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))
    expect(local.links).toHaveLength(0)
    expect(local.savedEvents).toHaveLength(0)
    await card
      .getByRole('button')
      .filter({ has: other.getByRole('heading', { name: title, exact: true }) })
      .click()
    await expect(other.getByRole('button', { name: 'リストを編集', exact: true })).toHaveCount(0)
    await expect(
      other.getByRole('button', { name: 'リストにいいね', exact: true }),
    ).toHaveAttribute('aria-pressed', 'false')
    await other.getByRole('button', { name: 'リストにいいね', exact: true }).click()
    await expect(
      other.getByRole('button', { name: 'いいねを取り消す', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      other.getByText('リンクとしてこの端末に保存します。ほかの端末には同期されません。'),
    ).toBeVisible()
    await other.getByRole('button', { name: '自分の行きたいに追加', exact: true }).click()
    await expect(
      other.getByRole('button', { name: '行きたいに追加済み', exact: true }),
    ).toBeDisabled()
    await expect
      .poll(() =>
        other.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!).links),
      )
      .toEqual([expect.objectContaining({ savedFrom: 'みんなのリスト', title: '海辺の公園' })])
    await other.reload()
    // Existing authentication intentionally ends on reload; the references live in Firestore.
    await other.getByRole('button', { name: 'リストを保存', exact: true }).click()
    await credentials(other, b)
    await expect(
      other.getByRole('button', { name: 'リストの保存を解除', exact: true }),
    ).toBeVisible()
    await expect(other.getByRole('button', { name: 'いいねを取り消す', exact: true })).toBeVisible()
    await add(page, '森の美術館')
    await expect(other.getByRole('heading', { name: '森の美術館', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'リストを編集', exact: true }).click()
    await page.getByLabel('リストの説明・紹介', { exact: true }).fill('作成者が更新した紹介')
    await page.getByRole('button', { name: '変更を保存', exact: true }).click()
    await expect(other.getByText('作成者が更新した紹介', { exact: true })).toBeVisible()
    await navigate(other, '/bookmarks')
    await expect(other.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await other
      .getByRole('button')
      .filter({ has: other.getByRole('heading', { name: title, exact: true }) })
      .click()
    await other.getByRole('button', { name: 'いいねを取り消す', exact: true }).click()
    await expect(other.getByRole('button', { name: 'リストにいいね', exact: true })).toBeVisible()
    await expect(
      other.getByRole('button', { name: 'リストの保存を解除', exact: true }),
    ).toBeVisible()
    await page.getByRole('button', { name: '非公開にする', exact: true }).click()
    await page.getByRole('button', { name: '確認して非公開にする', exact: true }).click()
    await expect(other.getByText('現在表示できません。', { exact: true })).toBeVisible()
    await expect(other.getByText('海辺の公園', { exact: true })).toHaveCount(0)
    await navigate(other, '/bookmarks')
    await expect(other.getByText('現在表示できません', { exact: true })).toBeVisible()
    await other.getByRole('button', { name: 'リストの保存を解除', exact: true }).click()
    await expect(other.getByText('保存したリストはまだありません。', { exact: true })).toBeVisible()
    await navigate(other, '?tab=lists&q=' + encodeURIComponent(title))
    await expect(other.getByText('該当するリストはありません。', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '個人リストを削除', exact: true }).click()
    await page.getByRole('button', { name: '確認して削除する', exact: true }).click()
    await expect(page.getByRole('button', { name: '個人リストを作る', exact: true })).toBeEnabled()
    await other.goto(url)
    await expect(other.getByText('現在表示できません。', { exact: true })).toBeVisible()
  } finally {
    await context.close()
  }
})

test('publishing a saved place preserves its local reservation, map and rating and exports only the public snapshot', async ({
  page,
  request,
}) => {
  const spot: WebSpot = {
    id: `web_live_${'a'.repeat(64)}`,
    name: '予約情報の保存テスト施設',
    area: '京都',
    summary: '散歩を楽しむ場所',
    matchReason: '休日の散歩に',
    sourceUrl: 'https://kyoto.travel/example/reservation-integration',
    retrievedAt: '2026-12-07T03:00:00.000Z',
    verification: 'unconfirmed',
    mode: 'live',
    reservation: {
      requirement: 'required',
      evidence: '施設の見学は完全予約制です。',
      sourceUrl: 'https://kyoto.travel/example/reservation-integration',
      checkedAt: '2026-12-07',
    },
  }
  const state = createInitialState()
  state.onboarded = true
  state.savedWebSpots = [spot]
  state.visitedPlaces = [{ ...webDestination(spot), recordedAt: spot.retrievedAt, rating: 5 }]
  state.placeLocations = [{ recordKey: `web_${spot.id}`, location: position(1) }]
  state.savedMap = { ...state.savedMap, filter: 'visited', ratings: [5], zoom: 16 }
  await page.addInitScript((initial) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(initial))
  }, state)
  const routeRequests: string[] = []
  await page.route('**/api/spot-search/routes', (route) => {
    routeRequests.push(route.request().url())
    return route.abort()
  })
  await login(page, await account(request))
  await page.getByRole('button', { name: '個人リストを作る', exact: true }).click()
  await page.getByLabel('リストのタイトル', { exact: true }).fill('予約候補の公開リスト')
  await page.getByLabel('公開用の作成者表示名', { exact: true }).fill('あおい')
  await page.getByLabel('地域', { exact: true }).fill('京都')
  await page.getByRole('button', { name: '非公開で作成', exact: true }).click()
  await page.getByRole('button', { name: '場所をリストに追加', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: spot.name, exact: true }).click()
  await page.getByRole('button', { name: 'この場所をリストに追加', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: spot.name, exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: /自分の行きたいに追加|行きたいに追加済み/ }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'リストを公開', exact: true }).click()
  await page.getByRole('button', { name: '確認して公開する', exact: true }).click()
  await expect(page.getByText('公開リスト', { exact: true })).toBeVisible()
  const listId = page.url().match(/\/list\/([a-f0-9]{32})$/)![1]
  const response = await request.get(
    `http://${firestoreHost}/v1/projects/demo-driveplus/databases/(default)/documents/personalLists/${listId}/places`,
  )
  expect(response.ok()).toBeTruthy()
  const { documents } = await response.json()
  expect(documents).toHaveLength(1)
  expect(Object.keys(documents[0].fields.candidate.mapValue.fields).sort()).toEqual(
    ['kind', 'catalogId', 'title', 'area', 'url', 'status', 'sample', 'capturedAt'].sort(),
  )
  expect(JSON.stringify(documents)).not.toContain(spot.reservation!.evidence)
  await page.evaluate(() => {
    location.hash = '/saved'
  })
  await page.locator('.saved-web-spot').getByRole('button').first().click()
  await page.reload()
  await expect(page.getByRole('region', { name: '予約について' }).getByRole('heading')).toHaveText(
    '予約が必要',
  )
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))
  expect(stored.savedWebSpots[0].reservation).toEqual(spot.reservation)
  expect(stored.visitedPlaces).toEqual(state.visitedPlaces)
  expect(stored.placeLocations).toEqual(state.placeLocations)
  expect(stored.savedMap).toEqual(state.savedMap)
  expect(routeRequests).toEqual([])
})

test('empty results and communication failures are distinct and can be retried', async ({
  page,
  context,
}) => {
  await page.goto(root + '?tab=lists&q=' + crypto.randomUUID())
  await expect(page.getByText('該当するリストはありません。', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'リストを検索', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('通信', { timeout: 20000 })
  await expect(page.getByText('該当するリストはありません。', { exact: true })).toHaveCount(0)
  await context.setOffline(false)
  await page.getByRole('button', { name: 'リストを検索', exact: true }).click()
  await expect(page.getByText('該当するリストはありません。', { exact: true })).toBeVisible()
})

test('failed bookmark/like writes stay unselected; a retry and repeated clicks converge', async ({
  page,
  context,
  request,
}) => {
  const email = await account(request)
  await login(page, email)
  await page.getByRole('button', { name: '個人リストを作る', exact: true }).click()
  await page.getByLabel('リストのタイトル', { exact: true }).fill('通信失敗を確認するリスト')
  await page.getByLabel('公開用の作成者表示名', { exact: true }).fill('検証用')
  await page.getByLabel('地域', { exact: true }).fill('東京')
  await page.getByRole('button', { name: '非公開で作成', exact: true }).click()
  await page.getByRole('button', { name: 'リストを公開', exact: true }).click()
  await page.getByRole('button', { name: '確認して公開する', exact: true }).click()
  await expect(page.getByText('公開リスト', { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Reactions belong to another viewer; the author only manages their own list.
  await page.reload()
  await page.getByRole('button', { name: 'リストを保存', exact: true }).click()
  await credentials(page, await account(request))
  await expect(page.getByRole('button', { name: 'リストを保存', exact: true })).toBeEnabled()
  const commits = /\/documents:commit(?:\?|$)/
  await context.route(commits, (route) =>
    route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 403, status: 'PERMISSION_DENIED', message: 'Test write rejection' },
      }),
    }),
  )
  for (const name of ['リストを保存', 'リストにいいね']) {
    const button = page.getByRole('button', { name, exact: true })
    await button.click()
    await expect(page.getByRole('alert').first()).toContainText('アクセスが許可されていません')
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(button).toBeEnabled()
  }
  await context.unroute(commits)
  await page.getByRole('button', { name: 'リストを保存', exact: true }).evaluate((button) => {
    ;(button as HTMLButtonElement).click()
    ;(button as HTMLButtonElement).click()
  })
  await expect(
    page.getByRole('button', { name: 'リストの保存を解除', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'リストにいいね', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await page.getByRole('button', { name: 'リストにいいね', exact: true }).click()
  await expect(page.getByRole('button', { name: 'いいねを取り消す', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await navigate(page, '/bookmarks')
  await expect(page.locator('.public-list-card')).toHaveCount(1)
})

test('guest registration keeps the mode and email while hidden, and drops the password', async ({
  page,
}) => {
  await page.goto('/#/saved')
  await expect(
    page.getByRole('button', { name: /友だちと計画する.*ログインして共有/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'みんなから保存したリスト', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: '作ったリスト', exact: true }).click()
  await page.getByRole('button', { name: 'ログイン・新規登録' }).click()
  await page.getByRole('button', { name: '新規登録', exact: true }).click()
  const email = page.getByLabel('メールアドレス', { exact: true })
  const secret = page.getByLabel('パスワード', { exact: true })
  await email.fill('draft@example.test')
  await secret.fill('only-a-test')
  const visibility = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  await visibility(true)
  await expect(secret).toHaveValue('')
  await visibility(false)
  await expect(email).toHaveValue('draft@example.test')
  await expect(secret).toHaveAttribute('autocomplete', 'new-password')
  await expect(secret).toHaveValue('')
  await page.reload()
  await expect(email).toHaveValue('')
})

test('place and public list search tabs keep their own unfinished queries', async ({ page }) => {
  await page.goto(root)
  const name = page.getByLabel('場所の名前', { exact: true })
  const title = page.getByLabel('タイトル・タグ', { exact: true })
  const lists = page.getByRole('dialog').getByRole('tab', { name: 'みんなのリスト' })
  await name.fill('高尾山')
  await lists.click()
  await title.fill('日帰り')
  await page.getByRole('tab', { name: '場所', exact: true }).click()
  await expect(name).toHaveValue('高尾山')
  await lists.click()
  await expect(title).toHaveValue('日帰り')
})
