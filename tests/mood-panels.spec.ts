import { test, expect } from '@playwright/test'
import {
  driveQuery,
  driveTheme,
  emptyDriveChoices,
  withoutDriveTravel,
} from '../src/domain/driveSearch'
import { parseWebSearchResult } from '../src/domain/webSearch'
import { createInitialState } from '../src/state/model'
import { decodeStoredState } from '../src/state/storage'
import { fromWebSpot } from '../src/sharing/candidates'
import { mergePlace } from '../src/domain/placeIdentity'
// @ts-expect-error Offline provider fixture, never an actual API request.
import { runComparison } from '../tools/spot-comparison/providers.mjs'

const activities = ['自然に包まれたい', '星空を見たい'] as const
const drive = driveQuery('conditions', { ...emptyDriveChoices(), activities: [...activities] })
const query = { stationId: '1130208', region: '東京都 新宿駅周辺', theme: driveTheme(drive), drive }

test('mood snapshots survive saving alongside legacy places and a hobby label', async ({
  page,
}) => {
  const result = await parseWebSearchResult(await runComparison({ query, demo: true }), query)
  const saved = result.spots.map(withoutDriveTravel)
  const { matchedActivities: _moods, ...legacy } = saved[1]
  const combined = mergePlace(saved[0], {
    ...saved[0],
    matchedHobbies: ['自然'],
    hobby: '自然',
    matchedActivities: [...activities],
  })
  const state = { ...createInitialState(), onboarded: true, savedWebSpots: [combined, legacy] }
  expect(decodeStoredState(JSON.stringify(state))).toEqual({ state, problem: null })
  expect(fromWebSpot(combined)).not.toHaveProperty('matchedActivities')
  const bad = { ...state, savedWebSpots: [{ ...combined, matchedActivities: ['未知の気分'] }] }
  expect(decodeStoredState(JSON.stringify(bad)).problem).not.toBeNull()

  await page.setViewportSize({ width: 320, height: 568 })
  await page.addInitScript((initial) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(initial))
  }, state)
  await page.goto('/#/saved')
  await page.locator(`[data-focus-key="saved-web:${combined.id}"]`).click()
  await expect(page.locator('.web-spot-hobby')).toHaveText('自然')
  await expect(page.locator('.web-spot-mood')).toHaveText([...activities])
  await page.reload()
  await expect(page.locator('.web-spot-mood')).toHaveText([...activities])
  expect(
    await page.locator('#app-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true)
  await page.goto(`/#/web-spots/${legacy.id}`)
  await expect(page.locator('.web-spot-labels')).toHaveCount(0)
})

test('mood labels must match the result query; legacy results never acquire inferred labels', async () => {
  const result = await runComparison({ query, demo: true })
  for (const matchedActivities of [
    ['海を見たい'],
    ['自然'],
    [],
    [activities[0], activities[0]],
    activities[0],
  ]) {
    const bad = structuredClone(result)
    bad.spots[0].matchedActivities = matchedActivities
    await expect(parseWebSearchResult(bad, query)).rejects.toThrow()
  }
  for (const spot of result.spots) delete spot.matchedActivities
  const parsed = await parseWebSearchResult(result, query)
  expect(parsed.spots).toHaveLength(10)
  expect(parsed.spots.every((spot) => spot.matchedActivities === undefined)).toBe(true)
})
