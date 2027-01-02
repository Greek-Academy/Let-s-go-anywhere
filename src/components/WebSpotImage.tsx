import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { SpotIllustration } from './SpotIllustration'
import { spotIllustrationKind } from '../data/spotIllustrations'
import { decodeSearchPlacePhoto, type PlacePhoto } from '../domain/placePhoto'
import type { WebSpot } from '../domain/webSearch'

export function WebSpotImage({
  spot,
  className = '',
  compact = false,
  eager = false,
  onOpen,
}: {
  spot: WebSpot
  className?: string
  compact?: boolean
  eager?: boolean
  onOpen?: () => void
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [, setExpired] = useState(0)
  const photo =
    spot.mode === 'live' && !compact ? decodeSearchPlacePhoto(spot.googlePhoto) : undefined
  const expiresAt = photo?.expiresAt
  useEffect(() => {
    if (!expiresAt) return
    const timer = window.setTimeout(
      () => setExpired((n) => n + 1),
      Math.max(0, Date.parse(expiresAt) - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [expiresAt])

  function openable(content: ReactNode, buttonClass: string) {
    return onOpen ? (
      <button
        className={buttonClass}
        data-focus-key={`web-spot:${spot.id}`}
        aria-label={`${spot.name}の詳細を見る`}
        onClick={onOpen}
      >
        {content}
      </button>
    ) : (
      content
    )
  }
  if (!photo || photo.imageUrl === failedUrl) {
    return openable(
      <SpotIllustration
        kind={spotIllustrationKind(spot)}
        className={`web-spot-image ${className}`}
        compact={compact}
        eager={eager}
      />,
      'event-photo-button',
    )
  }
  return (
    <span className={`web-spot-image web-spot-photo ${className}`}>
      {openable(
        <img
          src={photo.imageUrl}
          alt={`${spot.name}に登録された写真`}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(photo.imageUrl)}
        />,
        'web-spot-photo-open',
      )}
      <PhotoCredit photo={photo} />
    </span>
  )
}

export function PhotoCredit({ photo }: { photo: PlacePhoto }) {
  return (
    <span className="web-spot-photo-credit">
      <span translate="no" className="web-spot-photo-google">
        Google Maps
      </span>
      {photo.authors.map((author, index) => (
        <a
          key={`${author.url}-${index}`}
          href={author.url}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          {author.name}
        </a>
      ))}
      <a
        href={photo.sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        referrerPolicy="no-referrer"
      >
        写真の出典
      </a>
    </span>
  )
}
