import { test, expect } from '@playwright/test'
import { createInitialState } from '../src/state/model'
import { outings } from '../src/data/mockData'
import { inferPlacePreferences, newPreferenceCandidates } from '../src/domain/placePreferences'
import { preferenceQuery } from '../src/domain/preferenceQuery'
import { driveQuery, driveTheme } from '../src/domain/driveSearch'
import { parseWebSearchResult } from '../src/domain/webSearch'
import type { WebSpot } from '../src/domain/webSearch'
import { webDestination } from '../src/domain/visitedPlaces'
// @ts-expect-error Offline provider fixture, no external API calls.
import { runComparison } from '../tools/spot-comparison/providers.mjs'

const stamp = '2026-12-01T03:00:00Z'
const spot = (id: number, tags = ['自然'], mode: WebSpot['mode'] = 'live'): WebSpot => ({
  id: `web_${mode}_${id.toString(16).padStart(64, '0')}`,
  name: `好み確認用の場所${id}`,
  area: '東京都・確認用',
  tags,
  summary: '架空の説明',
  matchReason: '架空の理由',
  sourceUrl: `https://example.com/preferences/${id}`,
  retrievedAt: stamp,
  verification: 'unconfirmed',
  mode,
  recommendations: [
    {
      provider: 'gemini',
      sourceUrl: `https://example.com/preferences/${id}`,
      reason: '架空の理由',
    },
  ],
})

test('likes and visits infer interests independently of selected hobbies; high ratings outrank unrated history', () => {
  const state = createInitialState()
  state.profile.interests = ['音楽']
  state.savedWebSpots = [spot(1, ['カフェ'])]
  state.visitedPlaces = [
    { ...webDestination(spot(2, ['自然'])), recordedAt: stamp, rating: 5 },
    { ...webDestination(spot(3, ['アート'])), recordedAt: stamp },
  ]
  expect(inferPlacePreferences(state, outings, 'live', true)).toEqual({
    topics: ['自然', 'カフェ', 'アート'],
    evidenceCount: 3,
  })
  state.profile.interests = ['温泉', '買い物']
  expect(inferPlacePreferences(state, outings, 'live', true).topics).toEqual([
    '自然',
    'カフェ',
    'アート',
  ])
})

test('low or neutral ratings override likes, duplicate snapshots count once and removing signals changes the profile', () => {
  const state = createInitialState()
  state.savedWebSpots = [spot(1), { ...spot(1), id: spot(2).id }]
  state.visitedPlaces = [{ ...webDestination(spot(1)), recordedAt: stamp, rating: 1 }]
  expect(inferPlacePreferences(state, [], 'live', false).topics).toEqual([])
  state.visitedPlaces[0].rating = 3
  expect(inferPlacePreferences(state, [], 'live', false).topics).toEqual([])
  state.visitedPlaces[0].rating = 4
  expect(inferPlacePreferences(state, [], 'live', false)).toEqual({
    topics: ['自然'],
    evidenceCount: 1,
  })
  state.savedWebSpots = []
  expect(inferPlacePreferences(state, [], 'live', false).topics).toEqual(['自然'])
  state.visitedPlaces = []
  expect(inferPlacePreferences(state, [], 'live', false).topics).toEqual([])
})

test('sample records do not affect live preferences; catalog visits, explicit features and unknown tags are handled', () => {
  const state = createInitialState()
  state.savedEvents = ['fuji']
  state.savedWebSpots = [
    spot(1, ['カフェ'], 'sample'),
    { ...spot(2, ['自然', 'アート']), likedFor: ['アート'] },
    { ...spot(3, []), name: '自然 温泉 私的な文章' },
  ]
  expect(inferPlacePreferences(state, outings, 'live', true).topics).toEqual(['アート'])
  expect(inferPlacePreferences(state, outings, 'sample', true).topics).toContain('カフェ')
  expect(inferPlacePreferences(state, outings, 'sample', true).topics).toContain('自然')
  state.savedEvents = []
  state.visitedPlaces = [
    { kind: 'outing', id: 'fuji', title: '記録', area: '場所', recordedAt: stamp, rating: 5 },
  ]
  expect(inferPlacePreferences(state, outings, 'sample', true).topics).toContain('自然')
  state.savedWebSpots = [{ ...spot(1), likedFor: [] }]
  expect(inferPlacePreferences(state, [], 'live', true).topics).toEqual([])
})

