import { eventDates } from '../../src/domain/eventSearch.ts'
import { japanDate } from '../../src/domain/dates.ts'
import { placeLookupQuery } from '../../src/domain/placeLookup.ts'
import { preferenceQuery } from '../../src/domain/preferenceQuery.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { createPublicSearch } from './worker.mjs'
import { comparisonSample } from '../spot-comparison/sample.mjs'

const code = 'T'.repeat(43)
const query = { stationId: '100216', region: '京都府 京都駅周辺', theme: '自然とカフェ' }
const origin = 'https://driveplus-fbc33.web.app'
const sql = readFileSync(new URL('./migrations/0001_attempts.sql', import.meta.url), 'utf8')
const repeatMigration = readFileSync(
  new URL('./migrations/0002_repeat_search.sql', import.meta.url),
  'utf8',
)
const clock = Date.now()
function token(uid, changes = {}, time = clock) {
  return `header.${Buffer.from(
    JSON.stringify({
      sub: uid,
      aud: 'driveplus-fbc33',
      iss: 'https://securetoken.google.com/driveplus-fbc33',
      exp: Math.floor(time / 1000) + 3600,
      auth_time: Math.floor(time / 1000),
      ...changes,
    }),
  ).toString('base64url')}.signature`
}
function fixture(options = {}) {
  const database = new DatabaseSync(':memory:')
  database.exec(sql)
  database.exec(repeatMigration)
  database.exec(
    readFileSync(new URL('./migrations/0003_saved_locations.sql', import.meta.url), 'utf8'),
  )
  const db = {
    prepare(sql) {
      let values = []
      return {
        bind(...v) {
          values = v
          return this
        },
        async first() {
          return database.prepare(sql).get(...values) ?? null
        },
        async run() {
          return database.prepare(sql).run(...values)
        },
      }
    },
  }
  const calls = []
  const fetcher = async (url, init) => {
    calls.push({ url, init })
    if (url.startsWith('https://identitytoolkit.googleapis.com/')) {
      if (options.authFailure) return Response.json({ error: 'invalid' }, { status: 400 })
      const claims = JSON.parse(
        Buffer.from(JSON.parse(init.body).idToken.split('.')[1], 'base64url'),
      )
      return Response.json({
        users: [{ localId: claims.sub, emailVerified: true, ...options.account }],
      })
    }
    if (url.startsWith('https://places.googleapis.com/') && options.photoResponse)
      return options.photoResponse(url)
    if (url.startsWith('https://geocoder.example/')) {
      await options.locationWait?.()
      return Response.json([
        {
          osm_type: 'node',
          osm_id: 123,
          name: '検証施設',
          display_name: '検証施設, 東京都, 日本',
          lat: '35.7',
          lon: '139.7',
          category: 'amenity',
          address: { country_code: 'jp' },
        },
      ])
    }
    if (url === 'https://routes.googleapis.com/directions/v2:computeRoutes') {
      await options.wait?.()
      if (options.restRoutes) return Response.json({ routes: options.restRoutes })
      return options.routeFailure
        ? new Response('private-route-error', { status: 403 })
        : Response.json({
            routes: [
              {
                description: '検証道路',
                duration: '9000s',
                staticDuration: '7200s',
                distanceMeters: 100000,
              },
            ],
          })
    }
    await options.wait?.()
    const provider = url.includes('openai') ? 'openai' : 'anthropic'
    if (options.fail === provider || options.fail === 'both')
      return Response.json({ error: 'secret-provider-body' }, { status: 500 })
    if (options.large) return new Response('x'.repeat(1_048_577))
    const body = JSON.parse(init.body)
    const input = JSON.parse(provider === 'openai' ? body.input : body.messages[0].content)
    return Response.json(
      comparisonSample(provider, {
        ...query,
        ...(input.purpose === 'events' ? { purpose: 'events', eventDates: input.eventDates } : {}),
        ...(input.purpose === 'place-lookup' ? placeLookupQuery(input.name) : {}),
        ...(input.purpose === 'preferences' ? preferenceQuery(query, input.preferenceTags) : {}),
      }),
    )
  }
  let time = clock
  const app = createPublicSearch({ fetcher, now: () => time })
  const env = {
    DB: db,
    FIREBASE_API_KEY: 'firebase-public-test',
    TESTER_CODE: code,
    OPENAI_API_KEY: 'private-openai-test',
    ANTHROPIC_API_KEY: 'private-anthropic-test',
    SEARCH_ENABLED: 'true',
    GOOGLE_ROUTES_API_KEY: 'private-routes-test',
    GOOGLE_PLACES_API_KEY: 'private-places-test',
  }
  const send = (uid, path = 'compare', changes = {}) =>
    app.fetch(
      new Request(`https://worker.example/api/spot-search/${path}`, {
        method: ['compare', 'routes', 'rest-stops', 'detail-photos', 'saved-location'].includes(
          path,
        )
          ? 'POST'
          : 'GET',
        headers: {
          Origin: origin,
          Authorization: `Bearer ${token(uid, changes.claims, time)}`,
          'Content-Type': 'application/json',
          'X-Test-Code': code,
          ...changes.headers,
        },
        ...(['compare', 'routes', 'rest-stops', 'detail-photos', 'saved-location'].includes(path)
          ? { body: JSON.stringify(changes.query ?? query) }
          : {}),
        ...changes.request,
      }),
      env,
    )
  return {
    app,
    env,
    database,
    send,
    calls,
    paid: () => calls.filter((c) => !c.url.includes('identitytoolkit')),
    setTime: (t) => (time = t),
  }
}

