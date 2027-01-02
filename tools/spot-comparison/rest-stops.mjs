import {
  REST_STOP_LIFETIME_MS,
  REST_STOP_MAX_SECONDS,
  restStopTargets,
  decodeRestStopResult,
  excludesPassengerCars,
} from '../../src/domain/restStops.ts'
import { fetchPlacePhoto } from './ratings.mjs'
import { validateRouteQuery } from './route-comparison.mjs'
import { railStation } from '../../src/domain/railStations.ts'
import { PilotError } from '../spot-research/core.mjs'
import {
  decodePolyline,
  distance,
  routePath,
  project,
  seconds,
  timedRoute,
  pointAtTime,
  followsRoute,
} from './rest-stop-geometry.mjs'

const ROUTES = 'https://routes.googleapis.com/directions/v2:computeRoutes'
const PLACES = 'https://places.googleapis.com/v1/places:searchNearby'
const ROUTE_FIELDS =
  'routes.description,routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.duration,routes.legs.endLocation,routes.legs.steps.staticDuration,routes.legs.steps.polyline.encodedPolyline,routes.legs.steps.navigationInstruction.maneuver'
const PLACE_FIELDS =
  'places.id,places.displayName,places.location,places.types,places.businessStatus,places.attributions,places.photos'
const clean = (s, max = 200) =>
  typeof s === 'string' && s.trim() && s.length <= max && !/[\u0000-\u001f\u007f]/u.test(s)
    ? s.trim()
    : null
const latLng = (point) => ({ latitude: point.lat, longitude: point.lng })
const coordinate = (point) => {
  if (
    !point ||
    !Number.isFinite(point.latitude) ||
    !Number.isFinite(point.longitude) ||
    Math.abs(point.latitude) > 90 ||
    Math.abs(point.longitude) > 180
  )
    throw new Error('Missing location')
  return { lat: point.latitude, lng: point.longitude }
}
function sample(now) {
  return {
    mode: 'sample',
    checkedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + REST_STOP_LIFETIME_MS).toISOString(),
    route: { description: 'サンプル道路 経由', durationSeconds: 7200 },
    slots: restStopTargets(7200).map((targetSeconds, i) => ({
      targetSeconds,
      status: 'found',
      stop: {
        id: `sample-rest-${i}`,
        name: ['サンプル道の駅 みどり', 'サンプル森のカフェ', 'サンプル休憩エリア'][i],
        kind: ['roadside-station', 'cafe', 'rest-area'][i],
        fromOriginSeconds: targetSeconds + 120,
        remainingSeconds: 7200 - targetSeconds,
        detourSeconds: 120,
        mapsUrl:
          'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('休憩場所'),
        attributions: [],
      },
    })),
  }
}

