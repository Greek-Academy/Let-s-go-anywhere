import { expect, test, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import { driveQuery, emptyDriveChoices } from '../../../src/domain/driveSearch'
import type { WebSearchResult } from '../../../src/domain/webSearch'
import { chooseStation } from '../../../tests/helpers/discovery'
// @ts-expect-error Node-only synthetic providers; never calls an external API.
import { runComparison } from '../../spot-comparison/providers.mjs'

const nature = '自然に包まれたい'
const cards = (page: Page) =>
  page.locator('.web-search-results > .comparison-results .web-spot-card')
const search = (page: Page) =>
  page.getByRole('button', { name: 'この出発地からドライブ先を探す', exact: true })

async function setup(page: Page, denied = false, failFirst = false) {
  const queries: WebSearchResult['query'][] = []
  await page.addInitScript(
    ({ initial, denied }) => {
      if (!localStorage.getItem('driveplus.mock.v1'))
        localStorage.setItem('driveplus.mock.v1', JSON.stringify(initial))
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: { query: async () => ({ state: 'granted' }) },
      })
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(success: (value: unknown) => void, error: (value: unknown) => void) {
            if (denied) return error({ code: 1 })
            success({
              timestamp: Date.now(),
              coords: { latitude: 35.690921, longitude: 139.700258, accuracy: 20 },
            })
          },
        },
      })
    },
    { initial: createInitialState(), denied },
  )
  await page.route('**/api/spot-search/comparison-status', (route) =>
    route.fulfill({
      json: {
        demo: true,
        configured: true,
        busy: false,
        token: 'a'.repeat(64),
        maxAttempts: null,
        attempts: [],
      },
    }),
  )
  await page.route('**/api/spot-search/compare', async (route) => {
    const query = route.request().postDataJSON() as WebSearchResult['query']
    queries.push(query)
    if (failFirst && queries.length === 1)
      return route.fulfill({ status: 503, json: { error: '検証用の通信失敗' } })
    const result = await runComparison({ query, demo: true })
    // Deliberately conflicting hobby/mood fixtures make stale hobby results visible.
    for (const [index, spot] of result.spots.entries()) {
      const moodSelected = spot.matchedActivities?.length
      const kind = spot.matchedActivities?.includes('星空を見たい')
        ? '気分の星空展望台'
        : '気分の森林公園'
      spot.name = `${moodSelected ? kind : '趣味のカフェ'}${index + 1}（架空）`
      spot.summary = moodSelected ? '自然の中で過ごす架空の公園です。' : '架空のカフェです。'
      spot.tags = moodSelected ? ['自然'] : ['カフェ']
    }
    await route.fulfill({ json: result })
  })
  await page.goto('/#/onboarding/1')
  await page.getByText('今日の気分も選ぶ（任意）', { exact: true }).click()
  return queries
}

async function settled(page: Page, mood: boolean, activities: readonly string[] = [nature]) {
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
  await expect(cards(page)).toHaveCount(10)
  await expect(cards(page).first()).toContainText(mood ? '気分の森林公園' : '趣味のカフェ')
  await expect(cards(page).locator('.web-spot-hobby')).toHaveCount(mood ? 0 : 10)
  await expect(page.locator('.drive-results-mood')).toHaveCount(0)
  if (mood) {
    await expect(cards(page).locator('.web-spot-mood')).toHaveCount(10)
    await expect(cards(page).first().locator('.web-spot-mood')).toHaveText([activities[0]])
    await expect(cards(page).nth(1).locator('.web-spot-mood')).toHaveText([
      activities[1] ?? activities[0],
    ])
  } else await expect(cards(page).locator('.web-spot-mood')).toHaveCount(0)
}

