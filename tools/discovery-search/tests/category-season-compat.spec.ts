import { test, expect, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import type { AppState } from '../../../src/state/model'
import { decodeStoredState } from '../../../src/state/storage'
import type { WebSpot, WebSearchResult } from '../../../src/domain/webSearch'
import { mergePlace } from '../../../src/domain/placeIdentity'
import { filterSeasonalResult, availableInSeason } from '../../../src/domain/seasonalSearch'
import { inferPlacePreferences } from '../../../src/domain/placePreferences'
import { saveWebPlace, setPlaceCategories } from '../../../src/domain/placeCategoryState'
import {
  addVisitedPlace,
  rateVisitedPlace,
  webDestination,
} from '../../../src/domain/visitedPlaces'
import { fromWebSpot } from '../../../src/sharing/candidates'

const stamp = '2026-11-20T03:00:00.000Z'
const seasonalName = '分類と季節の庭園'
const mixedName = '分類と季節の庭園喫茶'
function seasonal(name = seasonalName): WebSpot {
  return {
    id: `web_sample_${'a'.repeat(64)}`,
    name,
    area: '東京都・架空の所在地',
    summary: '紅葉を楽しむ架空の庭園',
    matchReason: '紅葉の見頃に訪れる場所',
    sourceUrl: 'https://example.com/category-season/garden',
    retrievedAt: stamp,
    verification: 'unconfirmed',
    mode: 'sample',
    tags: ['自然'],
    hobby: '季節イベント',
    matchedHobbies: ['季節イベント'],
    recommendations: [
      {
        provider: 'anthropic',
        sourceUrl: 'https://example.com/category-season/garden',
        reason: '紅葉の見頃に訪れる場所',
      },
    ],
    season: {
      topic: '紅葉',
      period: '例年11月中旬〜12月初め',
      sourceUrl: 'https://example.com/category-season/garden',
      checkedAt: '2026-11-20',
    },
  }
}
function cafe(name = mixedName): WebSpot {
  const { season: _season, ...base } = seasonal(name)
  return {
    ...base,
    id: `web_sample_${'b'.repeat(64)}`,
    summary: '一年を通してコーヒーを楽しめる喫茶店',
    matchReason: 'コーヒーを味わう場所',
    sourceUrl: 'https://example.com/category-season/cafe',
    tags: ['カフェ'],
    hobby: 'グルメ',
    matchedHobbies: ['グルメ'],
    recommendations: [
      {
        provider: 'openai',
        sourceUrl: 'https://example.com/category-season/cafe',
        reason: 'コーヒーを味わう場所',
      },
    ],
  }
}

test('legacy and annotated seasonal records round-trip; manual categories never override expiry or ratings', () => {
  const spot = seasonal()
  let state = saveWebPlace(createInitialState(), spot)
  expect(decodeStoredState(JSON.stringify(state))).toEqual({ state, problem: null })
  state = setPlaceCategories(state, spot, ['温泉'], stamp)
  state.visitedPlaces = addVisitedPlace([], webDestination(spot), stamp, state.savedWebSpots)
  const original = JSON.stringify(state)
  const result = {
    query: { purpose: 'preferences', preferenceTags: ['温泉'] },
    spots: state.savedWebSpots,
    omitted: 0,
  }
  expect(filterSeasonalResult(result, '2026-12-10').spots).toHaveLength(1)
  expect(filterSeasonalResult(result, '2026-12-11').spots).toHaveLength(0)
  expect(availableInSeason(spot, { purpose: 'place-lookup' }, '2027-07-01')).toBe(true)
  expect(JSON.stringify(state)).toBe(original)
  for (const rating of [1, 3, 5] as const) {
    state.visitedPlaces = rateVisitedPlace(state.visitedPlaces, webDestination(spot), rating)
    expect(inferPlacePreferences(state, [], 'sample', true)).toEqual({
      topics: rating === 5 ? ['温泉'] : [],
      evidenceCount: rating === 5 ? 1 : 0,
    })
    expect(decodeStoredState(JSON.stringify(state))).toEqual({ state, problem: null })
    expect(state.visitedPlaces[0]).toMatchObject({ recordedAt: stamp, rating })
    expect(state.savedWebSpots[0].season).toEqual(spot.season)
  }
  expect(fromWebSpot(state.savedWebSpots[0])).toEqual(fromWebSpot(spot))
})

test('merged year-round and seasonal evidence stays separate from the latest personal category or reset', () => {
  const garden = seasonal(mixedName)
  const coffee = cafe()
  for (const pair of [
    [garden, coffee],
    [coffee, garden],
  ]) {
    const spot = mergePlace(pair[0], pair[1])
    let state = setPlaceCategories(saveWebPlace(createInitialState(), spot), spot, ['温泉'], stamp)
    expect(state.savedWebSpots[0].seasonalVariants).toHaveLength(2)
    expect(decodeStoredState(JSON.stringify(state))).toEqual({ state, problem: null })
    const raw = JSON.stringify(state)
    const view = filterSeasonalResult(
      { query: { theme: '散歩' }, spots: state.savedWebSpots, omitted: 0 },
      '2026-12-11',
    ).spots[0]
    expect(view.season).toBeUndefined()
    expect(view.summary).toBe(coffee.summary)
    expect(view.recommendations).toEqual(coffee.recommendations)
    expect(view.matchedHobbies).toEqual(['グルメ'])
    expect(view.manualCategories?.values).toEqual(['温泉'])
    expect(JSON.stringify(state)).toBe(raw)
    expect(fromWebSpot(view)).toEqual(fromWebSpot({ ...view, manualCategories: undefined }))
    state = setPlaceCategories(state, spot, [], stamp)
    const merged = mergePlace(view, state.savedWebSpots[0])
    expect(merged.manualCategories?.values).toEqual([])
    expect(decodeStoredState(JSON.stringify(state))).toEqual({ state, problem: null })
  }
})

function response(query: WebSearchResult['query']) {
  const prefix = query.purpose === 'preferences' ? 'おすすめ・' : ''
  const spots = [
    seasonal(prefix + seasonalName),
    mergePlace(seasonal(prefix + mixedName), cafe(prefix + mixedName)),
  ]
  // Personal search has no selected hobbies; provider evidence must match its query.
  if (!query.drive?.hobbies.length)
    for (const spot of spots) {
      delete spot.hobby
      delete spot.matchedHobbies
      for (const variant of spot.seasonalVariants ?? []) delete variant.matchedHobbies
    }
  return {
    spots,
    query,
    mode: 'sample',
    kind: 'comparison',
    retrievedAt: stamp,
    omitted: 0,
    duplicates: 1,
    reports: ['openai', 'anthropic'].map((provider) => ({
      provider,
      model: 'offline-test',
      state: 'completed',
      count: 2,
      omitted: 0,
      elapsedMs: 1,
      usage: null,
      error: null,
    })),
  }
}
const stored = (page: Page): Promise<AppState> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))

