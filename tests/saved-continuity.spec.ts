import { test, expect } from './support/mapFixture'
import { data, seed, spot, stored, stamp } from './helpers/savedMap'

test('removing a visit explains its rating and can keep an unsaved place with its confirmed position', async ({
  page,
}) => {
  const state = data()
  state.savedWebSpots = [spot(1)]
  await seed(page, state)
  await page.goto('/#/visited')
  const dialog = page.getByRole('dialog')
  const keep = dialog.getByRole('checkbox', { name: '行きたいに残す' })
  await page.getByRole('button', { name: '検証施設2の訪問記録を削除' }).click()
  await expect(dialog).toContainText('訪問記録と星4の評価を削除します')
  await expect(dialog).toContainText('「行きたい」に保存していません')
  await expect(dialog).not.toContainText('保存は残ります')
  await keep.check()
  await dialog.getByRole('button', { name: '行きたいに残して訪問記録を削除' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: '検証施設1の訪問記録を削除' }).click()
  await expect(dialog).toContainText('「行きたい」の保存は残ります')
  await expect(keep).toHaveCount(0)
  await dialog.getByRole('button', { name: '訪問記録を削除', exact: true }).click()
  await expect.poll(async () => (await stored(page)).visitedPlaces.length).toBe(2)
  await page.reload()
  await expect(page.locator('.visited-list strong')).toHaveText(['検証施設3', '検証施設4'])
  const after = await stored(page)
  expect(after.savedWebSpots).toEqual([spot(1), spot(2)])
  expect(after.placeLocations).toEqual(state.placeLocations)
})

test('a retired outing does not offer an unavailable save; cancel preserves it', async ({
  page,
}) => {
  const state = data()
  state.visitedPlaces = [
    {
      kind: 'outing',
      id: 'retired-place',
      title: '以前のお出かけ',
      area: '神奈川県',
      recordedAt: stamp,
    },
  ]
  await seed(page, state)
  await page.goto('/#/visited')
  await page.getByRole('button', { name: '以前のお出かけの訪問記録を削除' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('掲載終了のため')
  await expect(dialog).not.toContainText('評価')
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'キャンセル' }).click()
  expect((await stored(page)).visitedPlaces).toEqual(state.visitedPlaces)
})

test('wishlist restores filter, sort order and scroll after opening each matching detail', async ({
  page,
}) => {
  // Measure the scroll offset independently of the 4px entry animation.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const state = data()
  state.savedWebSpots = Array.from({ length: 8 }, (_, i) =>
    spot(i + 1, i === 2 || i === 6 ? '喫茶' + i : '別の候補' + i),
  )
  state.visitedPlaces = []
  state.placeLocations = []
  await seed(page, state)
  await page.goto('/#/saved')
  const query = page.getByRole('searchbox', { name: '保存した場所を絞り込む' })
  const sort = page.getByRole('combobox', { name: '種類ごとの並び順' })
  await query.fill('喫茶')
  await sort.selectOption('oldest')
  const names = page.locator('.saved-web-spot .saved-outing strong')
  const scroll = page.locator('#app-scroll')
  await expect(names).toHaveText(['喫茶2', '喫茶6'])
  for (const index of [2, 6]) {
    const detail = page.locator('[data-focus-key="saved-web:' + spot(index + 1).id + '"]')
    await detail.focus()
    const offset = await scroll.evaluate((el) => el.scrollTop)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: '喫茶' + index, exact: true })).toBeVisible()
    await page.getByText('行きたいに戻る', { exact: true }).click()
    await expect(detail).toBeFocused()
    await expect(query).toHaveValue('喫茶')
    await expect(sort).toHaveValue('oldest')
    await expect(names).toHaveText(['喫茶2', '喫茶6'])
    await expect
      .poll(async () => Math.abs(offset - (await scroll.evaluate((el) => el.scrollTop))))
      .toBeLessThan(2)
  }
  await page.getByRole('button', { name: '絞り込みを解除' }).click()
  await expect(names).toHaveCount(8)
  await expect(query).toHaveValue('')
})

