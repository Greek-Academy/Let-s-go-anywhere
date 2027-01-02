import { openHomeForTest } from '../../../tests/helpers/onboarding'
import { test, expect } from '@playwright/test'
import type { Page, APIRequestContext, BrowserContext } from '@playwright/test'
import type { WebSearchResult } from '../../../src/domain/webSearch'
// Same provider envelopes as the offline comparison tests. No paid services.
// @ts-expect-error Existing JavaScript comparison fixtures are not a public TypeScript API.
import { runComparison } from '../../spot-comparison/providers.mjs'

const code = 'T'.repeat(43)
const password = 'Example-only-password-123!'
const authPort = Number(process.env.DRIVEPLUS_EMULATOR_AUTH_PORT ?? 9099)
const authEndpoint = `http://127.0.0.1:${authPort}/identitytoolkit.googleapis.com/v1/`
const normalCards = '.web-search-results > .comparison-results .web-spot-card'
const personalCards = '.personal-recommendations .web-spot-card'
async function account(request: APIRequestContext) {
  const email = `dogfood-${crypto.randomUUID()}@example.test`
  const created = await (
    await request.post(`${authEndpoint}accounts:signUp?key=demo`, {
      data: { email, password, returnSecureToken: true },
    })
  ).json()
  expect(
    (
      await request.post(`${authEndpoint}accounts:update?key=demo`, {
        headers: { Authorization: 'Bearer owner' },
        data: { localId: created.localId, emailVerified: true },
      })
    ).ok(),
  ).toBeTruthy()
  return email
}
async function login(page: Page, email: string) {
  await page.getByLabel('メールアドレス', { exact: true }).fill(email)
  await page.getByLabel('パスワード', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'メールでログイン', exact: true }).click()
  await expect(page.getByLabel('参加コード', { exact: true })).toBeVisible()
}
async function participate(page: Page) {
  await page.getByLabel('参加コード', { exact: true }).fill(code)
  await page.getByLabel('検索条件の送信・保存と、検索費用を確認しました').check()
  await page.getByRole('button', { name: '参加して見つけるへ' }).click()
  await expect(page).toHaveURL(/#\/discover$/)
}

test.beforeEach(async ({ context }) => {
  await context.route(
    /https:\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com/,
    (route) => route.abort(),
  )
  await context.route(/https:\/\/api\.(openai|anthropic)\.com/, (route) => route.abort())
})
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('確認画面', { body: await page.screenshot(), contentType: 'image/png' })
})

async function mockPublicSearch(context: BrowserContext, isBusy = () => false) {
  const results = new Map<string, unknown>()
  const calls: string[] = []
  const queries: WebSearchResult['query'][] = []
  await context.route('http://127.0.0.1:8787/api/spot-search/**', async (route) => {
    const headers = route.request().headers()
    const token = headers.authorization?.slice(7)
    expect(token).toBeTruthy()
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
    expect(claims.aud).toBe('demo-driveplus')
    const uid = claims.sub as string
    if (headers['x-test-code'] !== code)
      return route.fulfill({ status: 403, json: { error: '参加コードを確認してください。' } })
    const path = new URL(route.request().url()).pathname.split('/').at(-1)
    if (path === 'comparison-status')
      return route.fulfill({
        json: {
          kind: 'comparison',
          demo: false,
          configured: true,
          enabled: true,
          busy: isBusy(),
          maxAttempts: null,
          attemptCount: calls.filter((x) => x === uid).length,
          attempts: results.has(uid) ? [{ state: 'completed' }] : [],
          globalRemaining: null,
        },
      })
    if (path === 'comparison-result')
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(results.get(uid) ?? null),
      })
    if (path === 'compare') {
      calls.push(uid)
      queries.push(route.request().postDataJSON())
      const result = await runComparison({ demo: true, query: route.request().postDataJSON() })
      result.mode = 'live'
      result.spots = result.spots.map((s: { travel?: unknown }) => ({
        ...s,
        travel: { status: 'unconfirmed' },
      }))
      if (!['preferences', 'place-lookup'].includes(result.query.purpose)) results.set(uid, result)
      return route.fulfill({ json: result })
    }
    throw new Error('Unexpected API path')
  })
  return { calls, queries }
}