test('category edits preserve seasonal snapshots while midnight filters both search panels without new requests', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-12-10T14:59:00Z') })
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['季節イベント', 'グルメ']
  state.savedWebSpots = [cafe('以前の分類なし喫茶店')]
  await page.addInitScript((value) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(value))
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: async () => ({ state: 'granted' }) },
    })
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
  let calls = 0
  await page.route('**/api/spot-search/compare', (route) => {
    calls++
    return route.fulfill({ json: response(route.request().postDataJSON()) })
  })
  await page.goto('/#/discover')
  const normal = page.locator('.web-search-results > .comparison-results')
  const personal = page.getByRole('region', {
    name: 'あなたの好みからのおすすめ',
    includeHidden: true,
  })
  await expect(normal.locator('.web-spot-card')).toHaveCount(2)
  await expect(personal.locator('.web-spot-card')).toHaveCount(2)
  for (const name of [seasonalName, mixedName]) {
    await normal.getByRole('button', { name: `${name}の詳細を見る`, exact: true }).click()
    await page.getByRole('button', { name: '行きたいに保存', exact: true }).first().click()
    await page.getByRole('button', { name: 'カテゴリーを編集', exact: true }).click()
    await page.getByRole('checkbox', { name: '温泉', exact: true }).check()
    await page.getByRole('button', { name: 'カテゴリーを保存', exact: true }).click()
    await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
    await page.getByRole('button', { name: '5つ星', exact: true }).click()
    await page.getByRole('button', { name: '戻る', exact: true }).click()
  }
  const before = await stored(page)
  expect(decodeStoredState(JSON.stringify(before))).toEqual({ state: before, problem: null })
  expect(before.savedWebSpots.find((s) => s.name === mixedName)?.seasonalVariants).toHaveLength(2)
  expect(calls).toBe(2)
  await page.clock.fastForward(70_000)
  await expect(normal.locator('.web-spot-card')).toHaveCount(1)
  await expect(personal.locator('.web-spot-card')).toHaveCount(1)
  await expect(normal).not.toContainText('紅葉')
  await expect(personal).not.toContainText('紅葉')
  expect(calls).toBe(2)
  expect(await stored(page)).toEqual(before)
  await normal.getByRole('button', { name: `${mixedName}の詳細を見る`, exact: true }).click()
  await expect(page.getByRole('region', { name: 'シーズンの期間' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: '本人のカテゴリー' })).toContainText('温泉')
  await page.reload()
  await expect(page.getByRole('region', { name: 'シーズンの期間' })).toContainText('終了しています')
  await expect(page.getByRole('region', { name: '本人のカテゴリー' })).toContainText('温泉')
  await expect(page.getByRole('button', { name: '5つ星', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(await stored(page)).toEqual(before)
  await page.getByRole('button', { name: 'カテゴリーを編集', exact: true }).click()
  await page.getByRole('checkbox', { name: '自然', exact: true }).check()
  await page.getByRole('button', { name: 'カテゴリーを保存', exact: true }).click()
  await page.getByRole('button', { name: '行きたいから外す', exact: true }).click()
  await page.reload()
  const after = await stored(page)
  const visit = after.visitedPlaces.find((v) => v.kind === 'web' && v.spot.name === mixedName)!
  expect(visit).toMatchObject({ rating: 5, recordedAt: before.visitedPlaces[0].recordedAt })
  expect(visit.kind === 'web' && visit.spot.manualCategories?.values).toEqual(['自然', '温泉'])
  expect(visit.kind === 'web' && visit.spot.seasonalVariants).toEqual(
    before.savedWebSpots.find((s) => s.name === mixedName)?.seasonalVariants,
  )
  expect(after.profile).toEqual(before.profile)
  expect(calls).toBe(2)
})
