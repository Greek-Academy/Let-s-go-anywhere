import { test, expect } from '@playwright/test'
import { createInitialState } from '../src/state/model'
import { decodeStoredState } from '../src/state/storage'
import { decodeSavedWebSpots, parseWebSearchResult } from '../src/domain/webSearch'
import type { WebSpot } from '../src/domain/webSearch'
import {
  decodeCategoryValues,
  latestManualCategories,
  placeCategoryOptions,
  placePreferenceTags,
} from '../src/domain/placeCategories'
import {
  removeSavedWebPlace,
  saveWebPlace,
  setPlaceCategories,
  withStoredCategories,
} from '../src/domain/placeCategoryState'
import { addVisitedPlace, rateVisitedPlace, webDestination } from '../src/domain/visitedPlaces'
import { groupPlaces, mergePlace } from '../src/domain/placeIdentity'
import { inferPlacePreferences } from '../src/domain/placePreferences'
import { preferenceQuery } from '../src/domain/preferenceQuery'
import { fromWebSpot } from '../src/sharing/candidates'
import { placeLookupQuery } from '../src/domain/placeLookup'
// @ts-expect-error Offline provider fixture; never calls external services.
import { runComparison } from '../tools/spot-comparison/providers.mjs'

const stamp = '2026-12-05T03:00:00.000Z'
const spot: WebSpot = {
  id: `web_sample_${'a'.repeat(64)}`,
  name: '分類確認の公園',
  area: '東京都・架空の所在地',
  summary: '通年の散歩を楽しむ架空の公園',
  matchReason: '検証用の候補',
  sourceUrl: 'https://example.com/category-park',
  retrievedAt: stamp,
  verification: 'unconfirmed',
  mode: 'sample',
  tags: ['カフェ'],
  recommendations: [
    { provider: 'gemini', sourceUrl: 'https://example.com/category-park', reason: '検証用' },
  ],
}
const annotation = (values: string[], updatedAt = stamp) => ({ values, updatedAt })
const infer = (s: ReturnType<typeof createInitialState>) =>
  inferPlacePreferences(s, [], 'sample', true)

test('manual categories round-trip independently from AI tags and legacy non-comparison spots', () => {
  for (const original of [
    spot,
    { ...spot, tags: [] },
    {
      ...spot,
      recommendations: undefined,
      tags: undefined,
      sourceUrl: 'https://kyoto.travel/test',
    },
  ]) {
    const saved = setPlaceCategories(
      saveWebPlace(createInitialState(), original),
      original,
      ['温泉', 'アウトドア'],
      stamp,
    )
    expect(decodeStoredState(JSON.stringify(saved))).toEqual({ state: saved, problem: null })
    expect(saved.savedWebSpots[0].tags).toEqual(original.tags)
    expect(saved.visitedPlaces).toEqual([])
    expect(infer(saved).topics).toEqual(['温泉', 'アウトドア'])
  }
})

test('the full common vocabulary is selectable while outgoing preference queries remain bounded', () => {
  const state = setPlaceCategories(
    saveWebPlace(createInitialState(), spot),
    spot,
    placeCategoryOptions,
    stamp,
  )
  expect(decodeSavedWebSpots(state.savedWebSpots)[0].manualCategories?.values).toEqual(
    placeCategoryOptions,
  )
  const topics = infer(state).topics
  expect(topics).toHaveLength(3)
  const query = preferenceQuery(
    { region: '東京都 新宿駅周辺', stationId: '1130208', theme: '自然' },
    topics,
  )
  expect(query.preferenceTags).toHaveLength(3)
  expect(JSON.stringify(query)).not.toMatch(/manualCategories|updatedAt|分類確認|savedWebSpots/)
})

