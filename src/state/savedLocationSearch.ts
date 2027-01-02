import { decodePlaceLocation } from '../domain/placeLocation'
import type { LocationQuery, PlaceLocation } from '../domain/placeLocation'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import { isNativeApp } from '../platform/runtime'

export async function searchSavedLocation(
  query: LocationQuery,
  signal: AbortSignal,
  automatic = false,
): Promise<PlaceLocation[]> {
  let response: Response
  const options: RequestInit = {
    method: 'POST',
    body: JSON.stringify(query),
    signal,
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
  }
  if (publicSearchOrigin) {
    const { publicSearchFetch } = await import('../firebase/publicSearch')
    response = await publicSearchFetch('saved-location', options)
  } else {
    if (
      !import.meta.env.DEV ||
      isNativeApp ||
      !['localhost', '127.0.0.1'].includes(location.hostname)
    )
      throw new Error(
        'この版には位置検索サーバーを接続していません。登録済みの位置は地図で確認できます。',
      )
    const status = await fetch('/api/spot-search/comparison-status', { signal, cache: 'no-store' })
    if (!status.ok) throw new Error('位置検索サーバーに接続できません。')
    const config = await status.json()
    if (automatic && config.demo !== false) return []
    if (!/^[a-f0-9]{64}$/.test(config.token)) throw new Error('位置検索の接続を確認できません。')
    response = await fetch('/api/spot-search/saved-location', {
      ...options,
      headers: { 'Content-Type': 'application/json', 'X-Pilot-Token': config.token },
    })
  }
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('位置検索サーバーに接続できません。')
  const value = await response.json()
  if (!response.ok)
    throw new Error(
      typeof value.error === 'string' ? value.error : '位置候補を取得できませんでした。',
    )
  if (!Array.isArray(value.candidates) || value.candidates.length > 8)
    throw new Error('位置候補の形式を確認できません。')
  return value.candidates.map(decodePlaceLocation)
}
