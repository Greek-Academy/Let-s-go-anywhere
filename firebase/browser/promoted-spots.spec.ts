import { expect, test } from '@playwright/test'
import type { APIRequestContext, BrowserContext, Page, Route } from '@playwright/test'
import { createInitialState } from '../../src/state/model'
import { railStations } from '../../src/domain/railStations'

const password = 'Example-only-password-123!'
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8086'
if (![authHost, firestoreHost].every((host) => /^127\.0\.0\.1:[0-9]+$/.test(host)))
  throw new Error('Firebase tests require local emulators')
const endpoint = `http://${authHost}/identitytoolkit.googleapis.com/v1/`
const name = '湖畔の新しい施設（確認用）'
async function account(request: APIRequestContext, admin = true) {
  const email = `spots-${crypto.randomUUID()}@example.test`
  const created = await request.post(`${endpoint}accounts:signUp?key=demo`, {
    data: { email, password, returnSecureToken: true },
  })
  expect(created.ok()).toBeTruthy()
  const { localId } = await created.json()
  const updated = await request.post(`${endpoint}accounts:update?key=demo`, {
    headers: { Authorization: 'Bearer owner' },
    data: { localId, emailVerified: true, customAttributes: JSON.stringify({ spotAdmin: admin }) },
  })
  expect(updated.ok()).toBeTruthy()
  return email
}
async function blockExternal(context: BrowserContext) {
  await context.route('**/*', (route) =>
    ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  )
}
async function login(page: Page, email: string) {
  await page.goto('/#/admin/spots')
  await page.getByLabel('メールアドレス', { exact: true }).fill(email)
  await page.getByLabel('パスワード', { exact: true }).fill(password)
  await page.getByRole('button', { name: '管理者としてログイン', exact: true }).click()
}
async function create(page: Page) {
  await page.getByRole('button', { name: 'スポットを追加', exact: true }).click()
  await expect(page.getByLabel('緯度', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('経度', { exact: true })).toHaveValue('')
  await page.getByLabel('スポット名', { exact: true }).fill(name)
  await page.getByLabel('地域（例：京都府 京都市）', { exact: true }).fill('滋賀県 大津市')
  await page.getByLabel('所在地', { exact: true }).fill('滋賀県大津市・動作確認用の所在地')
  await page
    .getByLabel('紹介文', { exact: true })
    .fill('湖の景色を楽しめる新しい施設です。この内容は動作確認用の架空サンプルです。')
  await page.getByLabel('公式URL', { exact: true }).fill('https://example.com/lakeside')
  await page.getByLabel('緯度', { exact: true }).fill('35.5')
  await page.getByLabel('経度', { exact: true }).fill('135.76')
  await page
    .getByLabel('紹介画像（任意・JPEG / PNG / WebP、200KB以内）')
    .setInputFiles('public/images/coast.jpg')
  await expect(page.getByAltText('紹介画像の確認')).toBeVisible()
  await page
    .getByLabel('画像の提供元・利用許諾（画像を使う場合は必須）')
    .fill('同梱の風景イメージ・施設の写真ではありません（docs/ASSETS.md）')
  await page.getByLabel('広告・有料掲載として「PR」を表示する').check()
  await page.getByLabel('公開する', { exact: true }).check()
  await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('表示対象の気分を1つ以上選んでください')
  await page.getByLabel('公開する', { exact: true }).uncheck()
  await page.getByRole('checkbox', { name: 'おいしいものを食べたい', exact: true }).check()
  await page.getByRole('checkbox', { name: 'カフェでゆっくりしたい', exact: true }).check()
  await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
  await expect(page.getByRole('button', { name: `${name}を編集` })).toBeVisible()
}
async function openVisitor(page: Page, stationName = '京都') {
  const state = createInitialState()
  state.onboarded = true
  state.profile.stationId = railStations.find((s) => s.name === stationName)!.id
  await page.addInitScript(
    (state) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(state)),
    state,
  )
  await page.goto('/#/discover')
}
async function searchCafe(page: Page) {
  await page.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
  const cafe = page.getByRole('button', { name: 'カフェでゆっくりしたい', exact: true })
  if ((await cafe.getAttribute('aria-pressed')) !== 'true') await cafe.click()
  await page.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
}
async function expectDiscoveryIntro(page: Page) {
  const intro = page.locator('.drive-results-intro')
  await expect(intro).toHaveCount(1)
  await expect(intro).toBeVisible()
  await expect(intro).toContainText('次のドライブ、ここから。')
  const introBox = (await intro.boundingBox())!
  const tabsBox = (await page.getByRole('tablist', { name: '見つけるの表示' }).boundingBox())!
  expect(introBox.y + introBox.height).toBeLessThanOrEqual(tabsBox.y)
  return intro
}