/** Explicit lookup only. Geometry stays inside this request; no logs, persistence or retries. */
export async function findRestStops(
  input,
  {
    routesApiKey = '',
    placesApiKey = '',
    demo = false,
    fetcher = fetch,
    now = Date.now,
    signal,
  } = {},
) {
  const query = validateRouteQuery(input)
  const started = now()
  if (demo || query.mode === 'sample') return sample(started)
  if (!routesApiKey || !placesApiKey)
    throw new PilotError(
      'config',
      '休憩候補の接続準備中です。経路・施設検索の設定を確認してください。',
      503,
    )
  const deadline = AbortSignal.any([AbortSignal.timeout(90000), ...(signal ? [signal] : [])])
  const request = async (url, body, key, fields) => {
    deadline.throwIfAborted()
    const response = await fetcher(url, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.any([deadline, AbortSignal.timeout(15000)]),
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': fields,
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error('Provider unavailable')
    const text = await response.text()
    if (text.length > 2_000_000) throw new Error('Response too large')
    const data = JSON.parse(text)
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.error)
      throw new Error('Invalid provider data')
    return data
  }
  const center = query.origin.location ?? railStation(query.origin.stationId)
  const routeBody = {
    origin: { location: { latLng: latLng(center) } },
    destination: { address: `日本 ${query.destination.area} ${query.destination.name}` },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_UNAWARE',
    computeAlternativeRoutes: false,
    routeModifiers: { avoidHighways: query.avoidHighways, avoidFerries: true },
    languageCode: 'ja',
    regionCode: 'jp',
    units: 'METRIC',
    polylineQuality: 'HIGH_QUALITY',
  }
  const result = {
    mode: 'live',
    checkedAt: new Date(started).toISOString(),
    expiresAt: new Date(started + REST_STOP_LIFETIME_MS).toISOString(),
    route: null,
    slots: [],
  }
  let baseline, path, timed, targets, total, destination
  try {
    const data = await request(ROUTES, routeBody, routesApiKey, ROUTE_FIELDS)
    if (data.routes === undefined || (Array.isArray(data.routes) && data.routes.length === 0))
      return result
    if (!Array.isArray(data.routes) || data.routes.length !== 1) throw new Error('Invalid routes')
    baseline = data.routes[0]
    total = seconds(baseline.duration)
    if (total > REST_STOP_MAX_SECONDS)
      throw new PilotError(
        'range',
        '24時間を超える経路です。途中の目的地を選んで、区間ごとに確認してください。',
        422,
      )
    result.route = { description: clean(baseline.description, 300), durationSeconds: total }
    targets = restStopTargets(total)
    if (!targets.length) return result
    if (
      !Number.isFinite(baseline.distanceMeters) ||
      baseline.distanceMeters <= 0 ||
      baseline.legs?.length !== 1
    )
      throw new Error('Incomplete route')
    path = routePath(decodePolyline(baseline.polyline?.encodedPolyline))
    timed = timedRoute(baseline)
    destination = { location: { latLng: latLng(coordinate(baseline.legs[0].endLocation?.latLng)) } }
  } catch (error) {
    if (error instanceof PilotError) throw error
    throw new PilotError(
      'routes',
      '休憩候補のための経路を取得できませんでした。時間をおいて再度お試しください。',
      502,
    )
  }
  const photoByPlace = new Map()
  const findSlot = async (targetSeconds) => {
    const empty = { targetSeconds, status: 'none', stop: null }
    let failed = false
    try {
      const anchor = pointAtTime(timed, targetSeconds)
      const data = await request(
        PLACES,
        {
          includedTypes: ['rest_stop', 'cafe'],
          maxResultCount: 10,
          rankPreference: 'DISTANCE',
          languageCode: 'ja',
          regionCode: 'JP',
          locationRestriction: { circle: { center: latLng(anchor), radius: 3000 } },
        },
        placesApiKey,
        PLACE_FIELDS,
      )
      if (data.places !== undefined && (!Array.isArray(data.places) || data.places.length > 10))
        throw new Error('Invalid places')
      const candidates = (data.places ?? [])
        .flatMap((place) => {
          if (
            !clean(place.id) ||
            !clean(place.displayName?.text) ||
            excludesPassengerCars(place.displayName.text) ||
            place.businessStatus !== 'OPERATIONAL' ||
            !Array.isArray(place.types)
          )
            return []
          let point
          try {
            point = coordinate(place.location)
          } catch {
            return []
          }
          const projection = project(point, path)
          if (projection.distance > 1500 || distance(point, anchor) > 3500) return []
          const name = place.displayName.text.trim()
          const kind = /道の駅/.test(name)
            ? 'roadside-station'
            : place.types.includes('rest_stop')
              ? 'rest-area'
              : place.types.includes('cafe')
                ? 'cafe'
                : null
          if (!kind) return []
          return [{ ...place, name, kind, point, distance: projection.distance }]
        })
        .sort((a, b) => (a.kind === 'cafe') - (b.kind === 'cafe') || a.distance - b.distance)
        .slice(0, 2)
      for (const place of candidates) {
        try {
          const detour = await request(
            ROUTES,
            {
              ...routeBody,
              destination,
              intermediates: [{ placeId: place.id, vehicleStopover: true }],
            },
            routesApiKey,
            ROUTE_FIELDS,
          )
          if (!Array.isArray(detour.routes) || detour.routes.length !== 1) continue
          const via = detour.routes[0]
          if (via.legs?.length !== 2) throw new Error('Incomplete stop route')
          const from = seconds(via.legs[0].duration),
            remaining = seconds(via.legs[1].duration)
          const extra = from + remaining - total
          if (
            Math.abs(from - targetSeconds) > 720 ||
            remaining < 900 ||
            extra > 600 ||
            extra < -120 ||
            !Number.isFinite(via.distanceMeters) ||
            via.distanceMeters <= 0 ||
            Math.abs(seconds(via.duration) - from - remaining) > 5 ||
            via.distanceMeters - baseline.distanceMeters > 5000
          )
            continue
          if (
            distance(coordinate(via.legs[0].endLocation?.latLng), place.point) > 400 ||
            !followsRoute(via, path)
          )
            continue
          const maps = new URL('https://www.google.com/maps/search/')
          maps.searchParams.set('api', '1')
          maps.searchParams.set('query', place.name)
          maps.searchParams.set('query_place_id', place.id)
          if (Array.isArray(place.photos) && place.photos.length)
            photoByPlace.set(place.id, place.photos[0])
          return {
            targetSeconds,
            status: 'found',
            stop: {
              id: place.id,
              name: place.name,
              kind: place.kind,
              fromOriginSeconds: from,
              remainingSeconds: remaining,
              detourSeconds: Math.max(0, extra),
              mapsUrl: maps.href,
              attributions: (Array.isArray(place.attributions) ? place.attributions : [])
                .map((a) => clean(a.provider, 300))
                .filter(Boolean)
                .slice(0, 10),
            },
          }
        } catch {
          failed = true
        }
      }
    } catch {
      failed = true
    }
    return { ...empty, status: failed ? 'unavailable' : 'none' }
  }
  // At most two intervals at once. At most one Places and two route checks per interval.
  let index = 0
  result.slots = new Array(targets.length)
  await Promise.all(
    Array.from({ length: Math.min(2, targets.length) }, async () => {
      while (index < targets.length) {
        const i = index++
        result.slots[i] = await findSlot(targets[i])
      }
    }),
  )
  const ids = new Set()
  let previous = 0
  for (const slot of result.slots) {
    if (!slot.stop) continue
    if (ids.has(slot.stop.id) || slot.stop.fromOriginSeconds < previous + 900) {
      slot.stop = null
      slot.status = 'none'
    } else {
      ids.add(slot.stop.id)
      previous = slot.stop.fromOriginSeconds
    }
  }
  // Only request media for accepted, distinct stops, within one shared budget.
  const stops = result.slots.flatMap(({ stop }) =>
    stop && photoByPlace.has(stop.id) ? [stop] : [],
  )
  if (stops.length) {
    const options = {
      apiKey: placesApiKey,
      fetcher,
      signal: AbortSignal.any([deadline, AbortSignal.timeout(5000)]),
    }
    let next = 0
    await Promise.all(
      Array.from({ length: Math.min(4, stops.length) }, async () => {
        while (next < stops.length && !options.signal.aborted) {
          const stop = stops[next++]
          stop.googlePhoto = await fetchPlacePhoto(stop, photoByPlace.get(stop.id), options)
        }
      }),
    )
  }
  return decodeRestStopResult(result)
}
