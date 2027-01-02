import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findRestStops } from '../../spot-comparison/rest-stops.mjs'
import {
  decodeRestStopResult,
  restStopTargets,
  restStopsAreFresh,
} from '../../../src/domain/restStops.ts'
import {
  decodePolyline,
  routePath,
  followsRoute,
  timedRoute,
  pointAtTime,
} from '../../spot-comparison/rest-stop-geometry.mjs'
import { createPilot } from '../server.mjs'

const query = {
  origin: { location: { lat: 35, lng: 135 } },
  destination: { name: '検証公園', area: '京都府' },
  avoidHighways: false,
  mode: 'live',
}
const at = Date.parse('2026-12-23T03:00:00Z')
const point = (seconds) => ({ lat: 35, lng: 135 + seconds / 7200 })
const location = (p) => ({ latLng: { latitude: p.lat, longitude: p.lng } })
function encode(points) {
  let previous = [0, 0],
    out = ''
  for (const p of points) {
    const coords = [Math.round(p.lat * 1e5), Math.round(p.lng * 1e5)]
    for (let i = 0; i < 2; i++) {
      let n = coords[i] - previous[i]
      n = n < 0 ? ~(n << 1) : n << 1
      while (n >= 32) {
        out += String.fromCharCode((32 | (n & 31)) + 63)
        n >>>= 5
      }
      out += String.fromCharCode(n + 63)
    }
    previous = coords
  }
  return out
}
const step = (a, b, seconds) => ({
  staticDuration: `${seconds}s`,
  polyline: { encodedPolyline: encode([a, b]) },
})
function route(duration = 7200, stop = null, extra = 120) {
  const steps =
    stop === null
      ? [step(point(0), point(duration), duration)]
      : [
          step(point(0), point(stop), stop + extra),
          step(point(stop), point(duration), duration - stop),
        ]
  return {
    description: '検証道路',
    duration: `${duration + (stop === null ? 0 : extra)}s`,
    distanceMeters: duration * 12 + (stop === null ? 0 : 100),
    polyline: { encodedPolyline: encode([point(0), point(duration)]) },
    legs:
      stop === null
        ? [{ duration: `${duration}s`, endLocation: location(point(duration)), steps }]
        : [
            { duration: `${stop + extra}s`, endLocation: location(point(stop)), steps: [steps[0]] },
            {
              duration: `${duration - stop}s`,
              endLocation: location(point(duration)),
              steps: [steps[1]],
            },
          ],
  }
}
function fixture(options = {}) {
  const calls = []
  const duration = options.duration ?? 7200
  return {
    calls,
    config: {
      routesApiKey: 'route-secret',
      placesApiKey: 'place-secret',
      now: () => at,
      fetcher: async (url, init) => {
        const body = JSON.parse(init.body)
        calls.push({ url, body, init })
        assert.equal(init.redirect, 'manual')
        if (url.includes('places:searchNearby')) {
          if (options.placesFailure) return new Response('private provider error', { status: 503 })
          const p = body.locationRestriction.circle.center
          const t = Math.round(((p.longitude - 135) * 7200) / 1800) * 1800
          const place = {
            id: `place-${t}`,
            displayName: { text: '検証 道の駅 ' + t },
            types: ['rest_stop'],
            businessStatus: 'OPERATIONAL',
            location: { latitude: p.latitude, longitude: p.longitude },
          }
          return Response.json({ places: options.places?.(place, t) ?? [place] })
        }
        if (!body.intermediates) {
          if (options.baselineFailure) return new Response('route-secret', { status: 403 })
          return Response.json({ routes: options.routes ?? [route(duration)] })
        }
        assert.equal(body.intermediates[0].vehicleStopover, true)
        const t = Number(body.intermediates[0].placeId.split('-')[1])
        if (options.viaFailure) return new Response('route-secret', { status: 503 })
        const via = route(duration, t, options.extra ?? 120)
        options.via?.(via, t)
        return Response.json({ routes: [via] })
      },
    },
  }
}

