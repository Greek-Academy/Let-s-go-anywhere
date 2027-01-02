import { test, expect } from '@playwright/test'
import type { Page, APIRequestContext } from '@playwright/test'
import { data, stamp, position, spot } from '../../tests/helpers/savedMap'
import type { PersonalCache } from '../../src/firebase/personal/model'
import { createInitialState } from '../../src/state/model'
const password = 'Sync-only-test-123!'
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'
const api = `http://${authHost}/identitytoolkit.googleapis.com/v1/`
async function account(request: APIRequestContext) {
  const email = `sync-${crypto.randomUUID()}@example.test`
  const r = await request.post(`${api}accounts:signUp?key=demo`, {
    data: { email, password, returnSecureToken: true },
  })
  expect(r.ok()).toBeTruthy()
  const u = await r.json()
  expect(
    (
      await request.post(`${api}accounts:update?key=demo`, {
        headers: { Authorization: 'Bearer owner' },
        data: { localId: u.localId, emailVerified: true },
      })
    ).ok(),
  ).toBeTruthy()
  return email
}
async function seed(page: Page, full = true) {
  const s = full ? data() : createInitialState()
  s.onboarded = true
  if (full) {
    s.savedWebSpots[0].manualCategories = { values: ['自然'], updatedAt: stamp }
    s.links.push({
      id: 'local-only',
      url: 'https://example.com/local-link',
      source: 'example.com',
      title: '端末に保存したカフェ',
      savedFrom: '共有リスト',
      addedAt: stamp,
    })
  }
  await page.addInitScript((s) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
  }, s)
}
async function login(page: Page, email: string) {
  await page.goto('/#/profile/sync')
  await page.getByLabel('メールアドレス', { exact: true }).fill(email)
  await page.getByLabel('パスワード', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'メールでログイン', exact: true }).click()
  await expect(page.getByText(`アカウント：${email}`, { exact: true })).toBeVisible()
}
async function enable(page: Page, importData = true) {
  await page
    .getByRole('button', {
      name: importData ? 'このアカウントに引き継いで同期する' : '引き継がずクラウドのデータを使う',
      exact: true,
    })
    .click()
  await expect(
    page.getByRole('button', { name: '個人データは同期済み', exact: true }),
  ).toBeVisible()
}
async function tab(page: Page, name: string) {
  await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}
