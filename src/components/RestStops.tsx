import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { App as NativeApp } from '@capacitor/app'
import { isNativeApp } from '../platform/runtime'
import type { WebSpot, WebSearchResult } from '../domain/webSearch'
import type { RouteQuery } from '../domain/routeComparison'
import { restStopLabels, restStopsAreFresh } from '../domain/restStops'
import type { RestStop, RestStopResult } from '../domain/restStops'
import { railStation, stationLabel } from '../domain/railStations'
import { sameCenter } from '../domain/discoveryLocation'
import { locationLifetime } from '../domain/nearbyStations'
import { travelTimeLabel } from '../domain/driveSearch'
import { useDiscoveryLocation } from '../state/DiscoveryLocationState'
import { cachedRestStops, requestRestStops } from '../state/restStopCache'
import { PrimaryButton } from './ui'
import { SpotIllustration } from './SpotIllustration'
import { ExternalModal } from './ExternalLinkModal'
import { searchDate } from './WebSpotCard'
import './restStops.css'

export function RestStops({ spot, query }: { spot: WebSpot; query?: WebSearchResult['query'] }) {
  const gps = useDiscoveryLocation()
  const station = railStation(query?.stationId)
  // A saved place without its search origin must not silently use another search's origin.
  const fix =
    query?.location && gps.fix && sameCenter(query.location, gps.fix.center) ? gps.fix : null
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
    <RestStopPanel
      key={JSON.stringify(request)}
      query={request}
      originExpiresAt={fix ? fix.timestamp + locationLifetime : undefined}
      originLabel={station ? stationLabel(station) : '検索に使った現在地の周辺'}
    />
  )
}
function RestStopArtwork({ stop }: { stop: RestStop }) {
  if (stop.kind === 'cafe') return <SpotIllustration kind="cafe" compact />
  return (
    <span
      className="rest-stop-art"
      role="img"
      aria-label={`${restStopLabels[stop.kind]}のイメージイラスト（実際の場所の写真ではありません）`}
    >
      <svg viewBox="0 0 320 140" aria-hidden="true">
        <path d="M0 0h320v140H0z" fill="#e8f1e9" />
        <path d="M0 85 65 32l60 47 66-57 75 64 54-36v90H0z" fill="#bed8c4" />
        <path d="M0 114h320v26H0z" fill="#91aaa6" />
        <path d="M0 127h320" stroke="#fff" strokeWidth="3" strokeDasharray="18 14" />
        <rect x="104" y="59" width="115" height="53" rx="3" fill="#fff8e8" />
        <path d="m94 59 30-29h76l30 29z" fill="#52897a" />
        <path d="M147 78h24v34h-24z" fill="#c69970" />
        <path d="M115 76h22v20h-22zM183 76h22v20h-22z" fill="#a2c5d1" />
        <path d="M65 76v37" stroke="#52897a" strokeWidth="6" />
        <rect x="46" y="43" width="39" height="35" rx="6" fill="#397e76" />
        <text x="65" y="68" textAnchor="middle" fill="white" fontSize="25" fontWeight="bold">
          P
        </text>
        <path d="M265 70v43" stroke="#90765c" strokeWidth="6" />
        <circle cx="265" cy="62" r="22" fill="#729f74" />
      </svg>
      <span className="rest-stop-art-caption">施設種別のイメージ</span>
    </span>
  )
}
function RestStopPanel({
  query,
  originLabel,
  originExpiresAt,
}: {
  query: RouteQuery | null
  originLabel: string
  originExpiresAt?: number
}) {
  const navigate = useNavigate()
  const [result, setResult] = useState<RestStopResult | null>(() =>
    query ? (cachedRestStops(query)?.result ?? null) : null,
  )
  const [pending, setPending] = useState<Promise<RestStopResult> | null>(() =>
    query ? (cachedRestStops(query)?.pending ?? null) : null,
  )
  const [error, setError] = useState('')
  const [external, setExternal] = useState<RestStop | null>(null)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!pending) return
    let active = true
    void pending
      .then((response) => {
        if (active) setResult(response)
      })
      .catch((e: unknown) => {
        if (active && !(e instanceof Error && e.name === 'AbortError'))
          setError(
            e instanceof Error && e.name !== 'TimeoutError'
              ? e.message
              : '休憩候補を取得できませんでした。時間をおいて再度お試しください。',
          )
      })
      .finally(() => {
        if (active) setPending(null)
      })
    // Navigation keeps the in-flight lookup in memory, so reopening does not pay twice.
    return () => {
      active = false
    }
  }, [pending])
  useEffect(() => {
    const clear = () => {
      setPending(null)
      setResult(null)
      setError('')
      setExternal(null)
    }
    window.addEventListener('pagehide', clear)
    window.addEventListener('driveplus-search-session-change', clear)
    return () => {
      window.removeEventListener('pagehide', clear)
      window.removeEventListener('driveplus-search-session-change', clear)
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
  const fresh = Boolean(result && restStopsAreFresh(result))
  const incomplete = Boolean(result?.slots.some((slot) => slot.status === 'unavailable'))
  const load = () => {
    if (!query || pending) return
    setError('')
    setResult(null)
    setPending(requestRestStops(query, incomplete, originExpiresAt))
  }
  return (
    <section className="rest-stops" aria-label="道中のひと休み" aria-busy={Boolean(pending)}>
      <div className="rest-stops-heading">
        <span aria-hidden="true">ひと息ついて、また出発</span>
        <h2>道中のひと休み</h2>
      </div>
      {query ? (
        <>
          <p className="rest-stop-endpoints">
            {originLabel} → {query.destination.name}
          </p>
          <p className="small muted">
            出発地から約30分ごとを目安に、車で立ち寄れる休憩候補を探します。
            {query.avoidHighways ? '高速道路を避ける条件です。' : ''}
          </p>
          {(!fresh || pending || incomplete) && (
            <PrimaryButton variant="secondary" disabled={Boolean(pending)} onClick={load}>
              {pending
                ? '経路と休憩候補を確認中…'
                : incomplete
                  ? '休憩候補を再取得'
                  : result
                    ? '休憩候補を更新'
                    : '道中の休憩候補を探す'}
            </PrimaryButton>
          )}
        </>
      ) : (
        <>
          <p className="notice">
            検索に使った出発地を確認できません。現在地または駅を選んで検索すると、道中の休憩候補を確認できます。
          </p>
          <PrimaryButton variant="secondary" onClick={() => navigate('/discover')}>
            出発地を選ぶ
          </PrimaryButton>
        </>
      )}
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      <div aria-live="polite">
        {result && !fresh && (
          <p className="notice">休憩候補の取得から10分が経過しました。更新して確認してください。</p>
        )}
        {result && fresh && (
          <>
            {result.mode === 'sample' && (
              <p className="notice">操作確認用の架空の休憩候補・所要時間です。</p>
            )}
            <p className="small muted">取得：{searchDate(result.checkedAt)}（日本時間）</p>
            {result.mode === 'live' && (
              <p className="drive-maps-attribution" translate="no">
                Google Maps
              </p>
            )}
            {!result.route ? (
              <p className="notice">車で移動できる経路が見つかりませんでした。</p>
            ) : (
              <>
                <p className="small">
                  {result.route.description ?? '今回取得した車の経路'} · 直行で約
                  {travelTimeLabel(result.route.durationSeconds)}
                </p>
                {result.slots.length === 0 ? (
                  <p className="notice">短い移動のため、途中の休憩候補はありません。</p>
                ) : (
                  <>
                    <p className="small muted">
                      各時間帯で選べる候補です。すべてを順に巡る行程ではありません。時間はそれぞれ1か所だけに立ち寄る場合の目安です。
                    </p>
                    <ol className="rest-stop-list">
                      {result.slots.map((slot) => (
                        <li
                          key={slot.targetSeconds}
                          className={slot.stop ? 'rest-stop-card' : 'rest-stop-empty'}
                        >
                          <p className="rest-stop-marker">
                            出発から約{travelTimeLabel(slot.targetSeconds)}の区間
                          </p>
                          {slot.stop ? (
                            <>
                              <RestStopArtwork stop={slot.stop} />
                              <div className="rest-stop-content">
                                <p className="small muted">{restStopLabels[slot.stop.kind]}</p>
                                <h3>{slot.stop.name}</h3>
                                <p className="rest-stop-time">
                                  出発地から車で約{travelTimeLabel(slot.stop.fromOriginSeconds)}
                                </p>
                                <p className="small">
                                  {slot.stop.detourSeconds < 60
                                    ? '直行とほぼ同じ運転時間で立ち寄れる候補です。'
                                    : `立ち寄りによる運転時間の増加は約${travelTimeLabel(slot.stop.detourSeconds)}です。`}
                                  {slot.stop.kind === 'cafe'
                                    ? 'カフェとして登録されています。'
                                    : '途中でひと息つく休憩施設の候補です。'}
                                </p>
                                <p className="small">
                                  ここから目的地まで：車で約
                                  {travelTimeLabel(slot.stop.remainingSeconds)}
                                </p>
                                <p className="small muted">
                                  駐車場・トイレ・営業時間・料金：未確認
                                </p>
                                <button
                                  type="button"
                                  className="text-button rest-stop-map"
                                  onClick={() => setExternal(slot.stop)}
                                >
                                  地図・経路と施設情報を確認
                                </button>
                                {slot.stop.attributions.map((name, i) => (
                                  <p className="small muted" key={i}>
                                    提供：{name}
                                  </p>
                                ))}
                              </div>
                            </>
                          ) : (
                            <p className="small">
                              {slot.status === 'unavailable'
                                ? 'この区間の情報を取得できませんでした。'
                                : '立ち寄りやすい休憩候補は見つかりませんでした。'}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
      {query && (
        <p className="small muted">
          所要時間は交通状況・休憩時間を含まない目安です。車の入口とSA・PAの進行方向は地図で確認してください。取得時に出発地・目的地と道中の位置をGoogleへ送ります。結果はこのアプリを開いている間、10分間再利用します。保存・共有には含めません。
        </p>
      )}
      {external && (
        <ExternalModal
          title={external.name}
          request={{ type: 'research', url: external.mapsUrl, comparison: true }}
          onClose={() => setExternal(null)}
        />
      )}
    </section>
  )
}
