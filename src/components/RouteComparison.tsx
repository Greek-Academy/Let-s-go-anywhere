import { useEffect, useRef, useState } from 'react'
import { App as NativeApp } from '@capacitor/app'
import { isNativeApp } from '../platform/runtime'
import { useApp } from '../state/AppState'
import { useDiscoveryLocation } from '../state/DiscoveryLocationState'
import type { WebSearchResult, WebSpot } from '../domain/webSearch'
import { sameCenter } from '../domain/discoveryLocation'
import { railStation, stationLabel } from '../domain/railStations'
import { travelTimeLabel } from '../domain/driveSearch'
import { decodeRouteComparison, routesAreFresh } from '../domain/routeComparison'
import type { RouteComparison as RouteResult, RouteQuery } from '../domain/routeComparison'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import { PrimaryButton } from './ui'
import './routeComparison.css'

const time = (stamp: string) =>
  new Date(stamp).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
async function requestRoutes(query: RouteQuery, signal: AbortSignal) {
  let response: Response
  if (publicSearchOrigin) {
    const { publicSearchFetch } = await import('../firebase/publicSearch')
    response = await publicSearchFetch('routes', {
      method: 'POST',
      body: JSON.stringify(query),
      signal,
    })
  } else {
    const status = await fetch('/api/spot-search/comparison-status', { signal, cache: 'no-store' })
    if (!status.ok || !status.headers.get('content-type')?.includes('application/json'))
      throw new Error('経路・交通情報の接続準備中です。')
    const { token } = await status.json()
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
      throw new Error('経路・交通情報の接続準備中です。')
    response = await fetch('/api/spot-search/routes', {
      method: 'POST',
      signal,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Pilot-Token': token },
      body: JSON.stringify(query),
    })
  }
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('経路・交通情報を取得できませんでした。')
  const data = await response.json()
  if (!response.ok)
    throw new Error(
      typeof data.error === 'string' ? data.error : '経路・交通情報を取得できませんでした。',
    )
  return decodeRouteComparison(data)
}

export function RouteComparison({
  spot,
  query,
}: {
  spot: WebSpot
  query?: WebSearchResult['query']
}) {
  const { state } = useApp()
  const gps = useDiscoveryLocation()
  const station = railStation(
    query?.stationId ?? (!query ? (state.discover.stationId ?? state.profile.stationId) : null),
  )
  const fix =
    gps.fix && (!query?.location || sameCenter(query.location, gps.fix.center)) ? gps.fix : null
  const origin = station ? { stationId: station.id } : fix ? { location: fix.center } : null
  const request: RouteQuery | null = origin
    ? {
        origin,
        destination: { name: spot.event?.venue ?? spot.name, area: spot.area },
        avoidHighways: query?.drive?.road === '一般道でゆっくり',
        mode: spot.mode,
      }
    : null
  return (
    <RoutePanel
      key={JSON.stringify(request)}
      query={request}
      originLabel={station ? stationLabel(station) : '取得した現在地の周辺'}
    />
  )
}

