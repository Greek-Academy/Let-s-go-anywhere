import { PilotError } from '../spot-research/core.mjs'
import { decodePlaceRating } from '../../src/domain/placeRating.ts'
import { decodePlacePhoto, decodeSearchPlacePhoto } from '../../src/domain/placePhoto.ts'
import municipalityData from './gsi-municipalities.json' with { type: 'json' }

const endpoint = 'https://places.googleapis.com/v1/places:searchText'
const photoFields =
  'places.id,places.displayName,places.addressComponents,places.location,places.types,places.photos'
const ratingFields =
  photoFields + ',places.rating,places.userRatingCount,places.googleMapsUri,places.attributions'
const normalize = (s) =>
  typeof s === 'string'
    ? s
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[\s・「」『』]/gu, '')
    : ''

function address(place) {
  const components = Array.isArray(place?.addressComponents) ? place.addressComponents : []
  const part = (type) => components.find((c) => Array.isArray(c?.types) && c.types.includes(type))
  return {
    country: part('country')?.shortText,
    prefecture: normalize(part('administrative_area_level_1')?.longText),
    municipality: normalize(part('locality')?.longText),
  }
}

function sameNameInJapan(spot, place) {
  return (
    Boolean(normalize(spot.name)) &&
    normalize(spot.name) === normalize(place?.displayName?.text) &&
    address(place).country === 'JP'
  )
}

function matchesArea(spot, prefecture, municipality) {
  const area = normalize(spot.area)
  return (
    Boolean(prefecture && municipality) &&
    /[市区町村]$/u.test(municipality) &&
    area.includes(prefecture) &&
    area.includes(municipality)
  )
}

/** Exact name plus prefecture and municipality. Never guess from rank or proximity. */
export function matchesRatingPlace(spot, place) {
  const { prefecture, municipality } = address(place)
  return sameNameInJapan(spot, place) && matchesArea(spot, prefecture, municipality)
}

const municipalities = Object.fromEntries(
  Object.entries(municipalityData.municipalities).map(([code, value]) => [
    code,
    value.split(',').map(normalize),
  ]),
)

function needsLocationMatch(spot, place) {
  if (!sameNameInJapan(spot, place)) return false
  const { prefecture, municipality } = address(place)
  const area = normalize(spot.area)
  // Missing is different from contradictory: never override an explicit other address.
  if ((prefecture && !area.includes(prefecture)) || (municipality && !area.includes(municipality)))
    return false
  if (prefecture && municipality) return false
  if (!Object.values(municipalities).some(([pref, city]) => matchesArea(spot, pref, city)))
    return false
  const types = Array.isArray(place.types) ? place.types : []
  if (!types.some((type) => ['natural_feature', 'lake', 'mountain_peak'].includes(type)))
    return false
  if (types.some((type) => ['parking', 'restaurant', 'cafe', 'lodging', 'store'].includes(type)))
    return false
  const { latitude, longitude } = place.location ?? {}
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= 20 &&
    latitude <= 46 &&
    longitude >= 122 &&
    longitude <= 154
  )
}