test('old likedFor including an empty selection stays compatible; explicit clearing restores automatic categories', () => {
  for (const [likedFor, expected] of [
    [undefined, ['カフェ']],
    [[], []],
    [['カフェ'], ['カフェ']],
  ] as const) {
    const legacy = { ...spot, ...(likedFor ? { likedFor: [...likedFor] } : {}) }
    const state = saveWebPlace(createInitialState(), legacy)
    expect(decodeStoredState(JSON.stringify(state)).problem).toBeNull()
    expect(infer(state).topics).toEqual(expected)
    const selected = setPlaceCategories(state, spot, ['自然'], stamp)
    expect(infer(selected).topics).toEqual(['自然'])
    const cleared = setPlaceCategories(selected, spot, [], stamp)
    expect(infer(cleared).topics).toEqual(['カフェ'])
    expect(cleared.savedWebSpots[0].likedFor).toEqual(legacy.likedFor)
    expect(cleared.savedWebSpots[0].manualCategories?.values).toEqual([])
  }
  expect(
    placePreferenceTags({ manualCategories: annotation([]), matchedHobbies: ['温泉'] }),
  ).toEqual(['温泉'])
})

test('repeated search and all like/visit transitions keep categories, dates and ratings without double counting', () => {
  let state = setPlaceCategories(saveWebPlace(createInitialState(), spot), spot, ['温泉'], stamp)
  const fresh = { ...spot, id: `web_sample_${'b'.repeat(64)}` }
  expect(saveWebPlace(state, fresh)).toBe(state)
  state.visitedPlaces = addVisitedPlace([], webDestination(fresh), stamp, state.savedWebSpots)
  state.visitedPlaces = rateVisitedPlace(state.visitedPlaces, webDestination(fresh), 5)
  expect(infer(state)).toEqual({ topics: ['温泉'], evidenceCount: 1 })
  state = setPlaceCategories(state, fresh, ['アウトドア'], stamp)
  expect(state.visitedPlaces[0]).toMatchObject({ recordedAt: stamp, rating: 5 })
  expect(state.savedWebSpots[0].retrievedAt).toBe(stamp)
  state = removeSavedWebPlace(state, fresh)
  expect(infer(state)).toEqual({ topics: ['アウトドア'], evidenceCount: 1 })
  expect(state.savedWebSpots).toEqual([])
  state = saveWebPlace(state, spot)
  expect(state.savedWebSpots[0].manualCategories?.values).toEqual(['アウトドア'])
  expect(decodeStoredState(JSON.stringify(state))).toEqual({ state, problem: null })
  state = removeSavedWebPlace(state, spot)
  state.visitedPlaces = []
  expect(infer(state)).toEqual({ topics: [], evidenceCount: 0 })
})

test('visit first, like second and a newer visited annotation take precedence over an older saved copy', () => {
  let state = createInitialState()
  state.visitedPlaces = addVisitedPlace([], webDestination(spot), stamp)
  state = setPlaceCategories(state, spot, ['自然'], stamp)
  state = saveWebPlace(state, spot)
  expect(state.savedWebSpots[0].manualCategories?.values).toEqual(['自然'])
  state.savedWebSpots[0] = {
    ...spot,
    manualCategories: annotation(['カフェ'], '2026-12-04T03:00:00.000Z'),
  }
  expect(infer(state)).toEqual({ topics: ['自然'], evidenceCount: 1 })
  expect(withStoredCategories(spot, state).manualCategories?.values).toEqual(['自然'])
  state = removeSavedWebPlace(state, spot)
  expect(infer(state).topics).toEqual(['自然'])
})