test('30-minute targets grow with duration; short routes do not spend on Places', async () => {
  assert.deepEqual(restStopTargets(2400), [])
  const short = fixture({ duration: 2400 })
  assert.deepEqual((await findRestStops(query, short.config)).slots, [])
  assert.equal(short.calls.length, 1)
  const long = fixture({ duration: 18000 })
  const result = await findRestStops(query, long.config)
  assert.equal(result.slots.length, 9)
  assert(result.slots.every((s) => s.status === 'found'))
  assert.deepEqual(
    result.slots.map((s) => s.stop.fromOriginSeconds),
    restStopTargets(18000).map((t) => t + 120),
  )
  assert.equal(long.calls.length, 19)
})
test('uses timed route geometry, validates car entry and both legs, inherits road choice, returns no coordinates', async () => {
  const f = fixture()
  const result = await findRestStops({ ...query, avoidHighways: true }, f.config)
  assert.deepEqual(decodeRestStopResult(result), result)
  assert.equal(result.slots[0].stop.fromOriginSeconds, 1920)
  assert.equal(result.slots[0].stop.remainingSeconds, 5400)
  assert.equal(result.slots[0].stop.detourSeconds, 120)
  assert(
    f.calls
      .filter((c) => c.body.travelMode)
      .every(
        (c) =>
          c.body.routeModifiers.avoidHighways &&
          c.body.routeModifiers.avoidFerries &&
          c.body.routingPreference === 'TRAFFIC_UNAWARE',
      ),
  )
  assert.doesNotMatch(
    JSON.stringify(result),
    /secret|encodedPolyline|latitude|longitude|origin|検証公園/,
  )
  assert(restStopsAreFresh(result, at + 599999))
  assert(!restStopsAreFresh(result, at + 600000))
  const mixed = route(7200)
  mixed.legs[0].steps = [step(point(0), point(5400), 1800), step(point(5400), point(7200), 5400)]
  assert.deepEqual(pointAtTime(timedRoute(mixed), 1800), point(5400))
})
test('rejects excessive detours, wrong time windows, destination vicinity, reverse direction and unknown entrance', async () => {
  for (const options of [
    { extra: 900 },
    { extra: -300 },
    {
      via: (r) => {
        r.legs[0].steps = []
      },
    },
    {
      via: (r) => {
        r.distanceMeters += 10000
      },
    },
    {
      via: (r) => {
        r.legs[0].duration = '100s'
      },
    },
    {
      via: (r) => {
        r.legs[1].duration = '300s'
      },
    },
    {
      via: (r) => {
        r.legs[0].endLocation = location({ lat: 36, lng: 136 })
      },
    },
    {
      via: (r) => {
        r.legs[0].steps[0].navigationInstruction = { maneuver: 'UTURN_LEFT' }
      },
    },
    {
      via: (r, t) => {
        r.legs[0].steps = [step(point(0), point(t + 400), t), step(point(t + 400), point(t), 120)]
      },
    },
  ]) {
    const f = fixture(options)
    const result = await findRestStops(query, f.config)
    assert(
      result.slots.every((s) => s.status === 'none'),
      JSON.stringify(options),
    )
  }
})
test('does not fill missing intervals with closed, distant, unrelated or duplicate places', async () => {
  for (const change of [
    (p) => ({ ...p, businessStatus: 'CLOSED_TEMPORARILY' }),
    (p) => ({ ...p, location: { latitude: 35.1, longitude: 135 } }),
    (p) => ({ ...p, types: ['school'], displayName: { text: '学校' } }),
    (p) => ({ ...p, displayName: { text: '' } }),
  ]) {
    const f = fixture({ places: (p) => [change(p)] })
    assert((await findRestStops(query, f.config)).slots.every((s) => s.status === 'none'))
    assert.equal(f.calls.filter((c) => c.body.intermediates).length, 0)
  }
  const f = fixture({ places: (p, t) => (t === 3600 ? [] : [p]) })
  const result = await findRestStops(query, f.config)
  assert.deepEqual(
    result.slots.map((s) => s.status),
    ['found', 'none', 'found'],
  )
})
test('empty route, partial failure and provider failure are distinct and do not expose upstream errors', async () => {
  assert.equal((await findRestStops(query, fixture({ routes: [] }).config)).route, null)
  for (const options of [{ placesFailure: true }, { viaFailure: true }]) {
    const result = await findRestStops(query, fixture(options).config)
    assert(result.slots.every((s) => s.status === 'unavailable'))
    assert.doesNotMatch(JSON.stringify(result), /secret|provider error/)
  }
  await assert.rejects(
    () => findRestStops(query, fixture({ baselineFailure: true }).config),
    /休憩候補のための経路を取得できません/,
  )
  await assert.rejects(() => findRestStops(query), /接続準備中/)
  const f = fixture()
  await assert.rejects(() => findRestStops({ ...query, privateMemo: 'x' }, f.config))
  assert.equal(f.calls.length, 0)
})
test('malformed geometry/durations fail closed; client rejects inconsistent results and unsafe sources', async () => {
  for (const code of ['', '?', '\n', '_'.repeat(100)]) assert.throws(() => decodePolyline(code))
  assert.deepEqual(decodePolyline(encode([point(0), point(1800)])), [point(0), point(1800)])
  assert.equal(followsRoute(route(7200, 1800), routePath([point(0), point(7200)])), true)
  const base = await findRestStops(query, { demo: true, now: () => at })
  for (const mutate of [
    (r) => {
      r.slots[0].stop.mapsUrl = 'javascript:alert(1)'
    },
    (r) => {
      r.slots[1].stop.id = r.slots[0].stop.id
    },
    (r) => {
      r.slots[0].stop.fromOriginSeconds = 3600
    },
    (r) => {
      r.slots[0].stop.remainingSeconds = 300
    },
    (r) => {
      r.expiresAt = r.checkedAt
    },
    (r) => {
      r.slots.reverse()
    },
  ]) {
    const modified = structuredClone(base)
    mutate(modified)
    assert.throws(() => decodeRestStopResult(modified))
  }
})
test('local rest lookup is authenticated, serialized with route comparison, and never persisted', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rest-stops-'))
  let enter, release
  const entered = new Promise((resolve) => {
    enter = resolve
  })
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const f = fixture()
  const server = createPilot({
    ...f.config,
    directory,
    fetcher: async (...args) => {
      enter()
      await gate
      return f.config.fetcher(...args)
    },
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const { token } = await (await fetch(`${origin}/api/comparison-status`)).json()
  const send = (path = 'rest-stops', auth = token) =>
    fetch(`${origin}/api/${path}`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Pilot-Token': auth },
      body: JSON.stringify(query),
    })
  try {
    assert.equal((await send('rest-stops', 'bad')).status, 403)
    const pending = send()
    await entered
    assert.equal((await send()).status, 409)
    assert.equal((await send('routes')).status, 409)
    release()
    const response = await pending
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal((await response.json()).slots.length, 3)
    assert.equal(
      await (
        await fetch(`${origin}/api/comparison-result`, { headers: { 'X-Pilot-Token': token } })
      ).json(),
      null,
    )
  } finally {
    release()
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  }
})

