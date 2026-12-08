import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'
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
    await other.getByRole('button', { name: '自分の行きたいに追加', exact: true }).click()
    await expect(
      other.getByRole('button', { name: '行きたいに追加済み', exact: true }),
    ).toBeDisabled()
    expect(
      (await other.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))).links,
    ).toHaveLength(1)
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