test('authenticated comparison, private free restore, no key leakage or extra AI call', async () => {
  const f = fixture()
  const r = await f.send('owner')
  assert.equal(r.status, 200)
  const result = await r.json()
  assert.equal(result.spots.length, 18)
  assert.equal(result.mode, 'live')
  assert.equal(f.paid().length, 2)
  assert.deepEqual(await (await f.send('owner', 'comparison-result')).json(), result)
  assert.equal(await (await f.send('other', 'comparison-result')).json(), null)
  const status = await (await f.send('owner', 'comparison-status')).json()
  assert.equal(status.attempts.length, 1)
  assert.equal(status.globalRemaining, null)
  assert.equal(status.maxAttempts, null)
  assert.equal(status.attemptCount, 1)
  assert.equal((await f.send('owner')).status, 200)
  assert.equal(f.paid().length, 4)
  assert(!JSON.stringify(result).includes('private-'))
  for (const { url, init } of f.paid()) {
    const body = JSON.parse(init.body)
    assert.equal(url.includes('openai') ? body.max_output_tokens : body.max_tokens, 6000)
    assert.equal(url.includes('openai') ? body.max_tool_calls : body.tools[0].max_uses, 2)
    assert(!init.body.includes('owner'))
  }
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), origin)
  assert.equal(r.headers.get('Cache-Control'), 'no-store')
})

test('restoring a seasonal result rechecks JST dates without changing stored history or charging a search', async () => {
  const f = fixture()
  const result = await (await f.send('owner')).json()
  const date = japanDate(new Date(clock))
  const [year, month, day] = date.split('-').map(Number)
  const place = result.spots[0]
  place.season = {
    topic: '紅葉',
    period: `${year}年${month}月${day}日〜${year}年${month}月${day}日`,
    sourceUrl: place.sourceUrl,
    checkedAt: date,
  }
  place.summary = '紅葉のある架空の公園'
  const snapshot = JSON.stringify({ ...result, spots: [place] })
  f.database.prepare('UPDATE attempts SET result = ?').run(snapshot)
  assert.equal((await (await f.send('owner', 'comparison-result')).json()).spots.length, 1)
  f.setTime(Date.parse(date + 'T00:00:00+09:00') + 86400000)
  const restored = await (await f.send('owner', 'comparison-result')).json()
  assert.equal(restored.spots.length, 0)
  assert.equal(restored.seasonalOmitted, 1)
  assert.equal(f.paid().length, 2)
  assert.equal(f.database.prepare('SELECT result FROM attempts').get().result, snapshot)
})

