import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { createInitialState, type AppState } from '../../src/state/model'
import { STORAGE_KEY } from '../../src/state/storage'
import type { PlaceLocation } from '../../src/domain/placeLocation'
import type { WebSpot } from '../../src/domain/webSearch'
import { webDestination } from '../../src/domain/visitedPlaces'

export const stamp = '2026-12-08T03:00:00.000Z'
export const spot = (n: number, name = `検証施設${n}`): WebSpot => ({
  id: `web_live_${n.toString(16).padStart(64, '0')}`,
  name,
  area: `東京都 検証区 ${n}番地`,
  summary: '通信モック用の施設です。',
  matchReason: '検証用。',
  sourceUrl: `https://example.com/places/${n}`,
  retrievedAt: stamp,
  verification: 'unconfirmed',
  mode: 'live',
  tags: [],
  recommendations: [
    { provider: 'gemini', sourceUrl: `https://example.com/places/${n}`, reason: '検証用。' },
  ],
})
export const position = (n: number, patch: Partial<PlaceLocation> = {}): PlaceLocation => ({
  provider: 'openstreetmap',
  sourceId: `node/${n}`,
  name: `検証施設${n}`,
  address: `日本 東京都 検証区 ${n}番地`,
  latitude: 35.71,
  longitude: 139.78 + n * 0.002,
  retrievedAt: stamp,
  confirmedAt: stamp,
  ...patch,
})
export function data() {
  const s = createInitialState()
  s.onboarded = true
  s.savedWebSpots = [spot(1), spot(2)]
  s.visitedPlaces = [1, 2, 3, 4].map((n) => ({
    ...webDestination(spot(n)),
    recordedAt: stamp,
    ...(n < 4 ? { rating: n === 1 ? (5 as const) : n === 2 ? (4 as const) : (1 as const) } : {}),
  }))
  s.placeLocations = [1, 2, 3, 4].map((n) => ({
    recordKey: `web_${spot(n).id}`,
    location: position(n),
  }))
  return s
}
export async function seed(page: Page, state: AppState) {
  await page.addInitScript(
    ({ key, state }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state))
    },
    { key: STORAGE_KEY, state },
  )
  await page.goto('/#/map')
}
export const stored = (page: Page): Promise<AppState> =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY)
export const target = (page: Page, name: string) =>
  page.getByRole('group', { name: '表示する場所' }).getByRole('button', { name, exact: true })
export async function count(page: Page, number: number) {
  await expect(page.locator('.saved-map-summary')).toContainText(`位置確認済み ${number}か所`)
  await expect
    .poll(() =>
      page
        .locator('.saved-map-pin, .saved-map-cluster')
        .evaluateAll((nodes) =>
          nodes.reduce((sum, el) => sum + Number((el as HTMLElement).dataset.placeCount), 0),
        ),
    )
    .toBe(number)
}
export async function selectFromList(page: Page, name: string) {
  await page.getByRole('button', { name: /^場所の一覧/ }).click()
  const row = page
    .getByRole('dialog')
    .locator('article')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
  await row.getByRole('button', { name: 'この場所を選ぶ' }).click()
  await expect(page.getByRole('article', { name: '選択した場所' })).toContainText(name)
}