test.beforeEach(async ({ context, request }) => {
  await blockExternal(context)
  expect(
    (
      await request.delete(
        `http://${firestoreHost}/emulator/v1/projects/demo-driveplus/databases/(default)/documents`,
      )
    ).ok(),
  ).toBeTruthy()
})

test('registration survives reload; independent visitor sees only published in-range panels, edits and stop live', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(100_000)
  const email = await account(request)
  await page.goto('/#/profile')
  await expect(page.getByRole('button', { name: '設定を開く' })).toBeVisible()
  await expect(page.getByText(/スポット管理/)).toHaveCount(0)
  await login(page, email)
  await expect(page.getByRole('button', { name: 'マイページを開く', exact: true })).toBeVisible()
  await expect(
    page
      .getByRole('navigation', { name: 'メインナビゲーション' })
      .getByRole('button', { name: '見つける', exact: true }),
  ).toHaveAttribute('aria-current', 'page')
  await create(page)
  await page.reload()
  await login(page, email)
  const visitorContext = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
  })
  await blockExternal(visitorContext)
  const visitor = await visitorContext.newPage()
  try {
    await openVisitor(visitor)
    await expect(visitor.getByRole('region', { name: '運営からの紹介', exact: true })).toHaveCount(
      0,
    )
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: `${name}を編集` }).click()
    await page.getByLabel('公開する', { exact: true }).check()
    await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
    await expect(page.getByRole('button', { name: `${name}を編集` })).toBeVisible()
    // Result switches appear only for completed searches. Neither of these modes
    // should show a mood-based introduction.
    await visitor
      .getByRole('button', { name: 'この出発地からドライブ先を探す', exact: true })
      .click()
    await expect(visitor.locator('.web-spot-card')).toHaveCount(10)
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await visitor.getByRole('textbox', { name: 'お出かけを検索' }).fill('静かな公園')
    await visitor.getByRole('button', { name: 'この希望で探す', exact: true }).click()
    await expect(visitor.getByRole('button', { name: '自由入力の結果' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Choosing an origin and editing the form must not start placement.
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await visitor.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
    await visitor.getByRole('button', { name: 'カフェでゆっくりしたい', exact: true }).click()
    await expect(visitor.getByRole('button', { name: '条件の結果', exact: true })).toHaveCount(0)
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await visitor.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(visitor.locator('.web-search-results .web-spot-card')).toHaveCount(10)
    await expect(visitor.locator('.web-search-error')).toHaveCount(0)
    await expect(visitor.getByText('動作確認用の架空の候補です。')).toBeVisible()
    const results = visitor.getByRole('region', { name: 'Web検索の結果', exact: true })
    const intro = await expectDiscoveryIntro(visitor)
    await expect(visitor.locator('.drive-query-summary')).toContainText('片道1〜5時間')
    const cards = results.locator('.comparison-results > .event-list > article')
    await expect(cards).toHaveCount(11)
    await expect(cards.first()).toHaveClass(/promoted-spot-card/)
    await expect(cards.nth(1)).toHaveClass(/web-spot-card/)
    expect((await intro.boundingBox())!.y).toBeLessThan((await cards.first().boundingBox())!.y)
    await expect(visitor.getByRole('heading', { name: '運営からの紹介', exact: true })).toHaveCount(
      0,
    )
    // Editing a mood leaves the submitted search intact until the next explicit search.
    await visitor.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
    await visitor.getByRole('button', { name: 'カフェでゆっくりしたい', exact: true }).click()
    await visitor.getByRole('button', { name: '温泉でくつろぎたい', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await visitor.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    // Any configured mood may match; an unrelated second choice must not block it.
    await visitor.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
    await visitor.getByRole('button', { name: 'おいしいものを食べたい', exact: true }).click()
    await visitor.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await visitor.getByRole('button', { name: '趣味のおすすめ', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await visitor.getByRole('button', { name: '自由入力の結果', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await visitor.getByRole('button', { name: '条件の結果', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(
      visitor.locator('.promoted-spot-card').getByText('PR', { exact: true }),
    ).toBeVisible()
    await expect(visitor.locator('.promoted-spot-card')).toContainText('車での所要時間は未確認')
    await expect(visitor.locator('.promoted-spot-image')).toHaveJSProperty('naturalWidth', 1000)
    if (process.env.CAPTURE_PROMOTED_UI && testInfo.project.name === 'mobile')
      await visitor
        .locator('.promoted-spot-card')
        .screenshot({ path: 'docs/reviews/promoted-spots/panels.png' })
    await visitor.getByRole('button', { name: `${name}の紹介詳細を見る` }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    const detailUrl = visitor.url()
    await page.getByRole('button', { name: `${name}を編集` }).click()
    await page
      .getByLabel('紹介文', { exact: true })
      .fill('紹介文を更新しました。動作確認用のサンプルです。')
    if (process.env.CAPTURE_PROMOTED_UI && testInfo.project.name === 'mobile')
      await page.screenshot({ path: 'docs/reviews/promoted-spots/admin.png', fullPage: true })
    await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
    await expect(
      visitor.getByText('紹介文を更新しました。動作確認用のサンプルです。'),
    ).toBeVisible()
    if (process.env.CAPTURE_PROMOTED_UI && testInfo.project.name === 'mobile')
      await visitor.screenshot({ path: 'docs/reviews/promoted-spots/detail.png', fullPage: true })
    await visitor.getByRole('button', { name: '公式サイトを確認' }).click()
    await expect(visitor.getByRole('dialog')).toContainText('example.com')
    await visitor.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).click()
    await visitor.goto('/#/discover')
    await visitor.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
    await visitor.getByRole('button', { name: '1時間以内', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await visitor.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await visitor.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
    await visitor.getByRole('button', { name: '1〜2時間', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await visitor.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await visitor.getByRole('button', { name: '出発地を選ぶ・変更する', exact: true }).click()
    await visitor.getByRole('button', { name: '駅を出発地にする 駅名を入力して選ぶ' }).click()
    await visitor.getByRole('combobox', { name: '出発する駅' }).fill('東京')
    await visitor.getByRole('option').filter({ hasText: '東京駅（東京都）' }).first().click()
    await visitor.getByRole('button', { name: 'この駅を出発地にする', exact: true }).click()
    await visitor.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
    await visitor.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await visitor.goto(detailUrl)
    await page.getByRole('button', { name: `${name}を編集` }).click()
    await page.getByLabel('公開する', { exact: true }).uncheck()
    await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
    await expect(
      visitor.getByRole('heading', { name: 'このスポットは現在掲載されていません' }),
    ).toBeVisible()
    await visitor.reload()
    await expect(
      visitor.getByRole('heading', { name: 'このスポットは現在掲載されていません' }),
    ).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    )
    await testInfo.attach('紹介終了後の画面', {
      body: await visitor.screenshot(),
      contentType: 'image/png',
    })
  } finally {
    await visitorContext.close()
  }
})

test('introductions wait for ordinary results, including retries, without waiting for status refresh', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  await login(page, await account(request))
  await create(page)
  await page.getByRole('button', { name: `${name}を編集` }).click()
  await page.getByLabel('公開する', { exact: true }).check()
  await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
  await expect(page.getByRole('button', { name: `${name}を編集` })).toBeVisible()
  const context = await browser.newContext({ baseURL })
  await blockExternal(context)
  const visitor = await context.newPage()
  const pending: Route[] = []
  await visitor.route('**/api/spot-search/compare', (route) => {
    pending.push(route)
  })
  let holdStatus = false
  const pendingStatus: Route[] = []
  await visitor.route('**/api/spot-search/comparison-status', (route) => {
    if (holdStatus) pendingStatus.push(route)
    else return route.continue()
  })
  const results = visitor.locator('.web-search-results')
  const cards = results.locator(':scope > .comparison-results > .event-list > article')
  const expectWaiting = async (previous = false) => {
    await expect.poll(() => pending.length).toBe(1)
    await expect(results).toHaveAttribute('aria-busy', 'true')
    await expect(
      visitor.getByRole('status').filter({ hasText: '候補を探しています。' }),
    ).toBeVisible()
    await expect(results.locator('.promoted-spot-card')).toHaveCount(previous ? 1 : 0)
    await expect(results.locator('.web-spot-card')).toHaveCount(previous ? 10 : 0)
    if (previous) await expect(visitor.locator('.drive-previous')).toContainText('前の検索結果')
    await expectDiscoveryIntro(visitor)
  }
  const deliverSample = async () => {
    const route = pending.shift()!
    const response = await route.fetch()
    expect(response.ok()).toBeTruthy()
    expect((await response.json()).mode).toBe('sample')
    await route.fulfill({ response })
  }
  try {
    await openVisitor(visitor)
    await searchCafe(visitor)
    await expectWaiting()
    await deliverSample()
    await expect(cards).toHaveCount(11)
    await expect(cards.first()).toHaveClass(/promoted-spot-card/)
    await expect(cards.nth(1)).toHaveClass(/web-spot-card/)
    await expect(results).toHaveAttribute('aria-busy', 'false')
    // Keep the whole previous list labeled during a retry and after a failure.
    await searchCafe(visitor)
    await expectWaiting(true)
    await pending.shift()!.fulfill({
      status: 503,
      json: { error: '検索結果を受け取れませんでした。' },
    })
    await expect(results).toHaveAttribute('aria-busy', 'false')
    await expect(visitor.locator('.web-search-error')).toContainText(
      '検索結果を受け取れませんでした',
    )
    await expect(visitor.locator('.drive-previous')).toContainText('前の検索結果')
    await expect(results.locator('.promoted-spot-card')).toHaveCount(1)
    await expect(results.locator('.web-spot-card')).toHaveCount(10)
    await expectDiscoveryIntro(visitor)

    // Results appear together even while background status work keeps `loading` true.
    await visitor.getByRole('button', { name: '同じ条件でもう一度探す', exact: true }).click()
    await expectWaiting(true)
    holdStatus = true
    await deliverSample()
    await expect.poll(() => pendingStatus.length).toBe(1)
    await expect(results).toHaveAttribute('aria-busy', 'true')
    await expect(cards).toHaveCount(11)
    await expect(cards.first()).toHaveClass(/promoted-spot-card/)
    await expect(cards.nth(1)).toHaveClass(/web-spot-card/)
    await expectDiscoveryIntro(visitor)
    holdStatus = false
    await pendingStatus.shift()!.continue()
    await expect(results).toHaveAttribute('aria-busy', 'false')
    await expect(cards).toHaveCount(11)
    // Hiding every ordinary candidate must leave the matching registered card visible.
    for (let remaining = 10; remaining > 0; remaining--) {
      await results.locator('.web-spot-card .hide-spot-button').first().click()
      await expect(results.locator('.web-spot-card')).toHaveCount(remaining - 1)
    }
    await expect(cards).toHaveCount(1)
    await expect(results.locator('.promoted-spot-card')).toBeVisible()
    await expect(results.getByText('この検索結果の候補はすべて非表示になっています')).toHaveCount(0)
    await results.getByRole('button', { name: `${name}を今後表示しない` }).click()
    await expect(results.getByText('この検索結果の候補はすべて非表示になっています')).toBeVisible()
    await visitor.getByRole('button', { name: '元に戻す', exact: true }).click()
    await expect(results.locator('.promoted-spot-card')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('nearby introductions remain visible when ordinary search has no results', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  const email = await account(request)
  await login(page, email)
  await create(page)
  await page.getByRole('button', { name: `${name}を編集` }).click()
  await page.getByLabel('緯度', { exact: true }).fill('35.1488952')
  await page.getByLabel('経度', { exact: true }).fill('136.0913848')
  await page.getByLabel('公開する', { exact: true }).check()
  await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
  await expect(page.getByRole('button', { name: `${name}を編集` })).toBeVisible()
  const context = await browser.newContext({ baseURL })
  await blockExternal(context)
  const visitor = await context.newPage()
  // Keep the real local sample response envelope, simulating all ordinary candidates omitted.
  await visitor.route('**/api/spot-search/compare', async (route) => {
    const response = await route.fetch()
    const result = await response.json()
    await route.fulfill({ response, json: { ...result, spots: [], omitted: 10 } })
  })
  try {
    await openVisitor(visitor, '近江八幡')
    await expect(visitor.locator('.promoted-spot-card')).toHaveCount(0)
    await searchCafe(visitor)
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(visitor.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
    const intro = await expectDiscoveryIntro(visitor)
    await expect(visitor.locator('.comparison-results > .event-list > article')).toHaveCount(1)
    expect((await intro.boundingBox())!.y).toBeLessThan(
      (await visitor.locator('.promoted-spot-card').boundingBox())!.y,
    )
    await expect(
      visitor.getByRole('heading', { name: 'ほかの候補は見つかりませんでした' }),
    ).toHaveCount(0)
    await expect(visitor.getByRole('heading', { name: 'この条件の候補はありません' })).toHaveCount(
      0,
    )
    await visitor.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
    await visitor.getByRole('button', { name: '1〜2時間', exact: true }).click()
    await visitor.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
    await expect(visitor.locator('.promoted-spot-card')).toHaveCount(0)
    await expect(visitor.getByRole('heading', { name: 'この条件の候補はありません' })).toBeVisible()
    await visitor.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
    await visitor.getByRole('button', { name: '1〜5時間', exact: true }).click()
    await visitor.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await visitor.getByRole('button', { name: `${name}を今後表示しない`, exact: true }).click()
    await expect(visitor.locator('.promoted-spot-card')).toHaveCount(0)
    await expect(
      visitor.getByRole('heading', { name: 'この検索結果の候補はすべて非表示になっています' }),
    ).toBeVisible()
    await visitor.getByRole('button', { name: '非表示にしたスポットを見る', exact: true }).click()
    await visitor.getByRole('button', { name: `${name}を再び候補に表示する`, exact: true }).click()
    await visitor.goto('/#/discover')
    await expect(visitor.locator('.promoted-spot-card')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('emulator search starts its own free sample backend and preserves the origin boundary', async ({
  request,
}) => {
  const status = await request.get('/api/spot-search/comparison-status')
  expect(status.ok()).toBeTruthy()
  expect(status.headers()['content-type']).toContain('application/json')
  const config = await status.json()
  expect(config).toMatchObject({ demo: true, configured: true, attempts: [] })
  expect(
    (
      await request.post('/api/spot-search/compare', {
        headers: { 'X-Pilot-Token': config.token },
        data: {},
      })
    ).status(),
  ).toBe(403)
  expect(
    (
      await request.post('/api/spot-search/compare', {
        headers: { Origin: 'http://unrelated.example', 'X-Pilot-Token': config.token },
        data: {},
      })
    ).status(),
  ).toBe(403)
  expect((await request.get('/api/spot-search/compare')).status()).toBe(405)
  expect((await request.get('/api/spot-search/unknown')).status()).toBe(404)
})

test('ordinary account cannot open editor; hidden listings persist and stale edits keep typed input', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(100_000)
  await login(page, await account(request, false))
  await expect(page.getByText('このアカウントにはスポット管理者の権限がありません。')).toBeVisible()
  await expect(page.getByRole('button', { name: 'スポットを追加' })).toHaveCount(0)
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
  const email = await account(request)
  await login(page, email)
  await create(page)
  const otherContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  await blockExternal(otherContext)
  const other = await otherContext.newPage()
  try {
    await login(other, email)
    await other.getByRole('button', { name: `${name}を編集` }).click()
    await other.getByLabel('紹介文', { exact: true }).fill('まだ保存していない別画面の変更')
    await page.getByRole('button', { name: `${name}を編集` }).click()
    await page.getByLabel('公開する', { exact: true }).check()
    await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
    await expect(page.getByRole('button', { name: `${name}を編集` })).toBeVisible()
    await other.getByRole('button', { name: 'スポットを保存', exact: true }).click()
    await expect(other.getByRole('alert')).toContainText('ほかの画面で更新されました')
    await expect(other.getByLabel('紹介文', { exact: true })).toHaveValue(
      'まだ保存していない別画面の変更',
    )
    await other.goto('/#/welcome')
    const state = createInitialState()
    state.onboarded = true
    state.profile.stationId = railStations.find((s) => s.name === '京都')!.id
    await other.evaluate(
      (value) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(value)),
      state,
    )
    await other.reload()
    await other.goto('/#/discover')
    await searchCafe(other)
    await other.getByRole('button', { name: `${name}を今後表示しない` }).click()
    await expect(other.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await other.reload()
    await searchCafe(other)
    await expect(other.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await other.goto('/#/profile/hidden-spots')
    await other.getByRole('button', { name: `${name}を再び候補に表示する`, exact: true }).click()
    await other.goto('/#/discover')
    await expect(other.getByRole('heading', { name, exact: true })).toBeVisible()
    await otherContext.setOffline(true)
    await expect(other.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await expect(other.locator('.promoted-search-status').getByRole('alert')).toContainText(
      '運営からの紹介を取得できませんでした',
    )
    await otherContext.setOffline(false)
    await expect(other.getByRole('heading', { name, exact: true })).toBeVisible()
  } finally {
    await otherContext.close()
  }
})

test('legacy listings stay editable and hidden until targeted; target edits update active results', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(100_000)
  const email = await account(request)
  await login(page, email)
  await create(page)
  const collection = `http://${firestoreHost}/v1/projects/demo-driveplus/databases/(default)/documents/promotedSpots`
  const listing = await request.get(collection, { headers: { Authorization: 'Bearer owner' } })
  const [document] = (await listing.json()).documents
  const { targetActivities: _targets, ...fields } = document.fields
  fields.published = { booleanValue: true }
  expect(
    (
      await request.patch(`http://${firestoreHost}/v1/${document.name}`, {
        headers: { Authorization: 'Bearer owner' },
        data: { fields },
      })
    ).ok(),
  ).toBeTruthy()
  await page.reload()
  await login(page, email)
  await expect(
    page.getByText('表示対象の気分が未設定です。編集して設定すると検索結果に表示されます。'),
  ).toBeVisible()
  const visitorContext = await browser.newContext({ baseURL })
  await blockExternal(visitorContext)
  const visitor = await visitorContext.newPage()
  try {
    await openVisitor(visitor)
    await searchCafe(visitor)
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: `${name}を編集` }).click()
    await expect(page.getByLabel('紹介文', { exact: true })).toHaveValue(
      '湖の景色を楽しめる新しい施設です。この内容は動作確認用の架空サンプルです。',
    )
    await expect(page.getByLabel('所在地', { exact: true })).toHaveValue(
      '滋賀県大津市・動作確認用の所在地',
    )
    await page.getByRole('checkbox', { name: 'カフェでゆっくりしたい', exact: true }).check()
    await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible()
    await page.getByRole('button', { name: `${name}を編集` }).click()
    await page.getByRole('checkbox', { name: 'カフェでゆっくりしたい', exact: true }).uncheck()
    await page.getByRole('checkbox', { name: '温泉でくつろぎたい', exact: true }).check()
    await page.getByRole('button', { name: 'スポットを保存', exact: true }).click()
    await expect(visitor.getByRole('heading', { name, exact: true })).toHaveCount(0)
  } finally {
    await visitorContext.close()
  }
})