test('second panel removes normal, liked and visited duplicates without reordering normal cards', () => {
  const state = createInitialState()
  const normal = [spot(1), spot(2)]
  state.savedWebSpots = [spot(3)]
  state.visitedPlaces = [{ ...webDestination(spot(4)), recordedAt: stamp, rating: 1 }]
  const candidates = [spot(1), spot(3), spot(4), spot(5), spot(6)]
  expect(newPreferenceCandidates(candidates, normal, state).map((s) => s.name)).toEqual([
    spot(5).name,
    spot(6).name,
  ])
  expect(normal).toEqual([spot(1), spot(2)])
})

test('new recommendations reserve five slots per genre after duplicates and history exclusions', () => {
  const state = createInitialState()
  const food = Array.from({ length: 8 }, (_, i) => spot(i + 1, ['カフェ', '景色']))
  const places = Array.from({ length: 8 }, (_, i) => spot(i + 20, ['自然']))
  state.savedWebSpots = [food[1]]
  state.visitedPlaces = [{ ...webDestination(places[0]), recordedAt: stamp, rating: 1 }]
  const candidates = [...food, ...places, { ...places[1], id: spot(99).id }]
  const before = structuredClone(candidates)
  expect(newPreferenceCandidates(candidates, [food[0]], state)).toEqual([
    food[2],
    places[1],
    food[3],
    places[2],
    food[4],
    places[3],
    food[5],
    places[4],
    food[6],
    places[5],
  ])
  expect(candidates).toEqual(before)
  expect(newPreferenceCandidates([...food, places[0]], [], state)).toEqual([
    food[0],
    food[2],
    food[3],
    food[4],
    food[5],
  ])
  expect(newPreferenceCandidates([...food, places[1]], [], state)).toEqual([
    food[0],
    places[1],
    food[2],
    food[3],
    food[4],
    food[5],
  ])
  expect(newPreferenceCandidates([], [], state)).toEqual([])
  // A private annotation or ambience alone cannot turn an unknown venue into a genre.
  expect(
    newPreferenceCandidates(
      [
        { ...spot(70, []), manualCategories: { values: ['自然'], updatedAt: stamp } },
        spot(71, ['落ち着いた雰囲気']),
        food[0],
        places[1],
      ],
      [],
      state,
    ),
  ).toEqual([food[0], places[1]])
})

test('preference search shares geography and driving constraints but not selected hobbies, activities or free text', async () => {
  const drive = driveQuery('conditions')
  drive.duration = '1〜2時間'
  drive.activities = ['動物に会いたい']
  drive.road = '一般道でゆっくり'
  const normal = {
    stationId: '1130208',
    region: '東京都 新宿駅周辺',
    theme: driveTheme(drive),
    drive,
  }
  const query = preferenceQuery(normal, ['自然'])
  expect(query).toMatchObject({
    purpose: 'preferences',
    preferenceTags: ['自然'],
    stationId: normal.stationId,
    drive: { duration: '1〜2時間', road: '一般道でゆっくり', hobbies: [], activities: [] },
  })
  const result = await runComparison({ query, demo: true })
  expect((await parseWebSearchResult(result, query)).query).toEqual(query)
  await expect(
    parseWebSearchResult({ ...result, query: { ...query, preferenceTags: ['カフェ'] } }, query),
  ).rejects.toThrow()
  await expect(
    parseWebSearchResult({ ...result, query: { ...query, purpose: undefined } }, query),
  ).rejects.toThrow()
})