test('authenticated name lookup counts usage and preserves the last discovery result', async () => {
  const f = fixture()
  const before = await (await f.send('owner')).json()
  const lookup = placeLookupQuery('高尾山')
  const response = await f.send('owner', 'compare', { query: lookup })
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.spots[0].name, '高尾山（検索サンプル）')
  assert.deepEqual(result.query, lookup)
  assert.deepEqual(await (await f.send('owner', 'comparison-result')).json(), before)
  assert.equal((await (await f.send('owner', 'comparison-status')).json()).attemptCount, 2)
  assert.equal(f.paid().length, 4)
  assert.equal(
    (await f.send('owner', 'compare', { query: { ...lookup, stationId: '100216' } })).status,
    400,
  )
  assert.equal(
    (await f.send('owner', 'compare', { query: lookup, headers: { 'X-Test-Code': 'wrong' } }))
      .status,
    403,
  )
  assert.equal(f.paid().length, 4)
})

test('personal recommendations use the same authentication and allowance without overwriting normal results', async () => {
  const f = fixture()
  const before = await (await f.send('owner')).json()
  const personalized = preferenceQuery(query, ['自然'])
  const response = await f.send('owner', 'compare', { query: personalized })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).query.purpose, 'preferences')
  assert.deepEqual(await (await f.send('owner', 'comparison-result')).json(), before)
  assert.equal((await (await f.send('owner', 'comparison-status')).json()).attemptCount, 2)
  assert.equal(
    (await f.send('owner', 'compare', { query: personalized, headers: { 'X-Test-Code': 'wrong' } }))
      .status,
    403,
  )
  assert.equal(f.paid().length, 4)
})

test('unlimited attempts preserve usage and free restore, with atomic per-account concurrency', async () => {
  const f = fixture({ wait: () => new Promise((r) => setTimeout(r, 10)) })
  const responses = await Promise.all(Array.from({ length: 8 }, (_, i) => f.send(`user-${i}`)))
  assert.equal(responses.filter((r) => r.status === 200).length, 8)
  for (let i = 0; i < 3; i++) assert.equal((await f.send('user-0')).status, 200)
  assert.equal((await (await f.send('user-0', 'comparison-status')).json()).attemptCount, 4)
  const final = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      f.send('user-0', 'compare', {
        headers: { Origin: i % 2 ? 'capacitor://localhost' : origin },
      }),
    ),
  )
  assert.equal(final.filter((r) => r.status === 200).length, 1)
  assert.equal(final.filter((r) => r.status === 409).length, 9)
  assert.equal(f.paid().length, 24)
  assert.equal((await f.send('user-0')).status, 200)
  assert.equal((await (await f.send('user-0', 'comparison-status')).json()).attemptCount, 6)
  const restored = await (await f.send('user-0', 'comparison-result')).json()
  assert.equal(restored.spots.length, 18)
  // Removing the cap never resets existing usage.
  f.database.exec('UPDATE attempts SET attempt_count = 9')
  assert.equal((await f.send('user-0')).status, 200)
  assert.equal((await (await f.send('user-0', 'comparison-status')).json()).attemptCount, 10)
  assert.deepEqual(
    (await (await f.send('user-0', 'comparison-result')).json()).spots,
    restored.spots,
  )
  assert.equal(f.paid().length, 28)
  const g = fixture({ wait: () => new Promise((r) => setTimeout(r, 20)) })
  const same = await Promise.all(Array.from({ length: 10 }, () => g.send('same')))
  assert.equal(same.filter((r) => r.status === 200).length, 1)
  assert.equal(same.filter((r) => r.status === 409).length, 9)
  assert.equal(g.paid().length, 2)
})