function RoutePanel({ query, originLabel }: { query: RouteQuery | null; originLabel: string }) {
  const [result, setResult] = useState<RouteResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [invalidated, setInvalidated] = useState(false)
  const [, tick] = useState(0)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    const clear = () => {
      controller.current?.abort()
      controller.current = null
      setResult(null)
      setBusy(false)
      setError('')
    }
    window.addEventListener('driveplus-search-session-change', clear)
    window.addEventListener('pagehide', clear)
    return () => {
      controller.current?.abort()
      window.removeEventListener('driveplus-search-session-change', clear)
      window.removeEventListener('pagehide', clear)
    }
  }, [])
  useEffect(() => {
    if (!result) return
    const refresh = () => tick((n) => n + 1)
    const timer = setTimeout(refresh, Math.max(0, Date.parse(result.expiresAt) - Date.now()))
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    const listener = isNativeApp ? NativeApp.addListener('resume', refresh) : null
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      void listener?.then((handle) => handle.remove()).catch(() => {})
    }
  }, [result])
  const fresh = Boolean(result && !invalidated && routesAreFresh(result))
  const load = async () => {
    if (!query || controller.current) return
    const abort = new AbortController()
    controller.current = abort
    setBusy(true)
    setError('')
    setInvalidated(true)
    try {
      const response = await requestRoutes(
        query,
        AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]),
      )
      if (abort.signal.aborted) return
      setResult(response)
      setInvalidated(false)
    } catch (e) {
      if (!abort.signal.aborted)
        setError(
          e instanceof Error && e.name !== 'TimeoutError'
            ? e.message
            : '経路・交通情報を取得できませんでした。時間をおいて更新してください。',
        )
    } finally {
      if (controller.current === abort) {
        controller.current = null
        setBusy(false)
      }
    }
  }
  return (
    <section className="route-comparison" aria-label="車のルート比較" aria-busy={busy}>
      <h2>車のルートを比べる</h2>
      {query ? (
        <>
          <p className="small route-endpoints">
            {originLabel} → {query.destination.name}
          </p>
          {query.avoidHighways && <p className="small muted">高速道路を避ける条件</p>}
          <p className="small muted">
            通常の目安と、今出発する場合の推定時間を最大3ルートで比較できます。
          </p>
          <PrimaryButton variant="secondary" disabled={busy} onClick={() => void load()}>
            {busy ? 'ルートを取得中…' : result ? '交通情報を更新' : 'ルートと交通情報を取得'}
          </PrimaryButton>
        </>
      ) : (
        <p className="notice">
          出発地を確認できません。「見つける」で現在地または駅を選んでから、詳細を開いてください。
        </p>
      )}
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      <div aria-live="polite">
        {result && (
          <>
            {result.mode === 'sample' && (
              <p className="notice">操作確認用の架空のルート・交通情報です。</p>
            )}
            <p className="small muted">
              経路・交通情報の取得時刻：{time(result.checkedAt)}（日本時間）
            </p>
            {result.mode === 'live' && (
              <p className="drive-maps-attribution" translate="no">
                Google Maps
              </p>
            )}
            {!fresh && (
              <p className="notice">
                最新の交通情報ではありません。今出発する場合の時間は更新して確認してください。
              </p>
            )}
            {result.routes.length === 0 ? (
              <p className="notice">車で移動できる経路が見つかりませんでした。</p>
            ) : (
              <>
                {result.routes.length === 1 && (
                  <p className="small muted">
                    取得できた経路は1本です。別のルートは見つかりませんでした。
                  </p>
                )}
                <ol className="route-list">
                  {result.routes.map((route, index) => {
                    const delta =
                      fresh && route.currentSeconds !== null && route.usualSeconds !== null
                        ? (Math.ceil(route.currentSeconds / 60) -
                            Math.ceil(route.usualSeconds / 60)) *
                          60
                        : null
                    return (
                      <li className="route-card" key={route.id}>
                        <h3>ルート{index + 1}</h3>
                        <p className="route-description">
                          {route.description ?? '経由道路の情報は取得できません'}
                        </p>
                        {route.distanceMeters !== null && (
                          <p className="small muted">
                            約{Math.round(route.distanceMeters / 1000)}km
                          </p>
                        )}
                        <dl>
                          <div>
                            <dt>通常の目安</dt>
                            <dd>
                              {route.usualSeconds === null
                                ? '未取得'
                                : `約${travelTimeLabel(route.usualSeconds)}`}
                            </dd>
                          </div>
                          <div className="route-current">
                            <dt>今出発する場合</dt>
                            <dd>
                              {!fresh
                                ? '更新が必要です'
                                : route.currentSeconds === null
                                  ? '交通情報を取得できません'
                                  : `約${travelTimeLabel(route.currentSeconds)}`}
                            </dd>
                          </div>
                        </dl>
                        {delta !== null && (
                          <p className="small route-delta">
                            {delta >= 60
                              ? `通常より約${travelTimeLabel(delta)}長い`
                              : delta <= -60
                                ? `通常より約${travelTimeLabel(-delta)}短い`
                                : '通常の目安とほぼ同じ'}
                          </p>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </>
            )}
          </>
        )}
      </div>
      <p className="small muted">
        通常は現在の交通状況を含まない目安です。今出発する場合は取得時点の交通状況を反映した推定値で、休憩は含みません。5分後には更新が必要です。
      </p>
      <p className="small muted">
        出発地は駅または概略の現在地、目的地は施設名・地域から計算します。車の入口は別途確認してください。取得時に出発地と目的地をGoogleへ送り、結果は保存・共有しません。
      </p>
    </section>
  )
}
