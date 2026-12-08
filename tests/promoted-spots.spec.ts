import { expect, test } from '@playwright/test'
import {
  decodePromotedSpotInput,
  emptyPromotedSpot,
  excludePromotedDuplicates,
  matchingPromotedSpots,
  promotedDistanceBand,
  promotedHiddenId,
  promotedIsActive,
  promotedSpotCandidate,
} from '../src/domain/promotedSpots'
import { hiddenSpotRecord, sameHiddenSpot } from '../src/domain/hiddenSpots'
import type { PromotedSpot } from '../src/domain/promotedSpots'
import type { WebSpot } from '../src/domain/webSearch'
import { driveActivities, driveQuery, emptyDriveChoices } from '../src/domain/driveSearch'
import type { DriveChoices } from '../src/domain/driveSearch'
import { railStations } from '../src/domain/railStations'

const today = '2026-12-06'
const spot: PromotedSpot = {
  ...emptyPromotedSpot(),
  id: 'a'.repeat(20),
  name: '湖畔の新しい施設',
  area: '滋賀県 大津市',
  address: '滋賀県大津市のサンプル所在地',
  lat: 35.45,
  lng: 135,
  summary: '新しい施設の紹介。',
  officialUrl: 'https://example.com/lake',
  published: true,
  targetActivities: ['おいしいものを食べたい', 'カフェでゆっくりしたい'],
  revision: 1,
  updatedAt: `${today}T00:00:00Z`,
}
const center = { lat: 35, lng: 135 }
const query = (
  duration: DriveChoices['duration'] = '1〜2時間',
  activities: DriveChoices['activities'] = ['カフェでゆっくりしたい'],
) => driveQuery('conditions', { ...emptyDriveChoices(), duration, activities })
const match = (
  spots = [spot],
  duration: DriveChoices['duration'] = '1〜2時間',
  hidden: string[] = [],
) => matchingPromotedSpots(spots, center, query(duration), today, hidden)

test('registered and ordinary live listings share reversible hidden identity without hiding other branches or samples', () => {
  const registered = hiddenSpotRecord(promotedSpotCandidate(spot))
  expect(
    sameHiddenSpot(
      registered,
      hiddenSpotRecord({
        name: spot.name,
        area: spot.area,
        sourceUrl: 'https://example.com/another-source',
        mode: 'live',
      }),
    ),
  ).toBe(true)
  expect(sameHiddenSpot(registered, { ...registered, area: '京都府 京都市' })).toBe(false)
  expect(sameHiddenSpot(registered, { ...registered, mode: 'sample' })).toBe(false)
})

test('only submitted mood searches match at least one explicitly targeted activity', () => {
  for (const drive of [
    undefined,
    driveQuery('default'),
    driveQuery('free'),
    query('1〜2時間', []),
    query('1〜2時間', ['温泉でくつろぎたい']),
  ])
    expect(matchingPromotedSpots([spot], center, drive, today, [])).toEqual([])
  for (const activities of [
    ['カフェでゆっくりしたい'],
    ['おいしいものを食べたい'],
    ['温泉でくつろぎたい', 'カフェでゆっくりしたい'],
  ] satisfies DriveChoices['activities'][])
    expect(
      matchingPromotedSpots([spot], center, query('1〜2時間', activities), today, []),
    ).toHaveLength(1)
  expect(match([{ ...spot, targetActivities: [] }])).toEqual([])
})

test('distance bands honor lower and upper bounds and recompute for a different origin', () => {
  expect(promotedDistanceBand('1〜5時間')).toEqual([0, 150])
  expect(promotedDistanceBand('1時間以内')).toEqual([0, 30])
  expect(match()).toHaveLength(1)
  expect(match(undefined, '1時間以内')).toHaveLength(0)
  expect(match(undefined, '2〜3時間')).toHaveLength(0)
  expect(matchingPromotedSpots([spot], spot, query('1時間以内'), today, [])).toHaveLength(1)
  expect(
    matchingPromotedSpots([spot], { lat: 43, lng: 141 }, query('1〜5時間'), today, []),
  ).toHaveLength(0)
  expect(matchingPromotedSpots([spot], null, query('1〜5時間'), today, [])).toHaveLength(0)
  expect(match([{ ...spot, lat: 36.5 }])).toHaveLength(0)
})

