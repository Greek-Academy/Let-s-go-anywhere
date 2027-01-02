import { test, expect } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import type { WebSearchResult } from '../../../src/domain/webSearch'

test('出発駅と趣味を維持して時間だけを変更。キャンセルと失敗では前の候補を保ち、再試行は一度だけ', async ({
  page,
}) => {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['自然', '温泉']
  state.discover.region = 'station'
  state.discover.stationId = '1130208'
  await page.addInitScript((s) => {
    localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'granted' }) },
    })
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition() {
          Reflect.set(window, 'requestedGPS', true)
        },
      },
    })
  }, state)
  const requests: WebSearchResult['query'][] = []
  await page.route('**/api/spot-search/compare', async (r) => {
    requests.push(r.request().postDataJSON())
    if (requests.length === 2) return r.abort('failed')
    await r.continue()
  })
  await page.goto('/#/discover')
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const cards = page.locator('.web-spot-card')
  await click('この出発地からドライブ先を探す')
  await expect(cards.first()).toBeVisible()
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  await click('条件を変更する')
  await click('1時間以内')
  await click('条件を変えずに戻る')
  await expect(page.locator('.drive-query-summary')).toContainText('片道1〜5時間')
  expect(requests).toHaveLength(1)
  await click('条件を変更する')
  await click('1時間以内')
  await click('片道1時間以内で探し直す')
  await expect(page.getByRole('alert')).toContainText('通信環境')
  await expect(page.locator('.drive-previous')).toContainText('片道1〜5時間')
  await expect(cards.first()).toBeVisible()
  expect(requests).toHaveLength(2)
  await click('同じ条件でもう一度探す')
  await expect(page.locator('.drive-query-summary')).toContainText(
    '新宿駅 ／ 自然・温泉 ／ 片道1時間以内',
  )
  expect(requests).toHaveLength(3)
  expect(requests[2]).toEqual(requests[1])
  expect(requests[2]).toMatchObject({
    stationId: '1130208',
    drive: { duration: '1時間以内', mode: 'default', hobbies: ['自然', '温泉'] },
  })
  await click('出発地を選ぶ・変更する')
  await click('前回の出発駅を消す')
  await expect(page.locator('.drive-origin-label')).not.toContainText('新宿駅')
  await click('駅を選んで探す')
  await expect(page.getByRole('combobox', { name: '出発する駅' })).toBeVisible()
  expect(await page.evaluate(() => Reflect.get(window, 'requestedGPS'))).toBeUndefined()
  expect(requests).toHaveLength(3)
})
test('文字サイズの見本と本文・下部タブが連動し、320pxでも選択が残る', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const state = createInitialState()
  state.onboarded = true
  state.discover.region = 'station'
  state.discover.stationId = '1130208'
  await page.addInitScript((s) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
  }, state)
  await page.goto('/#/discover')
  const nav = page.locator('.bottom-nav .nav-item').first()
  const original = await nav.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  await page.getByRole('button', { name: 'マイページを開く' }).click()
  await page.getByRole('button', { name: '設定', exact: true }).click()
  const sizes = []
  for (const name of ['標準', '大きめ', 'さらに大きく']) {
    await page.getByRole('radio', { name, exact: true }).check()
    sizes.push(
      await page
        .locator('.text-size-setting p')
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    )
  }
  expect(sizes[2]).toBeGreaterThan(sizes[1])
  expect(sizes[1]).toBeGreaterThan(sizes[0])
  await page.reload()
  await expect(page.getByRole('radio', { name: 'さらに大きく' })).toBeChecked()
  await page.goto('/#/discover')
  expect(await nav.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(
    original,
  )
  expect(await page.locator('#app-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )

  await page.getByRole('button', { name: 'この出発地からドライブ先を探す', exact: true }).click()
  await expect(page.locator('.web-spot-card .card-title-button').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^候補を見る（/ })).toHaveCount(0)
  const expand = page.getByRole('button', { name: '探し方を変更' })
  await expect(expand).toBeInViewport()
  await expect(page.getByRole('textbox', { name: 'お出かけを検索' })).toBeHidden()
  await expand.click()
  await expect(page.getByRole('textbox', { name: 'お出かけを検索' })).toBeVisible()
})

test('自由入力と気分検索の片道時間だけを変更できる', async ({ page }) => {
  const state = createInitialState()
  state.onboarded = true
  state.discover.region = 'station'
  state.discover.stationId = '1130208'
  state.driveChoices.duration = '1時間以内'
  const queries: WebSearchResult['query'][] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/spot-search/compare')) queries.push(r.postDataJSON())
  })
  await page.addInitScript(
    (s) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(s)),
    state,
  )
  await page.goto('/#/discover')
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  const search = async (name: string) => {
    const n = queries.length
    await click(name)
    await expect.poll(() => queries.length).toBe(n + 1)
    await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  }
  await page.getByRole('textbox', { name: 'お出かけを検索' }).fill('海の見えるカフェ')
  await search('この希望で探す')
  expect(queries[0]).toMatchObject({
    theme: '海の見えるカフェ',
    drive: { mode: 'free', duration: '1時間以内' },
  })
  await expect(page.locator('.drive-query-summary')).toContainText('片道1時間以内')
  await click('条件を変更する')
  await click('1〜2時間')
  await search('片道1〜2時間で探し直す')
  expect(queries[1]).toMatchObject({
    theme: '海の見えるカフェ',
    drive: { ...queries[0].drive, duration: '1〜2時間' },
  })
  await click('気分から選ぶ')
  await click('一般道でゆっくり')
  await click('夜・夜景')
  await search('選んだ条件で探す')
  await click('条件を変更する')
  await click('2〜3時間')
  await search('片道2〜3時間で探し直す')
  expect(queries[2].drive).toMatchObject({
    mode: 'conditions',
    road: '一般道でゆっくり',
    timing: '夜・夜景',
    activities: [],
  })
  expect(queries[3].drive).toEqual({ ...queries[2].drive, duration: '2〜3時間' })
})

test('趣味・気分の編集を閉じると取り消し、決定した内容だけを保存する', async ({ page }) => {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['自然']
  state.discover.region = 'station'
  state.discover.stationId = '1130208'
  await page.addInitScript(
    (s) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(s)),
    state,
  )
  await page.goto('/#/discover')
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('趣味・気分を編集')
  for (const [kind, name] of [
    ['趣味', 'グルメ'],
    ['気分', '夜景を見たい'],
  ]) {
    await click(kind + 'を変更する')
    await click(name)
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /閉じる/ })
      .click()
    await click(kind + 'を変更する')
    await expect(
      page.getByRole('dialog').getByRole('button', { name, exact: true }),
    ).toHaveAttribute('aria-pressed', 'false')
    await click(name)
    await click('この' + kind + 'にする')
  }
  await expect
    .poll(() =>
      page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem('driveplus.mock.v1')!)
        return [s.profile.interests, s.driveChoices.activities]
      }),
    )
    .toEqual([['自然', 'グルメ'], ['夜景を見たい']])
})
