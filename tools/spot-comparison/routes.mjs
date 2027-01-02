import { samePlace } from '../../src/domain/placeIdentity.ts'
import { durationRange } from '../../src/domain/driveSearch.ts'
import { balanceHobbyCandidates, searchHobbies } from '../../src/domain/hobbyBalance.ts'
import { railStation } from '../../src/domain/railStations.ts'
import { balancePreferenceCandidates } from '../../src/domain/preferenceBalance.ts'
import { PREFERENCE_PURPOSE } from '../../src/domain/preferenceQuery.ts'

const ENDPOINT = 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix'
/** At most one bounded matrix per batch. No geometry, retries or persistent storage. */
export async function addDrivingTimes(
  spots,
  query,
  {
    apiKey = '',
    demo = false,
    fetcher = fetch,
    now = Date.now,
    candidateLimit = 20,
    routeChecks,
  } = {},
) {
  if (!query.drive) return { spots, excluded: 0 }
  if (!Number.isSafeInteger(candidateLimit) || candidateLimit < 1 || candidateLimit > 50)
    throw new Error('Invalid routing candidate limit')
  // Only the place identity and route are shared between batches. Attach the
  // latest approved evidence to previously checked routes, even if too far away.
  const retained = []
  const pending = []
  for (const spot of spots) {
    const known = routeChecks?.find((entry) => samePlace(spot, entry))
    if (known) retained.push({ ...spot, travel: known.travel })
    else pending.push(spot)
  }
  const personal = query.purpose === PREFERENCE_PURPOSE
  const candidates = personal
    ? balancePreferenceCandidates(pending, Math.ceil(candidateLimit / 2)).slice(0, candidateLimit)
    : pending.slice(0, candidateLimit)
  const [min, max] = durationRange(query.drive.duration)
  const checkedAt = new Date(now()).toISOString()
  const expiresAt = new Date(Date.parse(checkedAt) + 600000).toISOString()
  let travel = candidates.map(() => ({ status: 'unconfirmed' }))
  if (demo)
    travel = candidates.map((_, i) => ({
      status: 'sample',
      durationSeconds: (min + ((max - min) * (i + 1)) / (candidateLimit + 1)) * 60,
      distanceMeters: (i + 1) * 10000,
      checkedAt,
      expiresAt,
    }))
  else if (apiKey && candidates.length) {
    const station = railStation(query.stationId)
    const center = query.location ?? station
    if (center) {
      try {
        const response = await fetcher(ENDPOINT, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask':
              'originIndex,destinationIndex,status,condition,duration,distanceMeters',
          },
          body: JSON.stringify({
            origins: [
              {
                waypoint: { location: { latLng: { latitude: center.lat, longitude: center.lng } } },
                routeModifiers: {
                  avoidFerries: true,
                  ...(query.drive.road === '一般道でゆっくり' ? { avoidHighways: true } : {}),
                },
              },
            ],
            destinations: candidates.map((spot) => ({
              waypoint: { address: `日本 ${spot.area} ${spot.event?.venue ?? spot.name}` },
            })),
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_UNAWARE',
            languageCode: 'ja',
            regionCode: 'jp',
          }),
        })
        if (!response.ok) throw new Error('Routes unavailable')
        const text = await response.text()
        if (text.length > 65536) throw new Error('Route response too large')
        const rows = JSON.parse(text)
        if (!Array.isArray(rows) || rows.length > candidates.length)
          throw new Error('Invalid routes')
        const seen = new Set()
        for (const row of rows) {
          const i = row.destinationIndex ?? 0
          if (
            (row.originIndex ?? 0) !== 0 ||
            !Number.isInteger(i) ||
            i < 0 ||
            i >= candidates.length ||
            seen.has(i)
          )
            throw new Error('Invalid route index')
          seen.add(i)
          if (
            !row.status ||
            (row.status.code ?? 0) !== 0 ||
            row.condition !== 'ROUTE_EXISTS' ||
            !/^\d+(\.\d+)?s$/.test(row.duration ?? '') ||
            !Number.isFinite(row.distanceMeters) ||
            row.distanceMeters < 0 ||
            row.distanceMeters > 3000000
          )
            continue
          const seconds = Number(row.duration.slice(0, -1))
          if (seconds > 172800) continue
          travel[i] = {
            status: 'calculated',
            durationSeconds: seconds,
            distanceMeters: row.distanceMeters,
            checkedAt,
            expiresAt,
          }
        }
      } catch {
        // Never synthesize driving times or expose a provider error containing request details.
        travel = candidates.map(() => ({ status: 'unconfirmed' }))
      }
    }
  }
  const fresh = candidates.map((spot, i) => ({ ...spot, travel: travel[i] }))
  routeChecks?.push(...fresh)
  const withinRange = ({ travel: time }) =>
    time.status === 'unconfirmed' ||
    (time.durationSeconds >= min * 60 && time.durationSeconds <= max * 60)
  const prior = retained.filter(withinRange)
  const added = fresh.filter(withinRange)
  // Fill only the remaining slots for ordinary searches. Personal searches have
  // one shared allowance for each category across both batches.
  const hobbies = searchHobbies(query.drive)
  return {
    spots: personal
      ? balancePreferenceCandidates([...prior, ...added], 5)
      : [
          ...balanceHobbyCandidates(prior, hobbies),
          ...balanceHobbyCandidates(added, hobbies),
        ].slice(0, 10),
    excluded: retained.length + fresh.length - prior.length - added.length,
  }
}