test('a map without confirmed pins explains the count and offers the first place above the map', async ({
  page,
}) => {
  const state = data()
  state.savedWebSpots = Array.from({ length: 8 }, (_, i) => spot(i + 1))
  state.visitedPlaces = []
  state.placeLocations = []
  await seed(page, state)
  const intro = page.getByRole('region', { name: '地図にピンを表示するには' })
  await expect(intro).toContainText('保存した8件は、位置を確認すると地図にピンが表示されます。')
  const open = intro.getByRole('button', { name: '最初の1件を確認する' })
  await expect(open).toBeInViewport()
  await open.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('位置未確認 8件')
  await expect(dialog.getByRole('button', { name: '位置を確認する' })).toHaveCount(8)
})

test('wishlist actions stay above a long list and saved links identify the source and device scope', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const state = data()
  state.links = [
    {
      id: 'shared-link',
      source: 'Web',
      savedFrom: '共有リスト',
      url: 'https://example.com/shared',
      title: '共有の場所',
      addedAt: stamp,
    },
    {
      id: 'public-link',
      source: 'Web',
      savedFrom: 'みんなのリスト',
      url: 'https://example.com/public',
      title: 'みんなの候補',
      addedAt: stamp,
    },
    {
      id: 'sns-link',
      source: 'Instagram',
      url: 'https://www.instagram.com/p/example/',
      title: 'SNSの候補',
      addedAt: stamp,
    },
  ]
  await seed(page, state)
  await page.goto('/#/saved')
  const actions = page.getByRole('group', { name: '追加とリスト' })
  await expect(actions.getByRole('button', { name: '友だちと計画する' })).toBeInViewport()
  await expect(actions.getByRole('button', { name: '場所・リストを探す' })).toBeInViewport()
  await expect(page.getByRole('heading', { name: '保存したリンク' })).toBeVisible()
  const links = page.locator('.saved-link')
  for (const source of ['共有リスト', 'みんなのリスト', 'Instagram']) {
    await expect(links.filter({ hasText: source + 'から追加' })).toContainText(
      'リンクとしてこの端末に保存・同期対象外',
    )
  }
  expect(
    await page.locator('.phone-screen').evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true)
})

test('two saved car stations with the same name show distinct fixed landmarks without using GPS', async ({
  page,
}) => {
  const state = data()
  state.savedStations = ['osm-node-2130327182', 'osm-node-4079530809']
  await seed(page, state)
  await page.goto('/#/saved?type=cars')
  const rows = page.locator('.real-station-main')
  await expect(rows.locator('strong')).toHaveText(['ニッポンレンタカー', 'ニッポンレンタカー'])
  const landmarks = rows.locator('small').filter({ hasText: '駅（東京都）から直線約' })
  await expect(landmarks).toHaveCount(2)
  const labels = await landmarks.allInnerTexts()
  expect(new Set(labels).size).toBe(2)
  const externalMaps = page.getByRole('button', { name: /の位置を外部地図で確認$/ })
  const destinations = new Set<string>()
  for (const [index, label] of labels.entries()) {
    await externalMaps.nth(index).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(label)
    const href = await dialog
      .getByRole('link', { name: '地図で公開データの位置を確認', exact: true })
      .getAttribute('href')
    expect(href).toMatch(/^https:\/\/www\.google\.com\/maps\/search\//)
    destinations.add(new URL(href!).searchParams.get('query')!)
    await dialog.getByRole('button', { name: 'アプリに戻る' }).click()
  }
  expect(destinations.size).toBe(2)
  await rows.first().click()
  await expect(page.getByText(labels[0], { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: '外部地図で位置を確認' })).toBeVisible()
  expect((await stored(page)).savedStations).toEqual(state.savedStations)
})