test('the default includes a nearby cafe from Omihachiman while explicit time bands still apply', () => {
  const cafe = { ...spot, lat: 35.1488952, lng: 136.0913848 }
  const origin = railStations.find((station) => station.name === '近江八幡')!
  const matches = matchingPromotedSpots([cafe], origin, query('1〜5時間'), today, [])
  expect(matches).toHaveLength(1)
  expect(matches[0].distanceKm).toBeLessThan(5)
  expect(matchingPromotedSpots([cafe], origin, query('1時間以内'), today, [])).toHaveLength(1)
  for (const duration of ['1〜2時間', '2〜3時間', '3〜5時間'] as const)
    expect(matchingPromotedSpots([cafe], origin, query(duration), today, [])).toHaveLength(0)
  expect(
    matchingPromotedSpots([cafe], origin, query('1〜5時間', ['温泉でくつろぎたい']), today, []),
  ).toHaveLength(0)
  expect(
    matchingPromotedSpots([cafe], origin, query('1〜5時間'), today, [promotedHiddenId(cafe.id)]),
  ).toHaveLength(0)
  expect(
    matchingPromotedSpots([{ ...cafe, published: false }], origin, query('1〜5時間'), today, []),
  ).toHaveLength(0)
})

test('publication, inclusive Japan dates and hidden preference take precedence; sorted without duplicates', () => {
  expect(promotedIsActive({ ...spot, startsOn: today, endsOn: today }, today)).toBe(true)
  for (const change of [{ published: false }, { startsOn: '2026-12-07' }, { endsOn: '2026-12-05' }])
    expect(match([{ ...spot, ...change }])).toHaveLength(0)
  expect(match(undefined, '1〜2時間', [promotedHiddenId(spot.id)])).toHaveLength(0)
  expect(
    match([spot, { ...spot, id: 'c'.repeat(20) }], '1〜2時間', [promotedHiddenId(spot.id)]),
  ).toHaveLength(0)
  const closer = { ...spot, id: 'b'.repeat(20), name: '別の施設', lat: 35.3 }
  expect(match([spot, closer, { ...spot, id: 'c'.repeat(20) }]).map(({ spot }) => spot.id)).toEqual(
    [closer.id, spot.id],
  )
  expect(match([{ ...spot, lat: 36 }], '1〜2時間')).toHaveLength(0)
})

test('same named place is removed from AI cards while other branches and samples remain', () => {
  const ai: WebSpot = {
    id: 'web_live_' + 'a'.repeat(64),
    name: spot.name,
    area: spot.area,
    summary: 'AI候補',
    matchReason: 'おすすめ',
    mode: 'live',
    sourceUrl: spot.officialUrl,
    retrievedAt: spot.updatedAt,
    verification: 'unconfirmed',
  }
  const branch = { ...ai, area: '滋賀県 彦根市' }
  const sample = { ...ai, mode: 'sample' as const }
  expect(excludePromotedDuplicates([ai, branch, sample], [spot])).toEqual([branch, sample])
  expect(excludePromotedDuplicates([ai], [])).toEqual([ai])
})

test('registration rejects malformed location, periods, images, URLs and unrecognized data', () => {
  const { id: _id, revision: _revision, updatedAt: _updatedAt, ...input } = spot
  expect(decodePromotedSpotInput(input).name).toBe(spot.name)
  expect(
    decodePromotedSpotInput({ ...input, targetActivities: [...driveActivities] }).targetActivities,
  ).toHaveLength(driveActivities.length)
  for (const invalid of [
    { name: ' ' },
    { lat: NaN },
    { lng: 200 },
    { lat: '35' },
    { published: 'true' },
    { targetActivities: 'カフェでゆっくりしたい' },
    { targetActivities: ['未定義の気分'] },
    { targetActivities: ['カフェでゆっくりしたい', 'カフェでゆっくりしたい'] },
    { targetActivities: [42] },
    { startsOn: '2026-02-30' },
    { startsOn: '2026-12-07', endsOn: today },
    { officialUrl: 'javascript:alert(1)' },
    { officialUrl: 'https://127.0.0.1' },
    { image: 'data:image/svg+xml;base64,AAAA' },
    { image: 'data:image/png;base64,AAAA', imageCredit: '' },
    { privateContact: 'secret' },
  ])
    expect(() => decodePromotedSpotInput({ ...input, ...invalid })).toThrow()
})

test('ordinary preview does not expose admin or request the published catalog', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (r) => {
    if (/firestore.googleapis.com|identitytoolkit.googleapis.com/.test(r.url()))
      requests.push(r.url())
  })
  await page.goto('/#/admin/spots')
  await expect(page).toHaveURL(/#\/discover$/)
  await expect(page.getByRole('button', { name: 'スポットを追加' })).toHaveCount(0)
  expect(requests).toEqual([])
})
