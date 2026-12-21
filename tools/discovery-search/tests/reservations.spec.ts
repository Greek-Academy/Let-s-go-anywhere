import { test, expect, type Page } from '@playwright/test'
import { createInitialState } from '../../../src/state/model'
import { decodeStoredState } from '../../../src/state/storage'
import { driveQuery, driveTheme, withoutDriveTravel } from '../../../src/domain/driveSearch'
import type { WebSearchResult } from '../../../src/domain/webSearch'
import { parseWebSearchResult } from '../../../src/domain/webSearch'
// @ts-expect-error Offline provider fixture; no external API calls.
import { runComparison } from '../../spot-comparison/providers.mjs'

const drive = driveQuery('default', undefined, ['自然'])
const query = { stationId: '1130208', region: '東京都 新宿駅周辺', theme: driveTheme(drive), drive }
const stamp = '2026-12-07T03:00:00Z'
async function fixture(q: WebSearchResult['query'] = query) {
  const result = await runComparison({ query: q, demo: true, now: new Date(stamp) })
  result.spots = result.spots.slice(0, 5)
  for (const [i, spot] of result.spots.entries()) {
    spot.name = `${q.purpose === 'preferences' ? 'おすすめ' : ''}予約表示サンプル${i + 1}`
    spot.tags = i < 2 ? ['カフェ'] : ['自然']
    if (spot.likedFor) spot.likedFor = spot.tags
    if (i === 4) spot.summary = '予約が必要な施設です。'
    if (i < 3 || i === 4)
      spot.reservation = {
        requirement: i === 1 ? 'conditional' : 'required',
        evidence:
          i === 4
            ? `${spot.name}は予約制ではございません。`
            : i === 1
              ? `${spot.name}の土曜日の制作体験は要予約です。展示のみの見学は予約不要です。`
              : `${spot.name}は日時指定の完全予約制です。`,
        sourceUrl: i === 2 ? 'javascript:alert(1)' : spot.sourceUrl,
        checkedAt: '2026-12-07',
      }
  }
  return result
}

async function enter(page: Page) {
  const state = createInitialState()
  state.onboarded = true
  state.profile.interests = ['自然']
  state.discover.region = 'station'
  state.discover.stationId = query.stationId
  const history = (await parseWebSearchResult(await fixture(), query)).spots[0]
  state.savedWebSpots = [
    {
      ...withoutDriveTravel(history),
      id: `web_sample_${'f'.repeat(64)}`,
      name: '好み履歴サンプル',
      tags: ['カフェ', '自然'],
      reservation: undefined,
    },
  ]
  await page.addInitScript((s) => {
    if (!localStorage.getItem('driveplus.mock.v1'))
      localStorage.setItem('driveplus.mock.v1', JSON.stringify(s))
  }, state)
  await page.route('**/api/spot-search/compare', async (route) => {
    await route.fulfill({ json: await fixture(route.request().postDataJSON()) })
  })
  await page.goto('/#/discover')
  await page.getByRole('button', { name: 'この出発地からドライブ先を探す', exact: true }).click()
  await expect(page.locator('.web-search-results')).toHaveAttribute('aria-busy', 'false')
}

for (const tab of ['通常検索', 'あなたへのおすすめ']) {
  test(`${tab}から予約の対象・出典を確認し、不明な候補は断定しない。保存・訪問後の再読込でも保持`, async ({
    page,
  }, info) => {
    const prefix = `${tab === 'あなたへのおすすめ' ? 'おすすめ' : ''}予約表示サンプル`
    let routeCalls = 0
    page.on('request', (request) => {
      if (request.url().endsWith('/api/spot-search/routes')) routeCalls++
    })
    await enter(page)
    await page.getByRole('tab', { name: tab, exact: true }).click()
    for (let i = 1; i <= 5; i++) {
      await page.getByRole('button', { name: `${prefix}${i}の詳細を見る`, exact: true }).click()
      const section = page.getByRole('region', { name: '予約について' })
      await expect(section).toBeVisible()
      if (i <= 2) {
        await expect(section.getByRole('heading')).toHaveText(
          i === 1 ? '予約が必要' : '予約が必要（条件あり）',
        )
        await expect(section).toContainText('取得日：2026-12-07')
        const link = section.getByRole('link', { name: '予約条件の出典を確認' })
        await expect(link).toHaveAttribute('href', /^https:\/\//)
        await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
        if (i === 1) {
          const routes = page.getByRole('region', { name: '車のルート比較' })
          await expect(routes).toBeVisible()
          expect(routeCalls).toBe(0)
          await routes.getByRole('button', { name: 'ルートと交通情報を取得' }).click()
          await expect(routes.getByRole('listitem')).toHaveCount(3)
          await expect(section.getByRole('heading')).toHaveText('予約が必要')
          expect(routeCalls).toBe(1)
          await page.getByRole('button', { name: '行きたいに保存', exact: true }).first().click()
          await page.getByRole('button', { name: '行ったところに追加', exact: true }).click()
        } else {
          await expect(section).toContainText('土曜日の制作体験は要予約')
          await expect(section).toContainText('展示のみの見学は予約不要')
          await page.setViewportSize({ width: 320, height: 740 })
          expect(await section.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
          await info.attach('条件付き予約の詳細（架空の検証データ）', {
            body: await page.screenshot(),
            contentType: 'image/png',
          })
        }
      } else {
        await expect(section.getByRole('heading')).toHaveText('予約の要否は未確認')
        await expect(section.getByRole('link')).toHaveCount(0)
        await expect(section).not.toContainText('予約不要')
        if (i === 5) await expect(page.locator('.body-copy').first()).not.toContainText('予約')
      }
      await page.getByRole('button', { name: '戻る', exact: true }).click()
    }
    for (const destination of ['行きたい', '行ったところ']) {
      await page
        .getByRole('navigation')
        .getByRole('button', { name: destination, exact: true })
        .click()
      await page.reload()
      if (destination === '行きたい')
        await page
          .locator('.saved-web-spot')
          .filter({ hasText: `${prefix}1` })
          .getByRole('button')
          .first()
          .click()
      else await page.getByRole('button', { name: `${prefix}1の詳細を見る`, exact: true }).click()
      await expect(
        page.getByRole('region', { name: '予約について' }).getByRole('heading'),
      ).toHaveText('予約が必要')
    }
    const state = decodeStoredState(
      await page.evaluate(() => localStorage.getItem('driveplus.mock.v1')),
    )
    expect(state.problem).toBeNull()
    expect(
      state.state.savedWebSpots.find((s) => s.name === `${prefix}1`)?.reservation?.requirement,
    ).toBe('required')
  })
}
