import type { Page } from '@playwright/test'
import { expect, test } from './support/mapFixture'
import { moveSavedPlace } from '../src/domain/moveSavedPlace'
import { webDestination, MAX_VISITED_PLACES } from '../src/domain/visitedPlaces'
import { createInitialState, type AppState } from '../src/state/model'
import { decodeStoredState, STORAGE_KEY } from '../src/state/storage'
import { data, spot, stamp, stored } from './helpers/savedMap'

async function start(page: Page, state: AppState, path = '/saved') {
  await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: '{}' }))
  await page.addInitScript(
    ({ key, state }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state))
    },
    { key: STORAGE_KEY, state },
  )
  await page.goto('/#' + path)
}

test('optional profile setup keeps the selected hobbies, survives reload and stays editable', async ({
  page,
}) => {
  const state = createInitialState()
  state.profile.interests = ['自然']
  await start(page, state, '/onboarding/1')
  const open = page.getByRole('button', { name: '名前とアイコン（任意）' })
  await expect(open).toBeInViewport()
  await open.click()
  const setup = page.getByRole('dialog', { name: '名前とアイコン' })
  await setup.getByRole('textbox', { name: /呼ばれたい名前/ }).fill('  さくら  ')
  await setup.getByRole('radio', { name: '山', exact: true }).check()
  await setup.getByRole('button', { name: '設定して戻る' }).click()
  await expect(open.locator('[data-avatar]')).toHaveAttribute('data-avatar', 'mountain')
  await page.reload()
  await expect(open.locator('[data-avatar]')).toHaveAttribute('data-avatar', 'mountain')
  expect((await stored(page)).profile).toMatchObject({
    name: 'さくら',
    avatar: 'mountain',
    interests: ['自然'],
  })
  await page.goto('/#/saved')
  const header = page.getByRole('button', { name: 'マイページを開く' })
  await expect(header).toHaveAttribute('data-avatar', 'mountain')
  await header.click()
  await expect(page.getByRole('heading', { name: 'さくらさん' })).toBeVisible()
  await expect(page.locator('.profile-hero')).toContainText('エリア未設定')
  await page.getByRole('button', { name: '名前とアイコンを編集' }).click()
  await expect(page.getByRole('radio', { name: '山', exact: true })).toBeChecked()
  await page.getByRole('radio', { name: 'コーヒー' }).check()
  await page.getByRole('textbox', { name: /呼ばれたい名前/ }).fill('')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'ゲストさん' })).toBeVisible()
  await expect(page.locator('.profile-avatar')).toHaveAttribute('data-avatar', 'coffee')
  await page.getByRole('button', { name: '戻る', exact: true }).click()
  await expect(page).toHaveURL(/#\/saved$/)
  await expect(header).toHaveAttribute('data-avatar', 'coffee')
})

test('the previous departure is a display fallback and a saved profile area takes priority', async ({
  page,
}) => {
  const state = createInitialState()
  await start(page, state, '/onboarding/1')
  await page.getByRole('button', { name: '駅を選んで探す', exact: true }).click()
  await page.getByRole('combobox', { name: '出発する駅', exact: true }).fill('しぶや')
  await page.getByRole('option').filter({ hasText: '渋谷駅（東京都）' }).first().click()
  await page.getByRole('button', { name: 'この駅から探す', exact: true }).click()
  await expect.poll(async () => (await stored(page)).discover.stationId).toBe('1130205')
  await page.goto('/#/profile')
  const area = page.locator('.profile-hero p')
  await expect(area).toHaveText('前回の出発駅：渋谷駅')
  expect((await stored(page)).profile).toEqual(state.profile)
  await page.getByRole('button', { name: 'プロフィール・出発エリア' }).click()
  const station = page.getByRole('combobox', { name: '出発する最寄駅' })
  await expect(station).toHaveValue('')
  await station.fill('きょうと')
  await page.getByRole('option').filter({ hasText: '京都駅（京都府）' }).first().click()
  await page.getByRole('button', { name: '変更を保存' }).click()
  await expect(area).toHaveText('京都府 京都駅周辺')
  await page.reload()
  await expect(area).toHaveText('京都府 京都駅周辺')
  expect((await stored(page)).discover.stationId).toBe('1130205')
})

test('old profiles load without an avatar and arbitrary image URLs are rejected', () => {
  const state = createInitialState()
  expect(decodeStoredState(JSON.stringify(state)).problem).toBeNull()
  const profile = { ...state.profile, avatar: 'https://example.com/avatar' }
  expect(decodeStoredState(JSON.stringify({ ...state, profile })).problem).toBe('invalid')
})

