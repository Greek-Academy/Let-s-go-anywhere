import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { promotedHiddenId } from '../domain/promotedSpots'
import type { matchingPromotedSpots, PromotedSpot } from '../domain/promotedSpots'
import { useApp } from '../state/AppState'
import { usePromotedSpots } from '../state/PromotedSpotsState'
import { SpotIllustration } from './SpotIllustration'
import { Tag } from './ui'
import './promotedSpots.css'

export function PromotedSpotImage({ spot }: { spot: PromotedSpot }) {
  const [failed, setFailed] = useState(false)
  return spot.image && !failed ? (
    <img
      className="promoted-spot-image"
      src={spot.image}
      alt={spot.name}
      onError={() => setFailed(true)}
    />
  ) : (
    <SpotIllustration
      className="promoted-spot-image"
      kind={
        spot.targetActivities.includes('カフェでゆっくりしたい')
          ? 'cafe'
          : spot.targetActivities.includes('おいしいものを食べたい') ||
              spot.targetActivities.includes('ご当地グルメを味わいたい')
            ? 'food'
            : 'outing'
      }
    />
  )
}
export function PromotedSpotStatus() {
  const { loading, error, refresh } = usePromotedSpots()
  if (!loading && !error) return null
  return (
    <div className="promoted-search-status">
      {loading && <p role="status">登録スポットを読み込み中…</p>}
      {error && (
        <>
          <p role="alert" className="notice">
            {error}
          </p>
          <button className="text-button" onClick={refresh}>
            紹介を再読み込み
          </button>
        </>
      )}
    </div>
  )
}
/** Cards are children of the same result list as the ordinary search candidates. */
export function PromotedSpotResults({
  matches,
}: {
  matches: ReturnType<typeof matchingPromotedSpots>
}) {
  const { update, storageProtected } = useApp()
  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)
  return (
    <>
      {(expanded ? matches : matches.slice(0, 6)).map(({ spot, distanceKm }) => (
        <article className="event-card promoted-spot-card" key={spot.id}>
          <button
            className="event-photo-button"
            aria-label={`${spot.name}の紹介詳細を見る`}
            onClick={() => navigate(`/promoted-spots/${spot.id}`)}
          >
            <PromotedSpotImage key={`${spot.id}:${spot.revision}`} spot={spot} />
          </button>
          <div className="event-card-body">
            {spot.sponsored && (
              <div>
                <Tag tone="peach">PR</Tag>
              </div>
            )}
            <button
              className="card-title-button"
              onClick={() => navigate(`/promoted-spots/${spot.id}`)}
            >
              <h3>{spot.name}</h3>
            </button>
            <p className="small muted">
              {spot.area} · 直線距離{distanceKm.toFixed(1)}km
            </p>
            <p className="small muted">車での所要時間は未確認</p>
            <button
              className="text-button small"
              disabled={storageProtected}
              aria-label={`${spot.name}を今後表示しない`}
              onClick={() =>
                update((s) => ({
                  ...s,
                  hiddenEvents: [...new Set([...s.hiddenEvents, promotedHiddenId(spot.id)])],
                }))
              }
            >
              今後表示しない
            </button>
          </div>
        </article>
      ))}
      {!expanded && matches.length > 6 && (
        <button className="text-button" onClick={() => setExpanded(true)}>
          紹介スポットをすべて表示（{matches.length}件）
        </button>
      )}
    </>
  )
}