test('manual classification never turns a low or neutral rating into a positive preference', () => {
  let state = setPlaceCategories(
    saveWebPlace(createInitialState(), spot),
    spot,
    ['自然', '温泉'],
    stamp,
  )
  state.visitedPlaces = addVisitedPlace([], webDestination(spot), stamp, state.savedWebSpots)
  for (const rating of [1, 2, 3, 4, 5] as const) {
    state.visitedPlaces = rateVisitedPlace(state.visitedPlaces, webDestination(spot), rating)
    expect(infer(state)).toEqual({
      topics: rating < 4 ? [] : ['自然', '温泉'],
      evidenceCount: rating < 4 ? 0 : 1,
    })
  }
  state.profile.interests = ['音楽']
  expect(infer(state).topics).toEqual(['自然', '温泉'])
  expect(inferPlacePreferences(state, [], 'live', false).topics).toEqual([])
})

test('duplicate merges preserve the latest edit or reset, in either order, without rewriting AI or season evidence', () => {
  const old = { ...spot, manualCategories: annotation(['温泉']) }
  const newest = { ...spot, manualCategories: annotation([], '2026-12-05T03:00:00.001Z') }
  for (const copies of [
    [old, newest],
    [newest, old],
  ]) {
    const merged = groupPlaces(copies)
    expect(merged).toHaveLength(1)
    expect(merged[0].manualCategories?.values).toEqual([])
    expect(merged[0].tags).toEqual(['カフェ'])
    expect(merged[0].matchReason).toBe(spot.matchReason)
  }
  const season = {
    topic: '紅葉',
    period: '例年11月〜12月',
    sourceUrl: spot.sourceUrl,
    checkedAt: '2026-12-01',
  }
  expect(mergePlace({ ...old, season }, { ...newest, season }).season).toEqual(season)
  expect(latestManualCategories(annotation(['温泉']), annotation([]))?.values).toEqual([])
})

test('separate branches, events and sample/live records do not inherit annotations', () => {
  const state = setPlaceCategories(saveWebPlace(createInitialState(), spot), spot, ['温泉'], stamp)
  const branch = { ...spot, id: `web_sample_${'b'.repeat(64)}`, area: '大阪府・別の支店' }
  expect(withStoredCategories(branch, state)).not.toHaveProperty('manualCategories')
  const live = { ...spot, mode: 'live' as const, id: `web_live_${'a'.repeat(64)}` }
  expect(withStoredCategories(live, state)).not.toHaveProperty('manualCategories')
  expect(
    setPlaceCategories(
      { ...state, savedWebSpots: [...state.savedWebSpots, branch] },
      spot,
      [],
      stamp,
    ).savedWebSpots[1],
  ).toEqual(branch)
})

test('malformed manual fields retain the existing protected-storage behavior', () => {
  for (const manualCategories of [
    null,
    [],
    {},
    annotation(['unknown']),
    annotation(['自然', '自然']),
    annotation([3] as unknown as string[]),
    annotation(['自然'], '2026-02-30T00:00:00.000Z'),
    { ...annotation(['自然']), verified: true },
    { ...annotation(['自然']), updatedAt: 3 },
  ]) {
    const decoded = decodeStoredState(
      JSON.stringify({
        ...createInitialState(),
        savedWebSpots: [{ ...spot, manualCategories }],
        savedEvents: ['fuji'],
      }),
    )
    expect(decoded.problem).toBe('invalid')
    expect(decoded.state.savedEvents).toEqual(['fuji'])
  }
  expect(() => decodeCategoryValues(['<script>'])).toThrow()
})

test('providers cannot set personal annotations and sharing never includes categories or editing dates', async () => {
  const query = placeLookupQuery('高尾山')
  const result = await runComparison({ query, demo: true })
  result.spots.forEach((s: Record<string, unknown>) => {
    s.manualCategories = annotation(['温泉'])
  })
  const parsed = await parseWebSearchResult(result, query)
  expect(parsed.spots.every((s) => s.manualCategories === undefined)).toBe(true)
  const personalized = { ...spot, manualCategories: annotation(['温泉']) }
  expect(fromWebSpot(personalized)).toEqual(fromWebSpot(spot))
  expect(JSON.stringify(fromWebSpot(personalized))).not.toMatch(/温泉|manualCategories|updatedAt/)
})
