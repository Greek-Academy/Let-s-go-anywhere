import { expect, test } from '@playwright/test'
import {
  listSearchTokens,
  matchesList,
  normalizeListSearch,
} from '../src/firebase/publicLists/model'

test('list search supports one Japanese character, middle substrings, tags and normalized width/case', () => {
  const list = {
    title: '夏に行きたいリスト',
    tags: '雨の日、日帰り ＣＡＦＥ',
    authorName: '非検索対象',
    area: '京都',
    description: '秘密のテーマ',
  }
  for (const q of ['夏', '行きたい', '雨', '雨の日', '日帰り', 'cafe']) {
    expect(matchesList(list, q)).toBe(true)
    expect(listSearchTokens(list.title, list.tags)).toContain(
      Array.from(normalizeListSearch(q)).slice(0, 3).join(''),
    )
  }
  for (const q of ['冬', '京都', '秘密のテーマ', '非検索対象', '雨の日 日帰り'])
    expect(matchesList(list, q)).toBe(false)
  expect(listSearchTokens('x'.repeat(60), 'y'.repeat(100)).length).toBeLessThanOrEqual(480)
})
test('places and lists share the search entrance without requiring Firebase for places', async ({
  page,
}) => {
  await page.goto('/#/saved')
  await page.getByRole('button', { name: '場所・リストを探す' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByLabel('場所の名前').fill('高尾山')
  await page.getByRole('dialog').getByRole('tab', { name: 'みんなのリスト' }).click()
  await expect(
    page.getByText('この確認用画面では公開リストに接続していません。', { exact: false }),
  ).toBeVisible()
  await page.getByRole('tab', { name: '場所', exact: true }).click()
  await expect(page.getByLabel('場所の名前')).toHaveValue('高尾山')
})