async function limitedJson(response) {
  if (!response.ok || !response.body) throw new Error('unavailable')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let body = ''
  let bytes = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 256_000) throw new Error('oversized')
      body += decoder.decode(value, { stream: true })
    }
    return JSON.parse(body + decoder.decode())
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function withAbort(task, signal) {
  if (signal.aborted) throw new Error('timeout')
  let abort
  const stopped = new Promise((_, reject) => {
    abort = () => reject(new Error('timeout'))
    signal.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([task(), stopped])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

// A media request is only made for a photo of the matched place. Provider references
// and API keys never leave this request, even when one image cannot be loaded.
export async function fetchPlacePhoto(place, photo, { apiKey, fetcher, signal, usage }) {
  if (!photo || typeof place.id !== 'string' || !/^[\w-]{5,200}$/.test(place.id)) return
  try {
    if (
      typeof photo.name !== 'string' ||
      photo.name.length > 4000 ||
      !new RegExp(`^places/${place.id}/photos/[A-Za-z0-9_-]+$`).test(photo.name)
    )
      return
    const attribution = decodePlacePhoto({
      imageUrl: 'https://lh3.googleusercontent.com/placeholder',
      sourceUrl: photo.googleMapsUri,
      authors: (photo.authorAttributions ?? []).map((a) => ({
        name: a.displayName,
        url: a.uri,
        avatar: a.photoUri,
      })),
    })
    const data = await withAbort(async () => {
      if (usage) usage.photoAttempted++
      return limitedJson(
        await fetcher(
          `https://places.googleapis.com/v1/${photo.name}/media?maxWidthPx=960&skipHttpRedirect=true`,
          { headers: { 'X-Goog-Api-Key': apiKey }, redirect: 'error', signal },
        ),
      )
    }, signal)
    const now = Date.now()
    const googlePhoto = decodeSearchPlacePhoto(
      {
        ...attribution,
        imageUrl: data.photoUri,
        checkedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 600_000).toISOString(),
      },
      now,
    )
    if (!googlePhoto || signal.aborted) throw new Error('unavailable')

    if (usage) usage.photoMatched++
    return googlePhoto
  } catch {
    if (usage) usage.photoFailed++
    return undefined
  }
}

function createPlaceLookup({ apiKey, fetcher, signal, usage }, fields) {
  // The optional public geocoder is used serially, within the same overall deadline.
  let locationQueue = Promise.resolve()
  function matchByLocation(spot, place) {
    const task = locationQueue.then(() =>
      withAbort(async () => {
        if (usage) usage.locationChecks++
        const url = new URL('https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress')
        // Only the public place's position from Google, never the user's position or AI coordinates.
        url.searchParams.set('lat', String(place.location.latitude))
        url.searchParams.set('lon', String(place.location.longitude))
        const data = await limitedJson(await fetcher(url.href, { redirect: 'error', signal }))
        const code = data?.results?.muniCd
        const region =
          typeof code === 'string' && /^\d{4,5}$/.test(code)
            ? municipalities[code.padStart(5, '0')]
            : undefined
        if (!region || !matchesArea(spot, ...region) || signal.aborted) return undefined
        if (usage) usage.locationMatched++
        return place
      }, signal),
    )
    locationQueue = task.catch(() => {})
    return task
  }
  return async (spot) => {
    const data = await withAbort(
      async () =>
        limitedJson(
          await fetcher(endpoint, {
            method: 'POST',
            redirect: 'error',
            signal,
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': apiKey,
              'X-Goog-FieldMask': fields,
            },
            body: JSON.stringify({
              textQuery: `${spot.name} ${spot.area}`,
              languageCode: 'ja',
              regionCode: 'JP',
              pageSize: 5,
            }),
          }),
        ),
      signal,
    )
    const places = Array.isArray(data?.places) ? data.places : []
    const matches = places.filter((p) => matchesRatingPlace(spot, p))
    const unresolved = places.filter((p) => needsLocationMatch(spot, p))
    return matches.length === 1 && unresolved.length === 0
      ? matches[0]
      : matches.length === 0 && unresolved.length === 1
        ? await matchByLocation(spot, unresolved[0])
        : undefined
  }
}

export function validateDetailPhotoQuery(input) {
  const valid = (s) =>
    typeof s === 'string' && s.trim() && s.length <= 300 && !/[\u0000-\u001f\u007f]/u.test(s)
  if (
    !valid(input?.name) ||
    !valid(input.area) ||
    typeof input.hasCover !== 'boolean' ||
    Object.keys(input).some((key) => !['name', 'area', 'hasCover'].includes(key))
  )
    throw new PilotError('input', '場所の名前と所在地を確認してください。', 400)
  return { name: input.name.trim(), area: input.area.trim(), hasCover: input.hasCover }
}

/** Fetch the gallery only after opening a detail page. No saved photo handles or retries. */
export async function findDetailPhotos(
  input,
  { apiKey, demo = false, fetcher = fetch, signal, timeoutMs = 8000 } = {},
) {
  const query = validateDetailPhotoQuery(input)
  if (demo || !apiKey) return { photos: [] }
  const deadline = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])])
  const options = { apiKey, fetcher, signal: deadline }
  const place = await createPlaceLookup(options, photoFields)(query).catch(() => null)
  if (!Array.isArray(place?.photos)) return { photos: [] }
  const seen = new Set()
  const selected = place.photos
    .filter((photo) => {
      if (!photo?.name || seen.has(photo.name)) return false
      seen.add(photo.name)
      return true
    })
    .slice(query.hasCover ? 1 : 0, 5)
  const photos = await Promise.all(selected.map((photo) => fetchPlacePhoto(place, photo, options)))
  return { photos: photos.filter(Boolean) }
}

/** Final candidates only: one place lookup and at most one photo each, no retries or persistence. */
export async function addPlaceRatings(
  spots,
  { apiKey, demo = false, fetcher = fetch, timeoutMs = 8000 } = {},
) {
  // Only this verified lookup may attach Google content, never a search provider.
  const output = spots.map(({ googleRating: _rating, googlePhoto: _photo, ...spot }) => spot)
  const usage = {
    configured: Boolean(apiKey),
    attempted: 0,
    matched: 0,
    unavailable: 0,
    failed: 0,
    skipped: spots.length,
    locationChecks: 0,
    locationMatched: 0,
    photoAttempted: 0,
    photoMatched: 0,
    photoFailed: 0,
  }
  if (demo || !apiKey || !spots.length) return { spots: output, usage }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let next = 0
  const options = { apiKey, fetcher, signal: controller.signal, usage }
  const lookup = createPlaceLookup(options, ratingFields)
  async function worker() {
    while (next < Math.min(spots.length, 10) && !controller.signal.aborted) {
      const index = next++
      const spot = output[index]
      usage.attempted++
      usage.skipped--
      try {
        const place = await lookup(spot)
        const now = Date.now()
        const googleRating =
          place && typeof place.id === 'string' && /^[\w-]{5,200}$/.test(place.id)
            ? decodePlaceRating(
                {
                  rating: place.rating,
                  count: place.userRatingCount,
                  mapsUrl: place.googleMapsUri,
                  checkedAt: new Date(now).toISOString(),
                  expiresAt: new Date(now + 600_000).toISOString(),
                  attributions:
                    place.attributions === undefined
                      ? []
                      : Array.isArray(place.attributions)
                        ? place.attributions.map((a) => ({ name: a.provider, url: a.providerUri }))
                        : null,
                },
                now,
              )
            : undefined
        if (googleRating && !controller.signal.aborted) {
          output[index] = { ...spot, googleRating }
          usage.matched++
        } else usage.unavailable++
        if (Array.isArray(place?.photos) && !controller.signal.aborted) {
          const photo = await fetchPlacePhoto(place, place.photos[0], options)
          if (photo) output[index].googlePhoto = { ...photo, hasMore: place.photos.length > 1 }
        }
      } catch {
        usage.failed++
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(5, spots.length) }, worker))
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
  return { spots: output, usage }
}