const row = (page: Page) => page.locator('.visited-record').filter({ hasText: '検証施設1' })
async function rating(page: Page, n: number) {
  await row(page)
    .getByRole('button', { name: `${n}つ星`, exact: true })
    .click()
}
async function cache(page: Page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('driveplus.personal-sync.v1.'))
    return key ? JSON.parse(localStorage.getItem(key)!) : null
  })
}
test.beforeEach(async ({ context }) => {
  await context.route(/https:\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com/, (r) =>
    r.abort(),
  )
})
test('migrates once, syncs stars and independent deletes across sessions, retains guest data and map/category metadata', async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const email = await account(request)
  await seed(page)
  await login(page, email)
  await enable(page)
  const second = await browser.newContext({ baseURL })
  await second.route(/https:\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com/, (r) =>
    r.abort(),
  )
  const b = await second.newPage()
  await seed(b, false)
  await login(b, email)
  await enable(b, false)
  await tab(page, '行ったところ')
  await tab(b, '行ったところ')
  await expect(b.locator('.visited-record')).toHaveCount(4)
  await rating(page, 2)
  await expect(row(b).getByRole('button', { name: '2つ星', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect
    .poll(async () =>
      Object.values((await cache(b)).records).some(
        (r: any) =>
          r.value?.spot?.manualCategories?.values.includes('自然') &&
          r.value?.location?.provider === 'openstreetmap',
      ),
    )
    .toBe(true)
  await tab(page, '行きたい')
  await expect(page.locator('.saved-link-scope')).toContainText('共有リストから追加')
  await expect(page.locator('.saved-link-scope')).toContainText(
    'リンクとしてこの端末に保存・同期対象外',
  )
  await page.getByRole('button', { name: '検証施設1を保存解除', exact: true }).click()
  await expect(
    page.getByRole('button', { name: '個人データは同期済み', exact: true }),
  ).toBeVisible()
  await expect(row(b)).toBeVisible()
  await tab(b, '行きたい')
  await expect(b.getByRole('button', { name: '検証施設2を保存解除', exact: true })).toBeVisible()
  await expect(b.getByRole('button', { name: '検証施設1を保存解除', exact: true })).toHaveCount(0)
  await expect(b.getByText('端末に保存したカフェ')).toHaveCount(0)
  expect(JSON.stringify(await cache(b))).not.toContain('example.com/local-link')
  // Simulate a temporary failure while restoring the existing account's cache.
  await b.addInitScript(() => {
    const get = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      if (key.startsWith('driveplus.personal-sync.v1.')) {
        Storage.prototype.getItem = get
        throw new Error('Temporary read failure')
      }
      return get.call(this, key)
    }
  })
  await b.reload()
  await login(b, email)
  await expect(b.getByText(/端末内の同期データを読み取れません/)).toBeVisible()
  await b.getByRole('button', { name: '同期を再試行', exact: true }).click()
  await expect(b.getByRole('button', { name: '個人データは同期済み', exact: true })).toBeVisible()
  await tab(b, '行ったところ')
  await expect(row(b).getByRole('button', { name: '2つ星', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '個人データは同期済み', exact: true }).click()
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
  await tab(page, '行きたい')
  await expect(page.getByRole('button', { name: '検証施設1を保存解除', exact: true })).toBeVisible()
  await second.close()
})
test('「行ったところへ移動」と取り消しは保存・訪問の両方を同じ変更として同期する', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  const email = await account(request)
  const state = createInitialState()
  state.onboarded = true
  const place = spot(1)
  state.savedWebSpots = [place]
  state.placeLocations = [{ recordKey: 'web_' + place.id, location: position(1) }]
  await page.addInitScript(
    (s) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(s)),
    state,
  )
  await login(page, email)
  await enable(page)
  await tab(page, '行きたい')

  const second = await browser.newContext({ baseURL })
  await second.route(/https:\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com/, (r) =>
    r.abort(),
  )
  const b = await second.newPage()
  await seed(b, false)
  await login(b, email)
  await enable(b, false)
  await tab(b, '行きたい')
  await second.setOffline(true)
  await b.getByRole('button', { name: '行ったところへ移動', exact: true }).click()
  await expect.poll(async () => (await cache(b)).pending.length).toBe(2)

  // Only acknowledged records in the persistent account cache count, not the optimistic UI.
  const pair = async () => {
    const { records, pending }: PersonalCache = await cache(page)
    const entries = Object.entries(records)
    const saved = entries.find(([key]) => key.startsWith('saved:'))?.[1]
    const visited = entries.find(([key]) => key.startsWith('visited:'))?.[1]
    return {
      pending: pending.length,
      together: !!saved?.mutationId && saved.mutationId === visited?.mutationId,
      saved: saved?.value,
      visited: visited?.value,
    }
  }
  const expected = { id: place.id, location: { sourceId: 'node/1' } }
  const move = page.getByRole('button', { name: '行ったところへ移動', exact: true })
  await move.click()
  await expect.poll(pair).toMatchObject({
    pending: 0,
    together: true,
    saved: null,
    visited: { ...expected, kind: 'visited', recordedAt: expect.any(String) },
  })
  await page.getByRole('button', { name: '元に戻す', exact: true }).click()
  await expect.poll(pair).toMatchObject({
    pending: 0,
    together: true,
    saved: { ...expected, kind: 'saved' },
    visited: null,
  })
  await expect(move).toBeVisible()

  // This device has a stale offline move. Choosing the server's undo must discard
  // both edits and keep the original wishlist entry.
  await second.setOffline(false)
  await b.getByRole('button', { name: '同期を確認してください', exact: true }).click()
  await expect(b.getByText(/移動前と移動後の記録/)).toBeVisible()
  await b.getByRole('button', { name: 'クラウドの内容を使う', exact: true }).click()
  await expect.poll(async () => (await cache(b)).pending.length).toBe(0)
  await tab(b, '行きたい')
  await expect(b.getByRole('button', { name: '行ったところへ移動', exact: true })).toBeVisible()
  await tab(b, '行ったところ')
  await expect(row(b)).toHaveCount(0)
  await second.close()
})

