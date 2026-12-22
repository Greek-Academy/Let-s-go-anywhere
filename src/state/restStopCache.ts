import { decodeRestStopResult, restStopsAreFresh } from '../domain/restStops'
import type { RestStopResult } from '../domain/restStops'
import type { RouteQuery } from '../domain/routeComparison'
import { publicSearchOrigin } from '../domain/publicSearchConfig'

type Entry = {
  result?: RestStopResult
  pending?: Promise<RestStopResult>
  controller: AbortController
  timer?: ReturnType<typeof setTimeout>
  originExpiresAt?: number
}
const cache = new Map<string, Entry>()
function discard(key: string) {
  const entry = cache.get(key)
  if (!entry) return
  entry.controller.abort()
  clearTimeout(entry.timer)
  cache.delete(key)
}
export function clearRestStopCache() {
  for (const key of cache.keys()) discard(key)
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', clearRestStopCache)
  window.addEventListener('driveplus-search-session-change', clearRestStopCache)
}
export function cachedRestStops(query: RouteQuery): Entry | undefined {
  const key = JSON.stringify(query)
  const entry = cache.get(key)
  if (
    entry &&
    ((entry.result && !restStopsAreFresh(entry.result)) ||
      (entry.originExpiresAt !== undefined && entry.originExpiresAt <= Date.now()))
  ) {
    discard(key)
    return
  }
  return entry
}
export function requestRestStops(
  query: RouteQuery,
  refresh = false,
  originExpiresAt?: number,
): Promise<RestStopResult> {
  const key = JSON.stringify(query)
  const existing = cachedRestStops(query)
  if (existing?.pending) return existing.pending
  if (existing?.result && !refresh) return Promise.resolve(existing.result)
  if (existing) discard(key)
  while (cache.size >= 8) {
    const oldest = cache.keys().next().value!
    discard(oldest)
  }
  const controller = new AbortController()
  const entry: Entry = { controller, originExpiresAt }
  cache.set(key, entry)
  // A late lookup must not extend the original GPS fix's ten-minute lifetime.
  if (originExpiresAt !== undefined)
    entry.timer = setTimeout(
      () => {
        if (cache.get(key) === entry) discard(key)
      },
      Math.max(0, originExpiresAt - Date.now()),
    )
  entry.pending = (async () => {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(100000)])
    try {
      let response: Response
      if (publicSearchOrigin) {
        const { publicSearchFetch } = await import('../firebase/publicSearch')
        response = await publicSearchFetch('rest-stops', {
          method: 'POST',
          body: JSON.stringify(query),
          signal,
        })
      } else {
        const status = await fetch('/api/spot-search/comparison-status', {
          signal,
          cache: 'no-store',
        })
        if (!status.ok || !status.headers.get('content-type')?.includes('application/json'))
          throw new Error('休憩候補の接続準備中です。')
        const { token } = await status.json()
        if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
          throw new Error('休憩候補の接続準備中です。')
        response = await fetch('/api/spot-search/rest-stops', {
          method: 'POST',
          signal,
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'X-Pilot-Token': token },
          body: JSON.stringify(query),
        })
      }
      if (!response.headers.get('content-type')?.includes('application/json'))
        throw new Error('休憩候補を取得できませんでした。')
      const data = await response.json()
      if (!response.ok)
        throw new Error(
          typeof data.error === 'string' ? data.error : '休憩候補を取得できませんでした。',
        )
      const result = decodeRestStopResult(data)
      controller.signal.throwIfAborted()
      entry.result = result
      entry.pending = undefined
      clearTimeout(entry.timer)
      entry.timer = setTimeout(
        () => {
          if (cache.get(key) === entry) discard(key)
        },
        Math.max(
          0,
          Math.min(Date.parse(result.expiresAt), originExpiresAt ?? Infinity) - Date.now(),
        ),
      )
      return result
    } catch (error) {
      if (cache.get(key) === entry) {
        clearTimeout(entry.timer)
        cache.delete(key)
      }
      if (controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError')
      throw error
    }
  })()
  return entry.pending
}