test('nearby search sends approximate center to both providers but persists no coordinates', async () => {
  const f = fixture()
  const nearby = {
    region: '取得した現在地の周辺',
    location: { lat: 35.691, lng: 139.7 },
    theme: '自然',
  }
  const response = await f.send('owner', 'compare', { query: nearby })
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).query, nearby)
  for (const { url, init } of f.paid()) {
    const body = JSON.parse(init.body)
    const input = JSON.parse(url.includes('openai') ? body.input : body.messages[0].content)
    assert.deepEqual(input.approximateCurrentLocation, { latitude: 35.691, longitude: 139.7 })
    assert.equal(input.station, undefined)
    assert.equal(input.nearbyReference.name, '新宿')
    assert.equal(input.radiusMeters, 2000)
  }
  const restored = await (await f.send('owner', 'comparison-result')).json()
  assert.deepEqual(restored.query, {
    region: nearby.region,
    theme: nearby.theme,
    locationSearch: true,
  })
  const stored = JSON.stringify(f.database.prepare('SELECT * FROM attempts').get())
  assert(!stored.includes('35.691'))
  assert(!stored.includes('139.7'))
  for (const location of [
    { lat: 35.690921, lng: 139.700258 },
    { lat: 91, lng: 0 },
    { lat: '35.691', lng: 139.7 },
    { lat: 35.691, lng: 139.7, accuracy: 1 },
  ]) {
    assert.equal((await f.send('owner', 'compare', { query: { ...nearby, location } })).status, 400)
  }
  assert.equal(
    (await f.send('owner', 'compare', { query: { ...nearby, stationId: query.stationId } })).status,
    400,
  )
  assert.equal(f.paid().length, 2)
  assert.equal((await (await f.send('owner', 'comparison-status')).json()).attemptCount, 1)
})

test('Firebase verification, audience, expiry, email, revocation and disabled account all fail closed', async () => {
  for (const options of [
    { authFailure: true },
    { account: { emailVerified: false } },
    { account: { disabled: true } },
    { account: { localId: 'wrong' } },
    { account: { validSince: String(Math.floor(clock / 1000) + 1) } },
  ]) {
    const f = fixture(options)
    assert.equal((await f.send('user')).status, 401)
    assert.equal(f.paid().length, 0)
  }
  for (const claims of [{ aud: 'other-project' }, { iss: 'wrong' }, { exp: 1 }, { sub: '' }]) {
    const f = fixture()
    assert.equal((await f.send('user', 'compare', { claims })).status, 401)
    assert.equal(f.calls.length, 0)
  }
})

test('invitation, origin, malformed input and paused search never use AI', async () => {
  const f = fixture()
  for (const changes of [
    { headers: { 'X-Test-Code': 'wrong' } },
    { headers: { Origin: 'https://evil.example' } },
    { query: { ...query, uid: 'spoof' } },
    { query: { ...query, theme: 'x'.repeat(81) } },
    { headers: { 'Content-Type': 'text/plain' } },
    { request: { body: 'x'.repeat(2049) } },
  ]) {
    assert((await f.send('user', 'compare', changes)).status >= 400)
  }
  f.env.SEARCH_ENABLED = 'false'
  assert.equal((await f.send('user')).status, 503)
  assert.equal(f.paid().length, 0)
  assert.equal(f.database.prepare('SELECT COUNT(*) AS n FROM attempts').get().n, 0)
})

test('provider failures are counted, preserve manual retry and never retry automatically', async () => {
  for (const options of [{ fail: 'both' }, { fail: 'anthropic' }, { large: true }]) {
    const f = fixture(options)
    const result = await (await f.send('owner')).json()
    assert.equal(result.spots.length, options.fail === 'anthropic' ? 10 : 0)
    assert.equal(f.paid().length, 2)
    assert.equal((await f.send('owner')).status, 200)
    assert.equal(f.paid().length, 4)
    assert(!JSON.stringify(result).includes('secret-provider-body'))
    assert.equal(f.database.prepare('SELECT state FROM attempts').get().state, 'failed')
    for (let i = 2; i < 5; i++) assert.equal((await f.send('owner')).status, 200)
    assert.equal((await f.send('owner')).status, 200)
    assert.equal(f.paid().length, 12)
  }
})

test('seven-day expiry removes results, preserves count, stop switch allows restore', async () => {
  const f = fixture()
  await f.send('owner')
  f.env.SEARCH_ENABLED = 'false'
  assert.equal((await (await f.send('owner', 'comparison-result')).json()).spots.length, 18)
  f.setTime(clock + 7 * 86400_000)
  await f.app.scheduled({}, f.env)
  assert.equal(await (await f.send('owner', 'comparison-result')).json(), null)
  f.env.SEARCH_ENABLED = 'true'
  assert.equal((await f.send('owner')).status, 200)
  assert.equal(f.paid().length, 4)
  assert.equal(f.database.prepare('SELECT COUNT(*) AS n FROM attempts').get().n, 1)
})

