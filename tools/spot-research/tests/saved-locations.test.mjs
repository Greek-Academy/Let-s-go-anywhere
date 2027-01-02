import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLocationSearch, fetchLocationCandidates } from '../../saved-locations/service.mjs'
const item = {
  osm_type: 'node',
  osm_id: 123,
  name: '確認寺',
  display_name: '確認寺, 京都市, 日本',
  lat: '35.01',
  lon: '135.78',
  category: 'amenity',
  address: { country_code: 'jp' },
}
const query = { name: '確認寺', area: '京都市' }
test('only named Japanese facilities become candidates; city centroids and malformed coordinates never become pins', async () => {
  let calls = 0
  const result = await fetchLocationCandidates(query, {
    fetcher: async (url, init) => {
      calls++
      const u = new URL(url)
      assert.equal(u.searchParams.get('q'), '確認寺, 京都市')
      assert.equal(u.searchParams.get('countrycodes'), 'jp')
      assert.match(init.headers['User-Agent'], /DrivePlus/)
      return Response.json([
        item,
        { ...item, category: 'place' },
        { ...item, category: 'boundary' },
        { ...item, lat: 'NaN' },
        { ...item, lon: '0' },
        { ...item, address: { country_code: 'us' } },
        { ...item, osm_id: '1/../../x' },
        { ...item, osm_id: 124, name: '' },
      ])
    },
  })
  assert.equal(calls, 1)
  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].sourceId, 'node/123')
  assert.equal(result.candidates[0].confirmedAt, undefined)
})
test('explicit searches use persistent cache, serialize misses, honor cooldown and refresh only on request', async () => {
  let clock = 0,
    calls = 0,
    release
  const entries = new Map()
  const cache = { get: (k) => entries.get(k), set: (k, v) => entries.set(k, v) }
  const fetcher = async () => {
    calls++
    if (calls === 1)
      await new Promise((resolve) => {
        release = resolve
      })
    return Response.json([item])
  }
  const search = createLocationSearch({ cache, fetcher, now: () => clock })
  const pending = search(query)
  await new Promise((resolve) => setImmediate(resolve))
  await assert.rejects(search(query), (e) => e.status === 429)
  release()
  const result = await pending
  assert.deepEqual(await search(query), result)
  const restarted = createLocationSearch({ cache, fetcher, now: () => clock })
  assert.deepEqual(await restarted(query), result)
  assert.equal(calls, 1)
  await assert.rejects(search({ ...query, refresh: true }), (e) => e.status === 429)
  clock = 2000
  await search({ ...query, refresh: true })
  assert.equal(calls, 2)
})
test('errors are sanitized, never cached or automatically retried; invalid input and demo never call providers', async () => {
  let calls = 0
  const fetcher = async () => {
    calls++
    throw new Error('private-key')
  }
  const search = createLocationSearch({ fetcher })
  await assert.rejects(search(query), (e) => e.status === 502 && !e.message.includes('private-key'))
  assert.equal(calls, 1)
  for (const bad of [{ name: '' }, { ...query, name: 'x'.repeat(121) }, { ...query, lat: 35 }])
    await assert.rejects(search(bad), (e) => e.status === 400)
  assert.deepEqual(await createLocationSearch({ fetcher, demo: true })(query), { candidates: [] })
  assert.equal(calls, 1)
})

test('separate local worktrees share an atomic provider lease and persisted results', async () => {
  const { locationDiskCache } = await import('../../saved-locations/cache.mjs')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const directory = mkdtempSync(join(tmpdir(), 'driveplus-location-cache-'))
  let time = Date.now(),
    calls = 0,
    release
  const fetcher = async () => {
    calls++
    await new Promise((resolve) => {
      release = resolve
    })
    return Response.json([item])
  }
  const a = createLocationSearch({ cache: locationDiskCache(directory), fetcher, now: () => time })
  const b = createLocationSearch({ cache: locationDiskCache(directory), fetcher, now: () => time })
  try {
    const pending = a(query)
    await new Promise((resolve) => setImmediate(resolve))
    await assert.rejects(b({ ...query, area: '大阪市' }), (e) => e.status === 429)
    release()
    const result = await pending
    assert.deepEqual(await b(query), result)
    assert.equal(calls, 1)
    await assert.rejects(b({ ...query, refresh: true }), (e) => e.status === 429)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('automatic pins require one matching Japanese name, prefecture and municipality including branch and ward', async () => {
  const { locationQueryFor, uniqueLocation } =
    await import('../../../src/domain/automaticLocation.ts')
  const query = locationQueryFor({
    mode: 'live',
    name: '検証店 町田店',
    area: '東京都町田市中町1-1',
  })
  assert.deepEqual(query, { name: '検証店 町田店', area: '町田市, 東京都' })
  const single = { name: '検証店町田店', address: '町田市, 東京都, 日本', sourceId: 'node/1' }
  assert.equal(uniqueLocation(query, [single])?.sourceId, 'node/1')
  assert.equal(uniqueLocation(query, [single, { ...single, sourceId: 'node/2' }]), undefined)
  assert.equal(uniqueLocation(query, [{ ...single, name: '検証店' }]), undefined)
  assert.equal(uniqueLocation(query, [{ ...single, address: '千葉県, 町田市' }]), undefined)
  for (const [area, expected] of [
    ['京都府京都市東山区清水', '東山区, 京都市, 京都府'],
    ['奈良県吉野郡天川村', '天川村, 奈良県'],
    ['三重県四日市市', '四日市市, 三重県'],
    ['福島県郡山市', '郡山市, 福島県'],
  ]) {
    assert.equal(locationQueryFor({ mode: 'live', name: '施設名', area })?.area, expected)
  }
  assert.equal(locationQueryFor({ mode: 'sample', name: '架空', area: '京都府京都市' }), undefined)
  assert.equal(locationQueryFor({ mode: 'live', name: '施設名', area: '京都府' }), undefined)
})

test('similarly named neighbouring cities and wards never count as an exact address', async () => {
  const { locationQueryFor, uniqueLocation } =
    await import('../../../src/domain/automaticLocation.ts')
  for (const [area, other] of [
    ['大阪府大阪市', '東大阪市, 大阪府'],
    ['大阪府大阪市淀川区', '大阪府大阪市西淀川区'],
    ['大阪府大阪市淀川区', '東淀川区, 大阪市, 大阪府'],
  ]) {
    const name = '喫茶テスト'
    const query = locationQueryFor({ name, area, mode: 'live' })
    assert.ok(query)
    assert.equal(
      uniqueLocation(query, [{ name, address: name + ', ' + other + ', 日本' }]),
      undefined,
    )
    assert.ok(uniqueLocation(query, [{ name, address: area }]))
    assert.ok(uniqueLocation(query, [{ name, address: name + ', ' + query.area + ', 日本' }]))
  }
})
