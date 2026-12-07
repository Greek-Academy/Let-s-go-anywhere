import { useHiddenSpots } from '../hooks/useHiddenSpots'
import { WebSpotSeason } from './WebSpotSeason'
import { WebSpotFacts } from './WebSpotFacts'
import { providerNames } from '../domain/recommendations'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Heart, ExternalLink, Sparkles, EyeOff } from 'lucide-react'
import { PREFERENCE_CARD_LABEL } from '../domain/preferenceQuery'
import { SpotIllustration } from './SpotIllustration'
import { spotIllustrationKind } from '../data/spotIllustrations'
import type { WebSpot } from '../domain/webSearch'
import { sameWebSpot } from '../domain/webSearch'
import { useApp } from '../state/AppState'
import { useWebSearch } from '../state/WebSearchState'
import { ExternalModal } from './ExternalLinkModal'
import { Tag } from './ui'

export function WebSpotImage({
  spot,
  className = '',
  compact = false,
  eager = false,
}: {
  spot: WebSpot
  className?: string
  compact?: boolean
  eager?: boolean
}) {
  return (
    <SpotIllustration
      kind={spotIllustrationKind(spot)}
      className={`web-spot-image ${className}`}
      compact={compact}
      eager={eager}
    />
  )
}
export function WebSpotStatus({ spot }: { spot: WebSpot }) {
  return (
    <Tag tone={spot.mode === 'sample' ? 'peach' : 'mint'}>
      {spot.mode === 'sample' ? '架空の検索サンプル' : 'Web検索・内容未確認'}
    </Tag>
  )
}
export function WebSpotLabels({ spot, personal = false }: { spot: WebSpot; personal?: boolean }) {
  if (!personal && !spot.hobby && !spot.matchedActivities?.length) return null
  return (
    <span className="web-spot-labels">
      {personal ? (
        <span className="web-spot-hobby personal-recommendation-label">
          <Sparkles size={13} aria-hidden="true" /> {PREFERENCE_CARD_LABEL}
        </span>
      ) : spot.hobby ? (
        <span className="web-spot-hobby" aria-label={`この候補に反映した趣味：${spot.hobby}`}>
          {spot.hobby}
        </span>
      ) : null}
      {spot.matchedActivities?.map((activity) => (
        <span
          key={activity}
          className="web-spot-mood"
          aria-label={`この候補に反映した気分：${activity}`}
        >
          {activity}
        </span>
      ))}
    </span>
  )
}
export function WebSpotSource({ spot }: { spot: WebSpot }) {
  const [url, setUrl] = useState<string | null>(null)
  const sources = spot.recommendations ?? [{ provider: null, sourceUrl: spot.sourceUrl }]
  return (
    <>
      {sources.map((source) =>
        source.provider === 'gemini' ? (
          <a
            key={source.provider}
            className="text-button web-source"
            href={source.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${spot.name}のGeminiの出典を確認`}
          >
            <ExternalLink size={14} aria-hidden="true" />
            Geminiの出典：{new URL(source.sourceUrl).hostname}
          </a>
        ) : (
          <button
            key={source.provider ?? 'legacy'}
            className="text-button web-source"
            onClick={() => setUrl(source.sourceUrl)}
            aria-label={`${spot.name}の${source.provider ? providerNames[source.provider] + 'の' : ''}出典を確認`}
          >
            <ExternalLink size={14} aria-hidden="true" />
            {source.provider ? providerNames[source.provider] + 'の' : ''}出典：
            {new URL(source.sourceUrl).hostname}
          </button>
        ),
      )}
      {url && (
        <ExternalModal
          title={spot.name}
          request={{ type: 'research', url, comparison: Boolean(spot.recommendations) }}
          onClose={() => setUrl(null)}
        />
      )}
    </>
  )
}
export function searchDate(value: string): string {
  return new Date(value).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
export function WebSpotCard({ spot, personal = false }: { spot: WebSpot; personal?: boolean }) {
  const navigate = useNavigate()
  const { state, storageProtected } = useApp()
  const { toggleSaved } = useWebSearch()
  const { hide, disabled } = useHiddenSpots()
  const saved = state.savedWebSpots.some((s) => sameWebSpot(s, spot))
  return (
    <article className="event-card web-spot-card">
      <button
        className="event-photo-button"
        data-focus-key={`web-spot:${spot.id}`}
        aria-label={`${spot.name}の詳細を見る`}
        onClick={() => navigate(`/web-spots/${spot.id}`, { state: { personal } })}
      >
        <WebSpotImage spot={spot} className="event-photo" />
      </button>
      <button
        className={`save-heart ${saved ? 'saved' : ''}`}
        disabled={storageProtected}
        aria-label={`${spot.name}を${saved ? '保存解除' : '保存'}`}
        aria-pressed={saved}
        onClick={() => toggleSaved(spot)}
      >
        <Heart size={20} fill={saved ? 'currentColor' : 'none'} strokeWidth={1.8} />
      </button>
      <div className="event-card-body">
        <button
          className="card-title-button"
          onClick={() => navigate(`/web-spots/${spot.id}`, { state: { personal } })}
        >
          <WebSpotLabels spot={spot} personal={personal} />
          <h3>{spot.name}</h3>
        </button>
        <WebSpotFacts spot={spot} compact />
        <WebSpotSeason spot={spot} compact />
        <div className="web-spot-actions">
          <button
            className="text-button hide-spot-button"
            disabled={disabled}
            aria-label={`${spot.name}を今後表示しない`}
            onClick={() => {
              void hide(spot)
            }}
          >
            <EyeOff size={14} />
            今後表示しない
          </button>
        </div>
      </div>
    </article>
  )
}
