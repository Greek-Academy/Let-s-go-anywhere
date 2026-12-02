import { test, expect, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { createInitialState } from '../../../src/state/model'
import { decodeStoredState } from '../../../src/state/storage'
import { parseWebSearchResult } from '../../../src/domain/webSearch'
import type { WebSearchResult, WebSpot } from '../../../src/domain/webSearch'
import { PREFERENCE_CARD_LABEL } from '../../../src/domain/preferenceQuery'

const stamp = '2026-01-01T03:00:00Z'
const seasons = [
  { name: '架空の紅葉庭園', period: '例年11月中旬〜12月上旬' },
  { name: '架空の渓谷', period: '2026年11月1日〜2026年12月10日' },
  { name: '架空の北の山', period: '例年9月下旬〜10月上旬' },
  { name: '期間不明の公園', period: undefined },
  { name: '通年の喫茶店', period: undefined },
]
function response(query: WebSearchResult['query']) {
  const personal = query.purpose === 'preferences'
  const spots = seasons.map((s, index) => {
    const sourceUrl = `https://example.com/seasons/${personal ? 'personal' : 'normal'}/${index}`
    const reason = index === 4 ? 'コーヒーを楽しめます' : '紅葉を楽しめます'
    return {
      name: (personal ? 'おすすめ・' : '') + s.name,
      area: '東京都・架空の所在地',
      summary: index === 4 ? '一年を通して利用できる架空の喫茶店' : '紅葉のある架空のスポット',
      matchReason: reason,
      sourceUrl,
      tags: [index === 4 ? 'カフェ' : '自然'],
      verification: 'unconfirmed',
      recommendations: [{ provider: 'openai', sourceUrl, reason }],
      ...(query.drive?.hobbies.length
        ? { matchedHobbies: [query.drive.hobbies[0]], hobby: query.drive.hobbies[0] }
        : {}),
      ...(s.period
        ? { season: { topic: '紅葉', period: s.period, sourceUrl, checkedAt: '2026-01-01' } }
        : {}),
    }
  })
  return {
    spots,
    query,
    mode: 'sample',
    kind: 'comparison',
    retrievedAt: stamp,
    omitted: 0,
    duplicates: 0,
    reports: ['openai', 'anthropic'].map((provider) => ({
      provider,
      model: 'offline-test',
      state: 'completed',
      count: provider === 'openai' ? spots.length : 0,
      omitted: 0,
      elapsedMs: 1,
      usage: null,
      error: null,
    })),
  }
}

async function enter(page: Page, time: string, history = true) {
  await page.clock.install({ time: new Date(time) })
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['自然']
  if (history)
    state.savedWebSpots = [
      {
        id: `web_sample_${'a'.repeat(64)}`,
        name: '記録用の喫茶店',
        area: '東京都・架空',
        summary: 'コーヒーのお店',
        matchReason: '落ち着く場所',
        sourceUrl: 'https://example.com/history',
        retrievedAt: stamp,
        mode: 'sample',
        verification: 'unconfirmed',
        tags: ['カフェ'],
        recommendations: [
          {
            provider: 'openai',
            sourceUrl: 'https://example.com/history',
            reason: 'コーヒーのお店',
          },
        ],
      },
    ]
  let calls = 0
  await page.route('**/api/spot-search/compare', async (route) => {
    calls++
    await route.fulfill({ json: response(route.request().postDataJSON()) })
  })
  await page.addInitScript((value) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(value))
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(success: (p: unknown) => void) {
          success({
            timestamp: Date.now(),
            coords: { latitude: 35.69, longitude: 139.7, accuracy: 20 },
          })
        },
      },
    })
  }, state)
  await page.goto('/#/discover')
  return () => calls
}
const normal = (page: Page) => page.locator('.web-search-results > .comparison-results')
const personal = (page: Page) => page.getByRole('region', { name: PREFERENCE_CARD_LABEL })
const stored = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))
async function screenshot(page: Page, name: string, project: string) {
  if (process.env.DRIVEPLUS_CAPTURE_SEASONS && project === 'mobile') {
    await mkdir('docs/reviews/seasonal-search', { recursive: true })
    await page.screenshot({
      path: `docs/reviews/seasonal-search/${name}.png`,
      fullPage: true,
      animations: 'disabled',
    })
  }
}
test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('シーズンの表示', { body: await page.screenshot(), contentType: 'image/png' })
})

test('summer foliage search is empty; normal and personal searches keep independent year-round destinations', async ({
  page,
}, info) => {
  const calls = await enter(page, '2026-07-01T03:00:00Z')
  await expect(normal(page).locator('.web-spot-card')).toHaveCount(1)
  await expect(personal(page).locator('.web-spot-card')).toHaveCount(1)
  await expect(normal(page)).toContainText('通年の喫茶店')
  await expect(personal(page)).toContainText('おすすめ・通年の喫茶店')
  expect(calls()).toBe(2)
  await page.getByRole('textbox', { name: 'お出かけを検索' }).fill('紅葉')
  await page.getByRole('button', { name: 'この希望で探す', exact: true }).click()
  await expect(
    normal(page).getByText('今の時期に楽しめる紅葉スポットは見つかりませんでした'),
  ).toBeVisible()
  await expect(normal(page).locator('.web-spot-card')).toHaveCount(0)
  await expect(personal(page).locator('.web-spot-card')).toHaveCount(1)
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  expect(calls()).toBe(4)
  await normal(page).scrollIntoViewIfNeeded()
  await screenshot(page, 'summer-empty', info.project.name)
})