test('moving a saved Web spot keeps its pin and categories, undo restores only that item', async ({
  page,
}) => {
  const state = data()
  state.visitedPlaces.shift()
  state.savedWebSpots[0].manualCategories = { values: ['自然'], updatedAt: stamp }
  await start(page, state)
  const card = page.locator('.saved-web-spot').filter({ hasText: '検証施設1' })
  const move = card.getByRole('button', { name: '行ったところへ移動' })
  await move.click()
  await expect(card).toHaveCount(0)
  let saved = await stored(page)
  expect(saved.savedWebSpots).toHaveLength(1)
  expect(saved.visitedPlaces[0]).toMatchObject({
    id: spot(1).id,
    spot: { manualCategories: state.savedWebSpots[0].manualCategories },
  })
  expect(saved.placeLocations).toEqual(state.placeLocations)
  await page.getByRole('button', { name: '元に戻す' }).click()
  await expect(card).toBeVisible()
  saved = await stored(page)
  expect(saved.visitedPlaces).toEqual(state.visitedPlaces)
  expect(saved.savedWebSpots.map((s) => s.id)).toEqual(state.savedWebSpots.map((s) => s.id))
  await move.click()
  await page.getByRole('navigation').getByRole('button', { name: '行ったところ' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: '検証施設1の詳細を見る' })).toBeVisible()
})

test('an outing can be moved and restored with one tap on its saved card', async ({ page }) => {
  const state = createInitialState()
  state.onboarded = true
  state.savedEvents = ['fuji']
  await start(page, state)
  await page.getByRole('button', { name: '行ったところへ移動' }).click()
  await expect(page.getByRole('button', { name: '元に戻す' })).toBeVisible()
  expect((await stored(page)).visitedPlaces[0]).toMatchObject({ kind: 'outing', id: 'fuji' })
  expect((await stored(page)).savedEvents).toEqual([])
  await page.getByRole('button', { name: '元に戻す' }).click()
  await expect(page.getByRole('button', { name: '行ったところへ移動' })).toBeVisible()
  expect((await stored(page)).savedEvents).toEqual(['fuji'])
  expect((await stored(page)).visitedPlaces).toEqual([])
})

test('a full visit history blocks a new move, while an existing visit keeps its original rating and date', () => {
  const state = data()
  const moved = moveSavedPlace(state, webDestination(spot(1)), new Date().toISOString())!
  expect(moved.alreadyVisited).toBe(true)
  expect(moved.next.visitedPlaces).toEqual(state.visitedPlaces)
  expect(moved.undo(moved.next)).toEqual(state)
  state.visitedPlaces = Array.from({ length: MAX_VISITED_PLACES }, (_, i) => ({
    ...webDestination(spot(i + 3)),
    recordedAt: stamp,
  }))
  expect(moveSavedPlace(state, webDestination(spot(1)), stamp)).toBeNull()
  expect(state.savedWebSpots[0].id).toBe(spot(1).id)
})

test('a visit from a different search keeps its own ID and a later pin correction survives undo', () => {
  const state = data()
  const alias = { ...spot(1), id: spot(7).id }
  state.visitedPlaces[0] = { ...webDestination(alias), recordedAt: stamp, rating: 4 }
  const moved = moveSavedPlace(state, webDestination(spot(1)), new Date().toISOString())!
  const transferred = moved.next.placeLocations.find(
    (entry) => entry.recordKey === 'web_' + alias.id,
  )!
  expect(transferred.location).toEqual(state.placeLocations[0].location)
  expect(moved.undo(moved.next).placeLocations).toHaveLength(state.placeLocations.length)
  const corrected = { ...transferred.location, sourceId: 'node/99' }
  const current = {
    ...moved.next,
    placeLocations: moved.next.placeLocations.map((b) =>
      b === transferred ? { ...b, location: corrected } : b,
    ),
  }
  expect(moved.undo(current).placeLocations).toContainEqual({ ...transferred, location: corrected })
})

test('failed storage leaves the card and original record intact', async ({ page }) => {
  const state = data()
  state.visitedPlaces.shift()
  await start(page, state)
  const card = page.locator('.saved-web-spot').filter({ hasText: '検証施設1' })
  await expect(card).toBeVisible()
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('test failure')
    }
  })
  await card.getByRole('button', { name: '行ったところへ移動' }).click()
  await expect(page.locator('.toast')).toContainText('移動できませんでした')
  await expect(card).toBeVisible()
  expect((await stored(page)).savedWebSpots).toEqual(state.savedWebSpots)
  expect((await stored(page)).visitedPlaces).toEqual(state.visitedPlaces)
})
