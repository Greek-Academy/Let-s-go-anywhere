import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareRoutes, validateRouteQuery } from '../../spot-comparison/route-comparison.mjs'
import {
  decodeRouteComparison,
  routesAreFresh,
  ROUTE_LIFETIME_MS,
} from '../../../src/domain/routeComparison.ts'
import { createPilot } from '../server.mjs'

const query = {
  origin: { location: { lat: 35.691, lng: 139.7 } },
  destination: { name: '検証公園', area: '神奈川県' },
  avoidHighways: false,
  mode: 'live',
}
const row = {
  description: '東名高速道路 経由',
  distanceMeters: 120000,
  staticDuration: '7200s',
  duration: '9000s',
}
const at = Date.parse('2026-12-07T03:00:00Z')
const response = (data) => Response.json(data)

test('one traffic-aware alternative request compares the same route, not separately calculated baselines', async () => {
  let calls = 0
  const result = await compareRoutes(
    { ...query, avoidHighways: true },
    {
      apiKey: 'private-test-key',
      now: () => at,
      fetcher: async (url, options) => {
        calls++
        assert.equal(url, 'https://routes.googleapis.com/directions/v2:computeRoutes')
        const body = JSON.parse(options.body)
        assert.deepEqual(body.origin.location.latLng, { latitude: 35.691, longitude: 139.7 })
        assert.equal(body.destination.address, '日本 神奈川県 検証公園')
        assert.equal(options.redirect, 'manual')
        assert.equal(body.routingPreference, 'TRAFFIC_AWARE_OPTIMAL')
        assert.equal(body.computeAlternativeRoutes, true)
        assert.equal(body.routeModifiers.avoidHighways, true)
        assert.equal(body.departureTime, undefined)
        assert.match(options.headers['X-Goog-FieldMask'], /staticDuration.*fallbackInfo/)
        return response({ routes: [row, { ...row, description: '国道 経由', duration: '8100s' }] })
      },
    },
  )
  assert.equal(calls, 1)
  assert.deepEqual(
    result.routes.map((r) => [r.usualSeconds, r.currentSeconds]),
    [
      [7200, 9000],
      [7200, 8100],
    ],
  )
  assert.deepEqual(decodeRouteComparison(result), result)
  assert.equal(routesAreFresh(result, at + ROUTE_LIFETIME_MS - 1), true)
  assert.equal(routesAreFresh(result, at + ROUTE_LIFETIME_MS), false)
  assert.equal(routesAreFresh(result, at - 1), false)
  assert.doesNotMatch(JSON.stringify(result), /private-test-key|35.691|検証公園/)
})

test('traffic-unaware or unspecified fallback never invents zero congestion; a traffic-aware fallback remains usable', async () => {
  for (const routingMode of [
    'FALLBACK_TRAFFIC_UNAWARE',
    'FALLBACK_ROUTING_MODE_UNSPECIFIED',
    'FALLBACK_TRAFFIC_AWARE',
  ]) {
    const result = await compareRoutes(query, {
      apiKey: 'key',
      fetcher: async () => response({ routes: [row], fallbackInfo: { routingMode } }),
    })
    assert.equal(result.routes[0].usualSeconds, 7200)
    assert.equal(
      result.routes[0].currentSeconds,
      routingMode === 'FALLBACK_TRAFFIC_AWARE' ? 9000 : null,
    )
  }
})

test('single, absent, partial and malformed routes remain distinguishable', async () => {
  for (const data of [{}, { routes: [] }]) {
    const result = await compareRoutes(query, {
      apiKey: 'key',
      fetcher: async () => response(data),
    })
    assert.deepEqual(result.routes, [])
  }
  const result = await compareRoutes(query, {
    apiKey: 'key',
    fetcher: async () =>
      response({
        routes: [
          { staticDuration: '7200s' },
          { duration: '-1s', staticDuration: 'bad', distanceMeters: -1 },
          { duration: '3600s', staticDuration: '3600s' },
          row,
        ],
      }),
  })
  assert.equal(result.routes.length, 3)
  assert.equal(result.routes[0].description, null)
  assert.equal(result.routes[0].currentSeconds, null)
  assert.equal(result.routes[1].usualSeconds, null)
  assert.equal(result.routes[1].distanceMeters, null)
  assert.equal(result.routes[2].currentSeconds, 3600)
  for (const data of [
    [],
    null,
    { error: { secret: 'key' } },
    { routes: 'bad' },
    { routes: [null] },
  ]) {
    await assert.rejects(
      compareRoutes(query, { apiKey: 'key', fetcher: async () => response(data) }),
      /取得できませんでした/,
    )
  }
})

test('sample mode never calls a provider; missing keys and errors never retry or leak upstream data', async () => {
  const sample = await compareRoutes(
    { ...query, mode: 'sample' },
    { apiKey: 'key', fetcher: () => assert.fail('no network') },
  )
  assert.equal(sample.mode, 'sample')
  assert.equal(sample.routes.length, 3)
  await assert.rejects(
    compareRoutes(query, { fetcher: () => assert.fail('no network') }),
    /接続準備中/,
  )
  let calls = 0
  await assert.rejects(
    compareRoutes(query, {
      apiKey: 'key',
      fetcher: async () => {
        calls++
        return new Response('private-upstream-data', { status: 403 })
      },
    }),
    /取得できませんでした/,
  )
  assert.equal(calls, 1)
})

test('only bounded destinations and a known station or coarse location are accepted before spending', async () => {
  for (const invalid of [
    { ...query, origin: { location: { lat: 35.691234, lng: 139.7 } } },
    { ...query, origin: { stationId: 'invalid' } },
    { ...query, origin: { ...query.origin, stationId: '100216' } },
    { ...query, destination: { ...query.destination, name: 'x'.repeat(161) } },
    { ...query, destination: { ...query.destination, name: '\nprivate' } },
    { ...query, privateMemo: 'private' },
  ])
    assert.throws(() => validateRouteQuery(invalid), /出発地と目的地/)
  const station = { ...query, origin: { stationId: '100216' } }
  await compareRoutes(station, {
    apiKey: 'key',
    fetcher: async (_, options) => {
      assert.equal(JSON.parse(options.body).origin.location.latLng.latitude, 34.985465)
      return response({ routes: [row] })
    },
  })
})

test('local endpoint requires its token, rejects concurrent calls and returns no-store responses', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'route-comparison-'))
  let release
  let entered
  const started = new Promise((resolve) => {
    entered = resolve
  })
  const gate = new Promise((resolve) => {
    release = resolve
  })
  let calls = 0
  const server = createPilot({
    directory,
    routesApiKey: 'key',
    fetcher: async () => {
      calls++
      entered()
      await gate
      return response({ routes: [row] })
    },
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const { token } = await (await fetch(`${origin}/api/comparison-status`)).json()
  const send = (auth = token) =>
    fetch(`${origin}/api/routes`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        'X-Pilot-Token': auth,
      },
      body: JSON.stringify(query),
    })
  try {
    assert.equal((await send('invalid')).status, 403)
    const pending = send()
    await started
    assert.equal((await send()).status, 409)
    release()
    const reply = await pending
    assert.equal(reply.status, 200)
    assert.equal(reply.headers.get('cache-control'), 'no-store')
    assert.equal((await reply.json()).routes.length, 1)
    assert.equal(calls, 1)
  } finally {
    release()
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  }
})
