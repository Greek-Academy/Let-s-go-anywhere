import { Star, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { WebSpot } from '../domain/webSearch'
import { DriveTravelInfo } from './DriveTravelInfo'
import { decodePlaceRating } from '../domain/placeRating'

export function WebSpotFacts({
  spot,
  compact = false,
  origin,
  saved = false,
}: {
  spot: WebSpot
  compact?: boolean
  origin?: string
  saved?: boolean
}) {
  const [, refresh] = useState(0)
  const rating = decodePlaceRating(spot.googleRating)
  const now = Date.now()
  const expiries: [string, string | undefined][] = [
    ['写真', spot.googlePhoto?.expiresAt],
    ['評価', spot.googleRating?.expiresAt],
    ['所要時間', spot.travel?.status !== 'unconfirmed' ? spot.travel?.expiresAt : undefined],
  ]
  const times = expiries.flatMap(([, stamp]) => (stamp ? [Date.parse(stamp)] : []))
  const next = Math.min(...times.filter((time) => time > now))
  const expired = expiries
    .filter(([, stamp]) => stamp && Date.parse(stamp) <= now)
    .map(([name]) => name)
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const check = () => refresh((n) => n + 1)
    const timer = setTimeout(check, Math.max(0, next - Date.now()))
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [next])
  return (
    <div className="web-spot-facts">
      {rating && (
        <div className="google-place-rating">
          <a
            href={rating.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            aria-label={`${spot.name}のGoogle Mapsの評価：5点中${rating.rating.toFixed(1)}、口コミ${rating.count.toLocaleString('ja-JP')}件（別タブで開く）`}
          >
            <span className="google-rating-value">
              <Star size={15} fill="currentColor" aria-hidden="true" />
              {rating.rating.toFixed(1)}
            </span>
            <span className="google-rating-count">
              （{rating.count.toLocaleString('ja-JP')}件）
            </span>
            <span className="drive-maps-attribution" translate="no">
              Google Maps
            </span>
            <ExternalLink size={12} aria-hidden="true" />
          </a>
          {rating.attributions.map((a) => (
            <a
              className="google-rating-provider"
              key={`${a.name}:${a.url}`}
              href={a.url}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
            >
              {a.name}
            </a>
          ))}
        </div>
      )}
      <DriveTravelInfo
        travel={spot.travel}
        compact={compact}
        showAttribution={!rating}
        origin={origin}
      />
      {!compact && spot.mode === 'live' && (expired.length > 0 || (saved && !spot.travel)) && (
        <p className="spot-expiry small" role="status">
          {saved && <strong>場所は保存されています。</strong>}
          {expired.length > 0
            ? 'Google Mapsの' +
              expired.join('・') +
              'は取得から10分が過ぎたため表示を終了しました。'
            : 'Google Mapsの所要時間・写真・評価は取得から10分間だけ表示し、リストには保存しません。'}
        </p>
      )}
    </div>
  )
}