test('CORS preflight permits only expected method and headers without authentication', async () => {
  const f = fixture()
  const request = (method) =>
    new Request('https://worker.example/api/spot-search/compare', {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': 'authorization,content-type,x-test-code',
      },
    })
  assert.equal((await f.app.fetch(request('POST'), f.env)).status, 204)
  assert.equal((await f.app.fetch(request('DELETE'), f.env)).status, 403)
  assert.equal(f.calls.length, 0)
})

test('bundled iOS and web share repeat count, restore and authentication requirements', async () => {
  const f = fixture()
  const native = { Origin: 'capacitor://localhost' }
  const preflight = await f.app.fetch(
    new Request('https://worker.example/api/spot-search/compare', {
      method: 'OPTIONS',
      headers: {
        ...native,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type,x-test-code',
      },
    }),
    f.env,
  )
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), native.Origin)
  assert.equal(
    (
      await f.send('owner', 'comparison-status', {
        headers: { ...native, Authorization: '' },
      })
    ).status,
    401,
  )
  assert.equal(
    (
      await f.send('owner', 'comparison-status', {
        headers: { ...native, 'X-Test-Code': 'wrong' },
      })
    ).status,
    403,
  )
  for (const Origin of [
    'null',
    'http://localhost',
    'https://localhost',
    'capacitor://evil.example',
  ]) {
    const r = await f.send('owner', 'comparison-status', { headers: { Origin } })
    assert.equal(r.status, 403)
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), null)
  }
  assert.equal(f.paid().length, 0)
  const result = await f.send('owner', 'compare', { headers: native })
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('Access-Control-Allow-Origin'), native.Origin)
  assert.deepEqual(await (await f.send('owner', 'comparison-result')).json(), await result.json())
  assert.equal((await f.send('owner')).status, 200)
  assert.equal((await f.send('owner', 'compare', { headers: native })).status, 200)
  assert.equal((await (await f.send('owner', 'comparison-status')).json()).attemptCount, 3)
  assert.equal(f.paid().length, 6)
})

test('migration preserves existing result and original expiry; failed searches do not extend it', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec(sql)
  db.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, ?)').run(
    'legacy',
    'old-request',
    clock,
    'completed',
    '{"old":true}',
  )
  db.exec(repeatMigration)
  const old = db.prepare('SELECT * FROM attempts').get()
  assert.equal(old.attempt_count, 1)
  assert.equal(old.result_created_at, clock)
  assert.equal(old.result, '{"old":true}')
  db.close()
  const options = {}
  const f = fixture(options)
  const original = await (await f.send('owner')).json()
  options.fail = 'both'
  f.setTime(clock + 6 * 86400_000)
  await f.send('owner')
  assert.deepEqual(await (await f.send('owner', 'comparison-result')).json(), original)
  f.setTime(clock + 7 * 86400_000)
  await f.app.scheduled({}, f.env)
  assert.equal(await (await f.send('owner', 'comparison-result')).json(), null)
  assert.equal((await (await f.send('owner', 'comparison-status')).json()).attemptCount, 2)
})

test('expired in-flight lease can recover; late result cannot overwrite a newer request', async () => {
  let unblock
  const options = {
    wait: () =>
      new Promise((r) => {
        unblock = r
      }),
  }
  // Hold both providers with the same gate.
  const gate = new Promise((r) => {
    unblock = r
  })
  options.wait = () => gate
  const f = fixture(options)
  const first = f.send('owner', 'compare', { query: { ...query, theme: '古い希望' } })
  while (f.paid().length < 2) await new Promise((r) => setTimeout(r, 1))
  assert.equal((await (await f.send('owner', 'comparison-status')).json()).busy, true)
  f.setTime(clock + 130_001)
  options.wait = undefined
  await f.send('owner', 'compare', { query: { ...query, theme: '新しい希望' } })
  unblock()
  await first
  assert.equal(
    (await (await f.send('owner', 'comparison-result')).json()).query.theme,
    '新しい希望',
  )
  assert.equal((await (await f.send('owner', 'comparison-status')).json()).attemptCount, 2)
})