async function start(page: Page, request: APIRequestContext, email?: string) {
  await page.goto('/#/welcome')
  await openHomeForTest(page)
  await page.getByRole('button', { name: 'AI検索の参加・ログイン', exact: true }).click()
  await login(page, email ?? (await account(request)))
  await participate(page)
  await page.getByRole('button', { name: '出発地を選ぶ・変更する', exact: true }).click()
  await page.getByRole('button', { name: /^駅を出発地にする/ }).click()
  await page.getByRole('combobox', { name: '出発する駅' }).fill('しんじゅく')
  await page.getByRole('option').filter({ hasText: '新宿駅（東京都）' }).first().click()
  await page.getByRole('button', { name: 'この駅を出発地にする', exact: true }).click()
  await page.getByRole('textbox', { name: 'お出かけを検索' }).fill('自然とカフェ')
}
test('invited tester searches and saves; logout/reload isolate private results and participation grant', async ({
  page,
  context,
  request,
}) => {
  const { calls, queries } = await mockPublicSearch(context)
  const email = await account(request)
  await start(page, request, email)
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  await page.getByRole('button', { name: 'サンプル01・小さな喫茶店を保存', exact: true }).click()
  await expect(page.getByRole('button', { name: '好みに寄せたおすすめ', exact: true })).toHaveCount(
    0,
  )
  await page.getByRole('button', { name: 'AI検索の参加・ログイン', exact: true }).click()
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
  await login(page, await account(request))
  await participate(page)
  await expect(page.locator('.web-spot-card')).toHaveCount(0)
  await page.getByRole('button', { name: '前回の候補を見る', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('開ける結果がありません')
  await expect(page.locator('.web-spot-card')).toHaveCount(0)
  expect(calls).toHaveLength(1)
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('メール確認と参加コードの入力')
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await expect(page).toHaveURL(/#\/search\/access$/)
  expect(calls).toHaveLength(1)
  await login(page, email)
  await page.getByLabel('参加コード', { exact: true }).fill('W'.repeat(43))
  await page.getByLabel('検索条件の送信・保存と、検索費用を確認しました').check()
  await page.getByRole('button', { name: '参加して見つけるへ' }).click()
  await expect(page.getByRole('alert')).toContainText('参加コードを確認')
  await participate(page)
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator(normalCards)).toHaveCount(10)
  await expect(page.locator(personalCards)).toHaveCount(10)
  await expect(
    page.getByRole('button', { name: 'サンプル01・小さな喫茶店を保存解除', exact: true }),
  ).toBeVisible()
  expect(calls).toHaveLength(3)
  expect(queries.filter((query) => query.purpose === 'preferences')).toHaveLength(1)
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))
  expect(storage).not.toContain(code)
  expect(storage).not.toContain('Bearer')
})
test('free text and structured drive choices reach the public search independently', async ({
  page,
  context,
  request,
}) => {
  const { queries } = await mockPublicSearch(context)
  await start(page, request)
  const input = page.getByRole('textbox', { name: 'お出かけを検索' })
  const submit = page.getByRole('button', { name: 'この希望で探す', exact: true })
  await input.fill('')
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('1〜80文字')
  expect(queries).toHaveLength(0)
  await input.fill('静かな公園')
  await submit.click()
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  expect(queries[0]).toMatchObject({ theme: '静かな公園', drive: { mode: 'free', activities: [] } })
  await page.getByRole('button', { name: '気分から選ぶ', exact: true }).click()
  await page.getByRole('button', { name: '海を見たい', exact: true }).click()
  await page.getByRole('button', { name: '高速道路を走りたい', exact: true }).click()
  expect(queries).toHaveLength(1)
  await page.getByRole('button', { name: '選んだ条件で探す', exact: true }).click()
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  await expect(page.getByRole('button', { name: '条件の結果', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(queries[1]).toMatchObject({
    theme: '気分や走り方に合うドライブの行き先',
    drive: { mode: 'conditions', activities: ['海を見たい'], road: '高速道路を走りたい' },
  })
  await page.getByRole('button', { name: '自由入力の結果', exact: true }).click()
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  await expect(page.getByRole('textbox', { name: 'お出かけを検索' })).toHaveValue('静かな公園')
  expect(queries).toHaveLength(2)
})
test('more than five searches across modes and reload retain saved candidates', async ({
  page,
  context,
  request,
}) => {
  const { calls, queries } = await mockPublicSearch(context)
  const email = await account(request)
  await start(page, request, email)
  for (let i = 1; i <= 6; i++) {
    await page
      .getByRole('button', {
        name: i % 2 ? 'この希望で探す' : 'この出発地からドライブ先を探す',
        exact: true,
      })
      .click()
    await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
    await expect(page.locator(normalCards)).toHaveCount(10)
    await expect(page.locator(personalCards)).toHaveCount(i === 1 ? 0 : 10)
    expect(queries.filter((query) => query.purpose !== 'preferences')).toHaveLength(i)
    expect(queries.filter((query) => query.purpose === 'preferences')).toHaveLength(i - 1)
    expect(calls).toHaveLength(2 * i - 1)
    if (i === 1)
      await page
        .getByRole('button', { name: 'サンプル01・小さな喫茶店を保存', exact: true })
        .click()
  }
  await expect(page.getByRole('button', { name: 'イベント', exact: true })).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'AI検索の参加・ログイン', exact: true }).click()
  await login(page, email)
  await participate(page)
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator(normalCards)).toHaveCount(10)
  await expect(page.locator(personalCards)).toHaveCount(10)
  expect(queries.filter((query) => query.purpose !== 'preferences')).toHaveLength(7)
  expect(queries.filter((query) => query.purpose === 'preferences')).toHaveLength(6)
  expect(calls).toHaveLength(13)
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  await expect(page.locator('.saved-web-spot')).toHaveCount(1)
})