test('in-season detail shows typical versus dated periods and sources; saving and visits survive reload', async ({
  page,
}, info) => {
  const calls = await enter(page, '2026-11-20T03:00:00Z')
  await expect(normal(page).locator('.web-spot-card')).toHaveCount(3)
  await expect(personal(page).locator('.web-spot-card')).toHaveCount(3)
  await expect(page.getByText('架空の北の山', { exact: true })).toHaveCount(0)
  await expect(page.getByText('期間不明の公園', { exact: true })).toHaveCount(0)
  await normal(page).scrollIntoViewIfNeeded()
  await screenshot(page, 'autumn-cards', info.project.name)
  await normal(page)
    .getByRole('button', { name: '架空の紅葉庭園の詳細を見る', exact: true })
    .click()
  const detail = page.getByRole('region', { name: 'シーズンの期間' })
  await expect(detail).toContainText('例年の見頃の目安')
  await expect(detail).toContainText('例年11月中旬〜12月上旬')
  await expect(detail.getByRole('link', { name: '見頃の出典を確認' })).toHaveAttribute(
    'href',
    'https://example.com/seasons/normal/0',
  )
  await page.setViewportSize({ width: 320, height: 700 })
  expect(await detail.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await detail.scrollIntoViewIfNeeded()
  await screenshot(page, 'season-detail', info.project.name)
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).first().click()
  await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await page.getByRole('button', { name: '5つ星', exact: true }).click()
  const before = await stored(page)
  await page.reload()
  await expect(detail).toContainText('例年11月中旬〜12月上旬')
  const after = await stored(page)
  expect(after.savedWebSpots).toEqual(before.savedWebSpots)
  expect(after.visitedPlaces).toEqual(before.visitedPlaces)
  expect(after.visitedPlaces[0].rating).toBe(5)
  expect(calls()).toBe(2)
})

test('midnight removes seasonal cards without another search and keeps saved records with an expired detail', async ({
  page,
}) => {
  const calls = await enter(page, '2026-12-10T14:59:00Z')
  await expect(normal(page).locator('.web-spot-card')).toHaveCount(3)
  await expect(personal(page).locator('.web-spot-card')).toHaveCount(3)
  await normal(page).getByRole('button', { name: '架空の渓谷の詳細を見る', exact: true }).click()
  const detail = page.getByRole('region', { name: 'シーズンの期間' })
  await expect(detail).toContainText('出典に記載された見頃')
  await page.getByRole('button', { name: '行きたいに保存', exact: true }).first().click()
  await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
  await page.getByRole('button', { name: '4つ星', exact: true }).click()
  const before = await stored(page)
  await page.clock.fastForward(70_000)
  await expect(detail).toContainText('記載されたシーズンは終了しています。')
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(normal(page).locator('.web-spot-card')).toHaveCount(1)
  await expect(personal(page).locator('.web-spot-card')).toHaveCount(1)
  expect(calls()).toBe(2)
  const after = await stored(page)
  expect(after.savedWebSpots).toEqual(before.savedWebSpots)
  expect(after.visitedPlaces).toEqual(before.visitedPlaces)
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  await page.getByRole('button').filter({ hasText: '架空の渓谷' }).click()
  await expect(detail).toContainText('記載されたシーズンは終了しています。')
})

test('saved leap-day estimates remain readable when the current year has no matching date', async ({
  page,
}) => {
  await enter(page, '2026-03-01T03:00:00Z')
  const before = await stored(page)
  before.savedWebSpots[0].season = {
    topic: '梅の花',
    period: '例年2月29日〜3月1日',
    checkedAt: '2024-02-29',
    sourceUrl: before.savedWebSpots[0].sourceUrl,
  }
  await page.evaluate(
    (value) => localStorage.setItem('driveplus.mock.v1', JSON.stringify(value)),
    before,
  )
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: '行きたい', exact: true }).click()
  await page.getByRole('button').filter({ hasText: '記録用の喫茶店' }).click()
  const detail = page.getByRole('region', { name: 'シーズンの期間' })
  await expect(detail).toContainText('例年2月29日〜3月1日')
  await expect(detail).toContainText('現在のシーズン状況は確認できません。')
  expect((await stored(page)).savedWebSpots).toEqual(before.savedWebSpots)
})

test('season metadata round-trips in storage, old records load, and unrelated evidence is rejected', async () => {
  const query = { stationId: '1130208', region: '東京都 新宿駅周辺', theme: '紅葉' }
  const result = await parseWebSearchResult(response(query), query)
  const state = createInitialState()
  state.savedWebSpots = result.spots
  state.visitedPlaces = [
    { kind: 'web', id: result.spots[0].id, spot: result.spots[0], recordedAt: stamp, rating: 4 },
  ]
  expect(decodeStoredState(JSON.stringify(state))).toEqual({ state, problem: null })
  const old: WebSpot = { ...result.spots[0] }
  delete old.season
  state.savedWebSpots = [old]
  expect(decodeStoredState(JSON.stringify(state)).problem).toBeNull()
  const tampered = response(query)
  tampered.spots[0].season!.sourceUrl = 'https://unrelated.example.com/season'
  await expect(parseWebSearchResult(tampered, query)).rejects.toThrow('出典')
})