test('retired event searches cost nothing; place searches still exceed the old limit', async () => {
  const f = fixture()
  const dates = eventDates({ mode: 'today', date: '' })
  for (const retired of [
    { ...query, theme: 'イベント', purpose: 'events', eventDates: dates },
    { ...query, eventDates: dates },
  ]) {
    const response = await f.send('retired', 'compare', { query: retired })
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /イベント検索は終了/)
  }
  assert.equal(f.paid().length, 0)
  assert.equal((await (await f.send('retired', 'comparison-status')).json()).attemptCount, 0)
  for (let i = 0; i < 7; i++) {
    const result = await (await f.send('places', 'compare', { query })).json()
    assert.equal(result.spots.length, 18)
    assert.equal(result.spots[0].event, undefined)
  }
  assert.equal((await (await f.send('places', 'comparison-status')).json()).attemptCount, 7)
  assert.equal(f.paid().length, 14)
  const nearby = {
    ...query,
    stationId: undefined,
    region: '取得した現在地の周辺',
    location: { lat: 35.691, lng: 139.7 },
  }
  assert.equal((await f.send('gps-places', 'compare', { query: nearby })).status, 200)
  const restored = await (await f.send('gps-places', 'comparison-result')).json()
  assert.equal(restored.query.location, undefined)
  assert.equal(restored.query.locationSearch, true)
})

test('saved-location endpoint is authenticated and opt-in; shared D1 cache and lease avoid duplicate provider requests across accounts', async () => {
  let unblock
  const f = fixture({
    locationWait: () =>
      new Promise((resolve) => {
        unblock = resolve
      }),
  })
  const query = { name: '検証施設', area: '東京都' }
  assert.equal((await f.send('owner', 'saved-location', { query })).status, 503)
  f.env.SAVED_LOCATION_ENDPOINT = 'https://geocoder.example/search'
  assert.equal(
    (await f.send('owner', 'saved-location', { query, headers: { 'X-Test-Code': 'bad' } })).status,
    403,
  )
  const first = f.send('owner', 'saved-location', { query })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal((await f.send('friend', 'saved-location', { query })).status, 429)
  unblock()
  const result = await (await first).json()
  assert.equal(result.candidates[0].sourceId, 'node/123')
  assert.deepEqual(await (await f.send('friend', 'saved-location', { query })).json(), result)
  assert.equal(f.calls.filter((c) => c.url.startsWith('https://geocoder.example')).length, 1)
  assert.equal(
    (await f.send('owner', 'saved-location', { query: { ...query, refresh: true } })).status,
    429,
  )
  assert.equal(f.database.prepare('SELECT count(*) AS count FROM attempts').get().count, 0)
  f.database.close()
})

const routeQuery = {
  origin: { stationId: '100216' },
  destination: { name: '検証公園', area: '京都府' },
  avoidHighways: false,
  mode: 'live',
}
test('authenticated routes preserve the previous search without persisting locations or traffic; invalid requests never spend', async () => {
  const f = fixture()
  await f.send('route-user')
  const before = await (await f.send('route-user', 'comparison-result')).json()
  const route = await f.send('route-user', 'routes', { query: routeQuery })
  assert.equal(route.status, 200)
  assert.equal(route.headers.get('cache-control'), 'no-store')
  const result = await route.json()
  assert.equal(result.routes[0].currentSeconds, 9000)
  assert.equal(result.routes[0].usualSeconds, 7200)
  assert.deepEqual(await (await f.send('route-user', 'comparison-result')).json(), before)
  assert.doesNotMatch(
    JSON.stringify(f.database.prepare('SELECT * FROM attempts').all()),
    /currentSeconds|検証公園|検証道路/,
  )
  const paid = f.paid().length
  assert.equal(
    (
      await f.send('route-user', 'routes', {
        query: routeQuery,
        headers: { 'X-Test-Code': 'wrong' },
      })
    ).status,
    403,
  )
  assert.equal(
    (await f.send('route-user', 'routes', { query: { ...routeQuery, privateMemo: 'x' } })).status,
    400,
  )
  f.env.SEARCH_ENABLED = 'false'
  assert.equal((await f.send('route-user', 'routes', { query: routeQuery })).status, 503)
  assert.equal(f.paid().length, paid)
})
test('route failures release the account lease without retries or provider disclosure', async () => {
  const f = fixture({ routeFailure: true })
  for (let i = 0; i < 2; i++) {
    const response = await f.send('route-user', 'routes', { query: routeQuery })
    assert.equal(response.status, 502)
    assert.doesNotMatch(await response.text(), /private-route/)
  }
  assert.equal(f.paid().length, 2)
  assert.equal((await f.send('route-user')).status, 200)
})

