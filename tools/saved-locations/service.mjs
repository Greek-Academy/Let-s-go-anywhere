import { decodeLocationQuery, decodePlaceLocation } from '../../src/domain/placeLocation.ts'
import { PilotError } from '../spot-research/core.mjs'

export const LOCATION_CACHE_TTL = 30 * 24 * 60 * 60 * 1000
export const locationEndpoint = 'https://nominatim.openstreetmap.org/search'
export function locationQueryKey(input) {
  const query = decodeLocationQuery(input)
  return JSON.stringify([query.name.normalize('NFKC'), query.area.normalize('NFKC')])
}
export async function fetchLocationCandidates(
  input,
  { endpoint = locationEndpoint, fetcher = fetch, now = Date.now } = {},
) {
  const query = decodeLocationQuery(input)
  const url = new URL(endpoint)
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new Error('Invalid location provider')
  url.search = new URLSearchParams({
    q: [query.name, query.area].filter(Boolean).join(', '),
    format: 'jsonv2',
    addressdetails: '1',
    namedetails: '1',
    countrycodes: 'jp',
    limit: '8',
    'accept-language': 'ja',
  }).toString()
  try {
    const response = await fetcher(url.href, {
      headers: {
        'User-Agent':
          'DrivePlus-SavedPlaces/1.0 (https://github.com/Greek-Academy/Let-s-go-anywhere)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
    if (!response.ok) throw new Error('Provider unavailable')
    const body = await response.text()
    if (body.length > 262144) throw new Error('Oversized response')
    const data = JSON.parse(body)
    if (!Array.isArray(data) || data.length > 8) throw new Error('Invalid response')
    const candidates = []
    for (const item of data) {
      // Never turn a municipality, road or postcode centre into a facility pin.
      if (
        !item ||
        ['place', 'boundary', 'highway'].includes(item.category) ||
        ![
          'amenity',
          'tourism',
          'leisure',
          'shop',
          'historic',
          'natural',
          'railway',
          'building',
          'office',
          'man_made',
        ].includes(item.category) ||
        item.address?.country_code !== 'jp' ||
        !item.name
      )
        continue
      try {
        const candidate = decodePlaceLocation({
          provider: 'openstreetmap',
          sourceId: `${item.osm_type}/${item.osm_id}`,
          name: item.namedetails?.['name:ja'] || item.name,
          address: item.display_name,
          latitude: Number(item.lat),
          longitude: Number(item.lon),
          retrievedAt: new Date(now()).toISOString(),
        })
        if (!candidates.some((c) => c.sourceId === candidate.sourceId)) candidates.push(candidate)
      } catch {
        /* Malformed or out-of-country candidates are not map locations. */
      }
    }
    return { candidates }
  } catch {
    throw new PilotError(
      'location',
      '位置候補を取得できませんでした。時間をおいて「再検索」を押してください。',
      502,
    )
  }
}
/** One explicit search at a time, shared cache across users, no automatic retries. */
export function createLocationSearch({
  cache,
  endpoint = locationEndpoint,
  fetcher = fetch,
  now = Date.now,
  demo = false,
} = {}) {
  let busy = false
  let lastStarted = -Infinity
  const memory = new Map()
  return async (input) => {
    let query
    try {
      query = decodeLocationQuery(input)
    } catch {
      throw new PilotError('input', '施設名と所在地を確認してください。', 400)
    }
    if (demo) return { candidates: [] }
    const key = endpoint + locationQueryKey(query)
    const cached = cache ? await cache.get(key) : memory.get(key)
    if (!query.refresh && cached && now() - cached.at < LOCATION_CACHE_TTL) return cached.result
    if (busy || now() - lastStarted < 1100)
      throw new PilotError(
        'busy',
        '位置検索が混み合っています。少し待って再検索してください。',
        429,
      )
    const lease = cache?.reserve ? cache.reserve(now()) : 'memory'
    if (!lease)
      throw new PilotError(
        'busy',
        '位置検索が混み合っています。少し待って再検索してください。',
        429,
      )
    busy = true
    lastStarted = now()
    try {
      const result = await fetchLocationCandidates(query, { endpoint, fetcher, now })
      const entry = { at: now(), result }
      if (cache) await cache.set(key, entry)
      else {
        memory.set(key, entry)
        if (memory.size > 500) memory.delete(memory.keys().next().value)
      }
      return result
    } finally {
      busy = false
      cache?.release?.(lease, now())
    }
  }
}