test.afterEach(async ({ page }, info) => {
  if (info.status === 'passed')
    await info.attach('趣味と気分の検索', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
})

test('a failed initial mood search stays on recovery and explicit retry keeps the mood', async ({
  page,
}) => {
  const queries = await setup(page, false, true)
  await page.getByRole('button', { name: 'グルメ', exact: true }).click()
  await page.getByRole('button', { name: nature, exact: true }).click()
  await page.getByRole('button', { name: '現在地から探す', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/#\/search\/journey$/)
  expect(queries).toHaveLength(1)
  await page.getByRole('button', { name: '同じ条件でもう一度探す', exact: true }).click()
  await settled(page, true)
  expect(queries).toHaveLength(2)
  expect(queries[1].drive).toEqual(queries[0].drive)
  expect(queries[1].drive).toEqual(
    driveQuery('conditions', { ...emptyDriveChoices(), activities: [nature] }),
  )
})

test('hobbies alone work initially; selecting and clearing a conflicting mood changes the next search only', async ({
  page,
}) => {
  const queries = await setup(page)
  await page.getByRole('button', { name: 'グルメ', exact: true }).click()
  await expect(page.getByRole('group', { name: '今日の気分 任意・6つまで' })).toBeVisible()
  expect(queries).toHaveLength(0)
  await page.getByRole('button', { name: '現在地から探す', exact: true }).click()
  await settled(page, false)
  expect(queries).toHaveLength(1)
  expect(queries[0].drive).toEqual(driveQuery('default', undefined, ['グルメ']))

  await page.getByRole('button', { name: '趣味・気分を編集' }).click()
  await page.getByRole('button', { name: '気分を変更する', exact: true }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: nature, exact: true }).click()
  await sheet.getByRole('button', { name: '星空を見たい', exact: true }).click()
  await expect(sheet.getByRole('button', { name: nature, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await sheet.getByRole('button', { name: 'この気分にする', exact: true }).click()
  expect(queries).toHaveLength(1)
  await expect(cards(page).first()).toContainText('趣味のカフェ')
  await expect(page.locator('.drive-results-mood')).toHaveCount(0)
  await expect(cards(page).locator('.web-spot-mood')).toHaveCount(0)
  await search(page).click()
  await settled(page, true, [nature, '星空を見たい'])
  expect(queries).toHaveLength(2)
  expect(queries[1].drive).toEqual(
    driveQuery('conditions', { ...emptyDriveChoices(), activities: [nature, '星空を見たい'] }),
  )
  await expect(page.locator('.drive-active-choices')).toContainText(nature)

  await page.getByRole('button', { name: '趣味・気分を編集' }).click()
  await page.getByRole('button', { name: '気分を解除', exact: true }).click()
  expect(queries).toHaveLength(2)
  await settled(page, true, [nature, '星空を見たい'])
  await expect(page.getByRole('region', { name: 'おすすめに使う気分' })).toContainText(
    '気分は未選択・趣味から検索',
  )
  await search(page).click()
  await settled(page, false)
  expect(queries).toHaveLength(3)
  expect(queries[2].drive).toEqual(queries[0].drive)
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('driveplus.mock.v1')!))
  expect(stored.profile.interests).toEqual(['グルメ'])
  expect(stored.driveChoices.activities).toEqual([])
})

for (const denied of [false, true]) {
  test(`the first search prioritizes a persisted mood with ${denied ? 'station fallback' : 'GPS'} and restores hobbies after clearing`, async ({
    page,
  }, info) => {
    const queries = await setup(page, denied)
    await page.getByRole('button', { name: 'グルメ', exact: true }).click()
    await page.getByRole('button', { name: nature, exact: true }).click()
    await expect(page.getByText('1個の気分を選択中・気分を優先', { exact: true })).toBeVisible()
    await info.attach('初回から任意の気分を選択', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })
    await page.reload()
    await expect(page.getByRole('button', { name: nature, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('button', { name: 'グルメ', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(queries).toHaveLength(0)
    await page.getByRole('button', { name: '現在地から探す', exact: true }).click()
    if (denied) {
      await page.getByRole('button', { name: '駅を選んで探す', exact: true }).click()
      await chooseStation(page, '出発する駅', '新宿', '新宿駅')
      await page.getByRole('button', { name: 'この駅から探す', exact: true }).click()
    }
    await settled(page, true)
    expect(queries).toHaveLength(1)
    expect(queries[0].drive).toEqual(
      driveQuery('conditions', { ...emptyDriveChoices(), activities: [nature] }),
    )
    if (denied) expect(queries[0].stationId).toBe('1130208')
    else expect(queries[0].location).toEqual({ lat: 35.691, lng: 139.7 })

    // Unselecting the last chip also restores hobby search, without clearing the profile.
    await page.getByRole('button', { name: '趣味・気分を編集' }).click()
    await page.getByRole('button', { name: '気分を変更する', exact: true }).click()
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('button', { name: nature, exact: true }).click()
    await sheet.getByRole('button', { name: 'この気分にする', exact: true }).click()
    await search(page).click()
    await settled(page, false)
    expect(queries).toHaveLength(2)
    expect(queries[1].drive).toEqual(driveQuery('default', undefined, ['グルメ']))
    expect(
      await page.locator('#app-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true)
  })
}