test('authenticated rest stops preserve search restoration and require keys, consent, valid input and the stop switch', async () => {
  const f = fixture({ restRoutes: [] })
  await f.send('rest-user')
  const before = await (await f.send('rest-user', 'comparison-result')).json()
  const response = await f.send('rest-user', 'rest-stops', { query: routeQuery })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual((await response.json()).slots, [])
  assert.deepEqual(await (await f.send('rest-user', 'comparison-result')).json(), before)
  assert.doesNotMatch(
    JSON.stringify(f.database.prepare('SELECT * FROM attempts').all()),
    /検証公園|slots|private-places/,
  )
  const count = f.paid().length
  assert.equal(
    (
      await f.send('rest-user', 'rest-stops', {
        query: routeQuery,
        headers: { 'X-Test-Code': 'bad' },
      })
    ).status,
    403,
  )
  assert.equal(
    (await f.send('rest-user', 'rest-stops', { query: { ...routeQuery, privateMemo: 'x' } }))
      .status,
    400,
  )
  f.env.GOOGLE_PLACES_API_KEY = ''
  assert.equal((await f.send('rest-user', 'rest-stops', { query: routeQuery })).status, 503)
  f.env.GOOGLE_PLACES_API_KEY = 'key'
  f.env.SEARCH_ENABLED = 'false'
  assert.equal((await f.send('rest-user', 'rest-stops', { query: routeQuery })).status, 503)
  assert.equal(f.paid().length, count)
})

test('rest stop failures release the account lease and sanitize upstream errors', async () => {
  const f = fixture({ routeFailure: true })
  const response = await f.send('rest-user', 'rest-stops', { query: routeQuery })
  assert.equal(response.status, 502)
  assert.doesNotMatch(await response.text(), /private-route/)
  assert.equal((await f.send('rest-user')).status, 200)
})

test('photo gallery uses authenticated Places only, retains no photos or provider references', async () => {
  const f = fixture({
    photoResponse: (url) =>
      url.endsWith(':searchText')
        ? Response.json({
            places: [
              {
                id: 'place-123',
                displayName: { text: '検証施設' },
                addressComponents: [
                  { shortText: 'JP', types: ['country'] },
                  { longText: '東京都', types: ['administrative_area_level_1'] },
                  { longText: '新宿区', types: ['locality'] },
                ],
                photos: [
                  {
                    name: 'places/place-123/photos/secret-reference',
                    googleMapsUri: 'https://www.google.com/maps/photoviewer?photo=1',
                  },
                ],
              },
            ],
          })
        : Response.json({ photoUri: 'https://lh3.googleusercontent.com/test-detail-photo' }),
  })
  const query = { name: '検証施設', area: '東京都新宿区', hasCover: false }
  assert.equal(
    (await f.send('owner', 'detail-photos', { query, headers: { 'X-Test-Code': '' } })).status,
    403,
  )
  assert.equal(
    (await f.send('owner', 'detail-photos', { query: { ...query, key: 'injected' } })).status,
    400,
  )
  assert.equal(f.paid().length, 0)
  const result = await f.send('owner', 'detail-photos', { query })
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('Cache-Control'), 'no-store')
  const body = await result.json()
  assert.equal(body.photos.length, 1)
  assert.doesNotMatch(JSON.stringify(body), /private-|secret-reference/)
  assert.equal(f.paid().length, 2)
  assert.equal(await (await f.send('owner', 'comparison-result')).json(), null)
  assert.equal(f.database.prepare('SELECT result FROM attempts').get().result, null)
})