test('public search waits, then a logout cancels waiting without a request under either account', async ({
  page,
  context,
  request,
}) => {
  let busy = true
  const { calls } = await mockPublicSearch(context, () => busy)
  await start(page, request)
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await expect(
    page.getByText('前の検索が終わるのを待っています。このままお待ちください。'),
  ).toBeVisible()
  expect(calls).toHaveLength(0)
  busy = false
  await expect(page.locator('.web-spot-card')).toHaveCount(10)
  expect(calls).toHaveLength(1)
  busy = true
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await expect(
    page.getByText('前の検索が終わるのを待っています。このままお待ちください。'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'AI検索の参加・ログイン', exact: true }).click()
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
  busy = false
  await login(page, await account(request))
  await participate(page)
  await expect(page.locator('.web-spot-card')).toHaveCount(0)
  await expect(
    page.getByText('前の検索が終わるのを待っています。このままお待ちください。'),
  ).toHaveCount(0)
  await page.clock.install()
  await page.clock.fastForward(5000)
  expect(calls).toHaveLength(1)
})

for (const readFirst of [false, true]) {
  test(`first-time participation ${readFirst ? 'after reading the guide' : 'before reading the guide'} resumes setup without a search`, async ({
    page,
    context,
    request,
  }) => {
    const { calls } = await mockPublicSearch(context)
    await page.goto('/')
    await expect(page.getByText(/登録不要/)).toHaveCount(0)
    await expect(page.getByText(/ログインと参加コードが必要/)).toBeVisible()
    await page.getByRole('button', { name: 'はじめる', exact: true }).click()
    await expect(page.getByText(/再読み込み後は/)).toBeVisible()
    if (readFirst) {
      await page.getByRole('button', { name: '先に使い方を見る' }).click()
      await expect(page.locator('.guide-counter b')).toHaveText('01')
      await page.getByRole('button', { name: /6ページ目/ }).click()
    }
    await page.getByRole('button', { name: 'ログインに進む' }).click()
    await expect(page.getByRole('navigation')).toHaveCount(0)
    await login(page, await account(request))
    await page.getByLabel('参加コード', { exact: true }).fill(code)
    await page.getByLabel('検索条件の送信・保存と、検索費用を確認しました').check()
    await page
      .getByRole('button', { name: readFirst ? '参加して趣味を選ぶ' : '参加して使い方を見る' })
      .click()
    if (!readFirst) {
      await page.getByRole('button', { name: 'すぐに趣味を選ぶ' }).click()
    }
    await expect(page.getByRole('button', { name: '駅を選んで探す' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('button', { name: 'ログインに進む' })).toBeVisible()
    expect(calls).toHaveLength(0)
  })
}

for (const purpose of ['saved', 'visited']) {
  test(`${purpose} place search resumes after cancellation and participation, with no automatic submission`, async ({
    page,
    context,
    request,
  }) => {
    const { calls, queries } = await mockPublicSearch(context)
    await page.goto('/#/' + purpose)
    await page
      .getByRole('button', {
        name: purpose === 'saved' ? '場所・リストを探す' : '場所を検索して追加',
        exact: true,
      })
      .click()
    const place = page.getByLabel('場所の名前', { exact: true })
    const access = page.getByRole('button', { name: '検索の参加・ログインを確認', exact: true })
    await expect(page.getByRole('dialog')).toContainText(
      '場所の検索にはログイン、メール確認と参加コードが必要です',
    )
    await place.fill('高尾山')
    await access.click()
    await expect(page.getByLabel('メールアドレス', { exact: true })).toBeVisible()
    expect(
      await page.evaluate(() =>
        JSON.stringify([history.state, localStorage, sessionStorage]).includes('高尾山'),
      ),
    ).toBe(false)
    await page.goBack()
    await expect(place).toHaveValue('高尾山')
    await access.click()
    await login(page, await account(request))
    await page.getByLabel('参加コード', { exact: true }).fill(code)
    await page.getByLabel('検索条件の送信・保存と、検索費用を確認しました').check()
    await page.getByRole('button', { name: '参加して場所の検索に戻る' }).click()
    await expect(place).toHaveValue('高尾山')
    const submit = page.getByRole('button', { name: '場所を検索', exact: true })
    await expect(submit).toBeEnabled()
    expect(calls).toHaveLength(0)
    await submit.click()
    await expect
      .poll(() => queries)
      .toEqual([{ purpose: 'place-lookup', theme: '高尾山', region: '日本全国' }])
    await expect(page.getByRole('region', { name: '場所の検索結果' })).toBeVisible()
  })
}
