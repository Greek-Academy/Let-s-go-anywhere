import { isNativeApp } from '../platform/runtime'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import { decodeSearchPlacePhoto, type SearchPlacePhoto } from '../domain/placePhoto'

interface PhotoQuery {
  name: string
  area: string
  hasCover: boolean
}

export async function requestDetailPhotos(
  query: PhotoQuery,
  signal: AbortSignal,
): Promise<SearchPlacePhoto[]> {
  const options = {
    method: 'POST',
    body: JSON.stringify(query),
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  }
  let response: Response
  if (publicSearchOrigin) {
    const { publicSearchFetch } = await import('../firebase/publicSearch')
    response = await publicSearchFetch('detail-photos', options)
  } else {
    if (
      !import.meta.env.DEV ||
      isNativeApp ||
      !['localhost', '127.0.0.1'].includes(location.hostname)
    )
      return []
    const status = await fetch('/api/spot-search/comparison-status', {
      signal: options.signal,
      cache: 'no-store',
    })
    if (!status.ok || !status.headers.get('content-type')?.includes('application/json')) return []
    const { token, demo } = await status.json()
    if (demo !== false || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return []
    response = await fetch('/api/spot-search/detail-photos', {
      ...options,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Pilot-Token': token },
    })
  }
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return []
  const result = await response.json()
  if (!Array.isArray(result?.photos) || result.photos.length > 5) return []
  return result.photos.flatMap((value: unknown) => {
    const photo = decodeSearchPlacePhoto(value)
    return photo ? [photo] : []
  })
}