test('offline changes survive reload; a conflicting star edit requires a choice; old changes do not resurrect deletion', async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const email = await account(request)
  await seed(page)
  await login(page, email)
  await enable(page)
  const context = await browser.newContext({ baseURL })
  await context.route(/https:\/\/(identitytoolkit|securetoken|firestore)\.googleapis\.com/, (r) =>
    r.abort(),
  )
  const b = await context.newPage()
  await seed(b, false)
  await login(b, email)
  await enable(b, false)
  await tab(page, '行ったところ')
  await tab(b, '行ったところ')
  await context.setOffline(true)
  await rating(b, 1)
  await expect.poll(async () => (await cache(b)).pending.length).toBe(1)
  await rating(page, 3)
  await expect(
    page.getByRole('button', { name: '個人データは同期済み', exact: true }),
  ).toBeVisible()
  await context.setOffline(false)
  await b.getByRole('button', { name: '同期を確認してください', exact: true }).click()
  await expect(b.getByRole('button', { name: 'クラウドの内容を使う', exact: true })).toBeVisible()
  await b.getByRole('button', { name: 'クラウドの内容を使う', exact: true }).click()
  await tab(b, '行ったところ')
  await expect(row(b).getByRole('button', { name: '3つ星', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await context.setOffline(true)
  await rating(b, 2)
  await expect.poll(async () => (await cache(b)).pending.length).toBe(1)
  await row(page).getByRole('button', { name: '検証施設1の訪問記録を削除', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '訪問記録を削除', exact: true })
    .click()
  await expect(
    page.getByRole('button', { name: '個人データは同期済み', exact: true }),
  ).toBeVisible()
  await context.setOffline(false)
  await b.reload()
  await login(b, email)
  await expect(b.getByRole('button', { name: 'クラウドの内容を使う', exact: true })).toBeVisible()
  await b.getByRole('button', { name: 'クラウドの内容を使う', exact: true }).click()
  await tab(b, '行ったところ')
  await expect(row(b)).toHaveCount(0)
  await tab(b, '行きたい')
  await expect(b.getByRole('button', { name: '検証施設1を保存解除', exact: true })).toBeVisible()
  await context.close()
})
test('account changes isolate data; deletion leaves tombstones and does not touch the guest backup', async ({
  page,
  request,
}) => {
  const a = await account(request),
    b = await account(request)
  await seed(page)
  await login(page, a)
  await enable(page)
  await tab(page, '行きたい')
  await page.getByRole('button', { name: '検証施設1を保存解除', exact: true }).click()
  await page.getByRole('button', { name: '個人データは同期済み', exact: true }).click()
  await expect(page.getByRole('button', { name: '元に戻す', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '同期した個人データをすべて削除', exact: true }).click()
  await page.getByRole('button', { name: 'クラウドの個人データを削除する', exact: true }).click()
  await expect(page.getByRole('button', { name: '元に戻す', exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: '個人データは同期済み', exact: true }),
  ).toBeVisible()
  await expect
    .poll(async () =>
      Object.values((await cache(page)).records).every((r: any) => r.value === null),
    )
    .toBe(true)
  expect(JSON.stringify((await cache(page)).records)).not.toContain('検証施設')
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
  await login(page, b)
  await enable(page, false)
  await tab(page, '行ったところ')
  await expect(page.locator('.visited-record')).toHaveCount(0)
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('driveplus.mock.v1')!).visitedPlaces.length,
    ),
  ).toBe(4)
})

test('only one tab writes the account cache; another tab takes over the latest pending changes', async ({
  page,
  context,
  request,
}) => {
  const email = await account(request)
  await seed(page)
  await login(page, email)
  await enable(page)
  const b = await context.newPage()
  await login(b, email)
  await expect(b.getByText(/このアカウントの同期は別のタブで動作中です/).first()).toBeVisible()
  await tab(page, '行ったところ')
  await context.setOffline(true)
  await rating(page, 1)
  await expect.poll(async () => (await cache(page)).pending.length).toBe(1)
  await tab(b, '行ったところ')
  await expect(row(b).getByRole('button', { name: '2つ星', exact: true })).toBeDisabled()
  await page.close()
  await b.getByRole('button', { name: '同期の状態を確認', exact: true }).click()
  await b.getByRole('button', { name: '同期を再試行', exact: true }).click()
  await expect.poll(async () => (await cache(b)).pending.length).toBe(1)
  await context.setOffline(false)
  await expect(b.getByRole('button', { name: '個人データは同期済み', exact: true })).toBeVisible()
  await tab(b, '行ったところ')
  await expect(row(b).getByRole('button', { name: '1つ星', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('同期中のイベントと地図の位置を復元し、ログアウトでWeb候補の取り消しを破棄する', async ({
  page,
  request,
}) => {
  const email = await account(request)
  const state = data()
  state.savedEvents = ['fuji']
  state.placeLocations.push({ recordKey: 'outing_fuji', location: position(45) })
  await page.addInitScript(
    (s) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(s)),
    state,
  )
  await login(page, email)
  await enable(page)
  await tab(page, '行きたい')
  const event = page.getByRole('button', {
    name: '富士山と、湖畔の小さな旅を保存解除',
    exact: true,
  })
  const undo = page.getByRole('button', { name: '元に戻す', exact: true })
  await event.click()
  await expect(event).toHaveCount(0)
  await undo.click()
  await expect(event).toBeVisible()
  await expect
    .poll(async () => {
      const snapshot = await cache(page)
      return (
        snapshot.pending.length === 0 &&
        Object.values(snapshot.records).some(
          (r: any) =>
            r.value?.kind === 'saved' &&
            r.value?.id === 'fuji' &&
            r.value?.location?.sourceId === 'node/45',
        )
      )
    })
    .toBe(true)
  await page.getByRole('button', { name: '検証施設1を保存解除', exact: true }).click()
  await expect(undo).toBeVisible()
  await page.getByRole('button', { name: '個人データは同期済み', exact: true }).click()
  await expect(undo).toBeVisible()
  await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
  await expect(undo).toHaveCount(0)
  await tab(page, '行きたい')
  await expect(page.getByRole('button', { name: '検証施設1を保存解除', exact: true })).toBeVisible()
})