test('rest stop photos are requested only after route checks and one broken image never drops a stop', async () => {
  const f = fixture({
    places: (place, time) => [
      {
        ...place,
        photos: [
          {
            name: 'places/' + place.id + '/photos/reference',
            googleMapsUri: 'https://www.google.com/maps/photoviewer?photo=' + time,
            authorAttributions: [
              { displayName: '検証撮影者', uri: 'https://www.google.com/maps/contrib/1' },
            ],
          },
        ],
      },
    ],
    via: (r, t) => {
      if (t === 3600) r.distanceMeters += 20000
    },
  })
  const media = []
  const result = await findRestStops(query, {
    ...f.config,
    fetcher: async (url, init) => {
      if (!url.includes('/media?')) return f.config.fetcher(url, init)
      media.push(url)
      assert.equal(init.headers['X-Goog-Api-Key'], 'place-secret')
      if (url.includes('5400')) return new Response(null, { status: 500 })
      return Response.json({ photoUri: 'https://lh3.googleusercontent.com/test-rest' })
    },
  })
  assert.equal(media.length, 2)
  assert.ok(!media.some((url) => url.includes('3600')))
  assert.ok(
    f.calls
      .filter((c) => c.url.includes('searchNearby'))
      .every((c) => c.init.headers['X-Goog-FieldMask'].includes('places.photos')),
  )
  assert.equal(result.slots[0].stop.googlePhoto.authors[0].name, '検証撮影者')
  assert.equal(result.slots[1].stop, null)
  assert.equal(result.slots[2].stop.googlePhoto, undefined)
  assert.doesNotMatch(JSON.stringify(result), /secret|photos\/reference/)
  assert.equal(
    decodeRestStopResult({ ...result, mode: 'sample' }).slots[0].stop.googlePhoto,
    undefined,
  )
})

test('ordinary cars skip restricted stops before route checks and keep the next eligible choice', async () => {
  for (const name of [
    '泉大津大型専用パーキングエリア',
    '検証SA（大型車 専用）',
    '検証 トラック専用休憩所',
    '休憩エリア（バス・トラックのみ）',
    'トラック駐車場 普通車利用不可',
    '休憩施設 大型車両限定',
    'Parking – Trucks Only',
  ]) {
    const f = fixture({
      duration: 3600,
      places: (p) => [
        { ...p, id: 'restricted-1800', displayName: { text: name } },
        { ...p, id: 'second-1800', displayName: { text: '一般車両は進入禁止' } },
        { ...p, displayName: { text: '検証PA 大型車も利用可' } },
      ],
    })
    const result = await findRestStops(query, f.config)
    assert.equal(result.slots[0].stop?.name, '検証PA 大型車も利用可')
    assert.deepEqual(
      f.calls.flatMap((c) => c.body.intermediates?.map((i) => i.placeId) ?? []),
      ['place-1800'],
    )
    result.slots[0].stop.name = name
    assert.equal(decodeRestStopResult(result).slots[0].status, 'none')
  }
})
