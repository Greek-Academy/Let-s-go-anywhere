import type { Page } from '@playwright/test'
import { expect, test } from './support/mapFixture'
import { spot } from './helpers/savedMap'
import { createInitialState, type AppState } from '../src/state/model'
import { STORAGE_KEY } from '../src/state/storage'

async function open(page: Page, path: string, initial: Partial<AppState> = createInitialState()) {
  await page.addInitScript(
    ({ key, data }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data))
    },
    { key: STORAGE_KEY, data: { ...initial, onboarded: true } },
  )
  await page.goto('/#' + path)
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('reflection drafts stay separate and hidden practice advice cannot enable a blank outing', async ({
  page,
}) => {
  await open(page, '/reflection')
  const practice = button(page, '練習の振り返り')
  const outing = button(page, 'お出かけの振り返り')
  const save = button(page, '振り返りを保存')
  const advice = page.getByPlaceholder('練習中に教わったこと')
  const note = page.getByLabel('思ったこと・学んだこと')
  await practice.click()
  await advice.fill('駐車場での確認')
  await outing.click()
  await expect(save).toBeDisabled()
  await note.fill('   ')
  await expect(save).toBeDisabled()
  await note.fill('公園に行った')
  await practice.click()
  await expect(advice).toHaveValue('駐車場での確認')
  await expect(note).toHaveValue('')
  await save.click()
  await expect(advice).toHaveValue('')
  await outing.click()
  await expect(note).toHaveValue('公園に行った')
  await save.click()
  await expect(note).toHaveValue('')
  await page.reload()
  const entries = page.locator('.reflection-card')
  await expect(entries).toHaveCount(2)
  await expect(entries.first()).toContainText('公園に行った')
  await expect(entries.first()).not.toContainText('駐車場での確認')
  await expect(entries.last()).toContainText('駐車場での確認')
})

async function searchArea(page: Page, area: string) {
  await page.getByLabel('駅名・地域から車を探す', { exact: true }).fill(area)
  await button(page, '地域を検索').click()
  await expect(page.locator('.real-map-heading')).toContainText(area)
}

test('a rental branch opens a search around that branch and leaves the departure intact', async ({
  page,
}) => {
  const initial = createInitialState()
  initial.discover.region = 'station'
  initial.discover.stationId = '100201'
  initial.realMap.mode = 'list'
  initial.carSearch = { area: '大阪駅', type: 'カーシェア', provider: 'times' }
  await open(page, '/cars', initial)
  await searchArea(page, '京都駅')
  const nissan = page.locator('.real-station-main').filter({ hasText: '新幹線京都駅前店' })
  await nissan.click()
  await button(page, '外部の検索で事業者を探す').click()
  const query = page.getByLabel('探す駅・地域', { exact: true })
  await expect(query).toHaveValue(/京都府 京都駅周辺 .*新幹線京都駅前店/)
  await expect(button(page, 'レンタカー')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('事業者', { exact: true })).toHaveValue('')
  await button(page, '外部地図で車を探す').click()
  const link = page.getByRole('link', { name: 'Googleマップで検索する', exact: true })
  await expect(link).toBeVisible()
  const href = await link.getAttribute('href')
  expect(new URL(href!).searchParams.get('query')).toBe((await query.inputValue()) + ' レンタカー')
  await button(page, 'アプリに戻る').click()
  await page.getByRole('button', { name: /出発エリアを使う/ }).click()
  await expect(query).toHaveValue('東京都 東京駅周辺')
  await button(page, '戻る').click()
  await expect(page.getByRole('heading', { name: /新幹線京都駅前店/ })).toBeVisible()
  await button(page, '戻る').click()
  await expect(nissan).toBeVisible()
  expect(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).carSearch, STORAGE_KEY),
  ).toEqual(initial.carSearch)
})

test('removing an incompatible provider keeps the station and the selected vehicle type', async ({
  page,
}) => {
  const initial = createInitialState()
  initial.realMap.mode = 'list'
  await open(page, '/cars', initial)
  await searchArea(page, '京都駅')
  await button(page, '車の事業者フィルター').click()
  await page.getByRole('checkbox', { name: 'トヨタレンタカー', exact: true }).check()
  await button(page, 'この条件で表示').click()
  await searchArea(page, '池袋駅')
  await button(page, 'カーシェア').click()
  await expect(page.locator('.real-map-heading')).toContainText('0件')
  await expect(page.locator('.real-active-providers')).toContainText('トヨタレンタカー')
  await button(page, '池袋駅のまま事業者指定を外す').click()
  await expect(page.locator('.real-map-heading')).toContainText('池袋駅周辺（東京都） · 9件')
  await expect(button(page, 'カーシェア')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.real-station-main')).toHaveCount(9)
})

test('place notes survive a reload, clearing one note preserves the others and the original common memo', async ({
  page,
}) => {
  const { placeNotes: _, ...legacy } = createInitialState()
  const park = spot(1, '国営昭和記念公園')
  const airport = spot(2, '羽田空港')
  legacy.savedWebSpots = [park, airport]
  legacy.memo.questions = '以前の共通メモ'
  await open(page, '/web-spots/' + park.id, legacy)
  const memo = page.getByRole('textbox', { name: '自分用メモ', exact: true })
  const select = page.getByRole('combobox', { name: 'メモを選ぶ' })
  const edit = button(page, 'あとで確認することをメモ')
  await edit.click()
  await expect(memo).toHaveValue('')
  await memo.fill('駐車場の場所')
  await button(page, park.name + 'に戻る').click()
  await page.goto('/#/web-spots/' + airport.id)
  await edit.click()
  await expect(memo).toHaveValue('')
  await memo.fill('出発時刻')
  await button(page, airport.name + 'に戻る').click()
  await page.reload()
  await page.goto('/#/web-spots/' + park.id)
  await edit.click()
  await expect(memo).toHaveValue('駐車場の場所')
  await select.selectOption({ label: '共通メモ' })
  await expect(memo).toHaveValue('以前の共通メモ')
  await select.selectOption({ label: park.name })
  await memo.fill('')
  await button(page, park.name + 'に戻る').click()
  await page.goto('/#/profile/notes')
  await expect(memo).toHaveValue('以前の共通メモ')
  await expect(select.locator('option')).toHaveText(['共通メモ', airport.name])
  await select.selectOption({ label: airport.name })
  await expect(memo).toHaveValue('出発時刻')
})

test('the knowledge check resumes at the first unanswered question and preserves prior answers for review', async ({
  page,
}) => {
  await open(page, '/check')
  await button(page, '知識チェックをはじめる').click()
  const first = page.locator('.quiz-options button').first()
  await first.click()
  await button(page, '次の問題へ').click()
  await button(page, '戻る').click()
  await button(page, '戻る').click()
  await button(page, '第2問から再開').click()
  await expect(page).toHaveURL(/#\/quiz\/1$/)
  await button(page, '未回答のまま次へ').click()
  await page.goto('/#/check')
  await expect(button(page, '第2問から再開')).toBeVisible()
  await button(page, '最初から見直す').click()
  await expect(page).toHaveURL(/#\/quiz\/0$/)
  await expect(first).toHaveAttribute('aria-pressed', 'true')
})
