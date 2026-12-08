import { decodeRouteQuery, ROUTE_LIFETIME_MS } from '../../src/domain/routeComparison.ts'
import { railStation } from '../../src/domain/railStations.ts'
import { PilotError } from '../spot-research/core.mjs'

export function validateRouteQuery(value) {
  try {
    return decodeRouteQuery(value)
  } catch {
    throw new PilotError('input', '出発地と目的地を確認してください。', 400)
  }
}
const seconds = (value) => {
  if (typeof value !== 'string' || !/^\d+(\.\d+)?s$/.test(value)) return null
  const n = Number(value.slice(0, -1))
  return n <= 172800 ? n : null
}
/** One Compute Routes request per user action; no AI, persistence, retry or geometry. */
export async function compareRoutes(
  input,
  { apiKey = '', demo = false, fetcher = fetch, now = Date.now } = {},
) {
  const query = validateRouteQuery(input)
  const started = now()
  const stamps = () => ({
    departureAt: new Date(started).toISOString(),
    checkedAt: new Date(now()).toISOString(),
    expiresAt: new Date(started + ROUTE_LIFETIME_MS).toISOString(),
  })
  if (demo || query.mode === 'sample')
    return {
      mode: 'sample',
      ...stamps(),
      routes: [
        {
          id: 'route-1',
          description: 'サンプル高速道路 経由',
          distanceMeters: 120000,
          usualSeconds: 7200,
          currentSeconds: 9000,
        },
        {
          id: 'route-2',
          description: 'サンプル海岸道路 経由',
          distanceMeters: 135000,
          usualSeconds: 8100,
          currentSeconds: 8400,
        },
        {
          id: 'route-3',
          description: 'サンプル山側道路 経由',
          distanceMeters: 145000,
          usualSeconds: 9300,
          currentSeconds: null,
        },
      ],
    }
  if (!apiKey) throw new PilotError('config', '経路・交通情報の接続準備中です。', 503)
  const center = query.origin.location ?? railStation(query.origin.stationId)
  try {
    const response = await fetcher('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      // Workers support manual redirects; reject every non-2xx response below.
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'routes.description,routes.distanceMeters,routes.duration,routes.staticDuration,fallbackInfo',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: center.lat, longitude: center.lng } } },
        destination: { address: `日本 ${query.destination.area} ${query.destination.name}` },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
        computeAlternativeRoutes: true,
        // Omitting departureTime asks for the provider's current time, avoiding a past-time race.
        routeModifiers: { avoidFerries: true, avoidHighways: query.avoidHighways },
        languageCode: 'ja',
        regionCode: 'jp',
        units: 'METRIC',
      }),
    })
    if (!response.ok) throw new Error('Routes unavailable')
    const body = await response.text()
    if (body.length > 65536) throw new Error('Route response too large')
    const data = JSON.parse(body)
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data) ||
      data.error ||
      (data.routes !== undefined && (!Array.isArray(data.routes) || data.routes.length > 4))
    )
      throw new Error('Invalid routes')
    const traffic = !data.fallbackInfo || data.fallbackInfo.routingMode === 'FALLBACK_TRAFFIC_AWARE'
    const routes = (data.routes ?? []).slice(0, 3).map((route, i) => {
      if (!route || typeof route !== 'object' || Array.isArray(route))
        throw new Error('Invalid route')
      return {
        id: `route-${i + 1}`,
        description:
          typeof route.description === 'string' &&
          route.description.trim() &&
          route.description.length <= 300 &&
          !/[\u0000-\u001f\u007f]/u.test(route.description)
            ? route.description.trim()
            : null,
        distanceMeters:
          Number.isFinite(route.distanceMeters) &&
          route.distanceMeters >= 0 &&
          route.distanceMeters <= 3000000
            ? route.distanceMeters
            : null,
        usualSeconds: seconds(route.staticDuration),
        currentSeconds: traffic ? seconds(route.duration) : null,
      }
    })
    return { mode: 'live', ...stamps(), routes }
  } catch {
    throw new PilotError(
      'routes',
      '経路・交通情報を取得できませんでした。時間をおいて更新してください。',
      502,
    )
  }
}
