import { ChevronLeft, ChevronRight, Expand } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { spotIllustrationKind } from '../data/spotIllustrations'
import { decodeSearchPlacePhoto, type SearchPlacePhoto } from '../domain/placePhoto'
import type { WebSpot } from '../domain/webSearch'
import { requestDetailPhotos } from '../state/detailPhotos'
import { Modal } from './ui'
import { SpotIllustration } from './SpotIllustration'
import { PhotoCredit } from './WebSpotImage'
import './placePhotoGallery.css'

export function WebSpotGallery({ spot }: { spot: WebSpot }) {
  const { name, area, mode } = spot
  // Take the cover once per result. Expiry must never trigger a second paid lookup.
  const [cover] = useState(() =>
    mode === 'live' ? decodeSearchPlacePhoto(spot.googlePhoto) : undefined,
  )
  const [photos, setPhotos] = useState<SearchPlacePhoto[]>(cover ? [cover] : [])
  useEffect(() => {
    if (mode !== 'live' || cover?.hasMore === false) return
    const controller = new AbortController()
    const { signal } = controller
    // Defer until the detail page is mounted, including under React Strict Mode.
    const timer = setTimeout(() => {
      void requestDetailPhotos({ name, area, hasCover: Boolean(cover) }, signal)
        .then((images) => {
          if (signal.aborted || !images.length) return
          setPhotos(cover ? [cover, ...images.slice(0, 4)] : images)
        })
        .catch(() => {
          // A failed optional lookup leaves the original image or illustration intact.
        })
    }, 0)
    const clear = () => {
      clearTimeout(timer)
      controller.abort()
      setPhotos([])
    }
    window.addEventListener('pagehide', clear)
    window.addEventListener('driveplus-search-session-change', clear)
    return () => {
      clearTimeout(timer)
      controller.abort()
      window.removeEventListener('pagehide', clear)
      window.removeEventListener('driveplus-search-session-change', clear)
    }
  }, [name, area, mode, cover])
  return (
    <PlacePhotoGallery
      name={name}
      photos={photos}
      fallback={
        <SpotIllustration kind={spotIllustrationKind(spot)} className="web-spot-image" eager />
      }
    />
  )
}

export function PlacePhotoGallery({
  name,
  photos,
  fallback,
}: {
  name: string
  photos: SearchPlacePhoto[]
  fallback: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState<string[]>([])
  const [, refresh] = useState(0)
  const start = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const now = Date.now()
  const available = photos.filter(
    (photo, i) =>
      !failed.includes(photo.imageUrl) &&
      decodeSearchPlacePhoto(photo, now) &&
      photos.findIndex((p) => p.imageUrl === photo.imageUrl || p.sourceUrl === photo.sourceUrl) ===
        i,
  )
  const nextExpiry = Math.min(...available.map((photo) => Date.parse(photo.expiresAt)))
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return
    const update = () => refresh((n) => n + 1)
    const timer = setTimeout(update, Math.max(0, nextExpiry - Date.now()))
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [nextExpiry])
  const count = available.length
  const current = Math.min(index, count - 1)
  const photo = available[current]
  if (!photo) return fallback
  const move = (by: number) => setIndex((current + count + by) % count)
  const frame = (large: boolean) => {
    const image = (
      <img
        key={photo.imageUrl}
        src={photo.imageUrl}
        alt={name + 'に登録された写真'}
        draggable={false}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed((urls) => [...urls, photo.imageUrl])}
      />
    )
    return (
      <div className={'web-spot-photo place-gallery' + (large ? ' place-gallery-expanded' : '')}>
        <div className="place-gallery-frame">
          <div
            className="place-gallery-touch"
            onPointerDown={(e) => {
              if (!e.isPrimary) return
              swiped.current = false
              start.current = { x: e.clientX, y: e.clientY }
              if (count > 1) {
                const target = (e.target as Element).closest('button') ?? e.currentTarget
                target.setPointerCapture(e.pointerId)
              }
            }}
            onPointerCancel={() => {
              start.current = null
            }}
            onPointerUp={(e) => {
              if (!e.isPrimary || !start.current) return
              const dx = e.clientX - start.current.x
              const dy = e.clientY - start.current.y
              start.current = null
              if (count > 1 && Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) {
                swiped.current = true
                move(dx < 0 ? 1 : -1)
              }
            }}
          >
            {large ? (
              image
            ) : (
              <button
                type="button"
                aria-label={name + 'の写真を拡大'}
                onClick={(e) => {
                  if (!swiped.current || e.detail === 0) setExpanded(true)
                }}
              >
                {image}
                <span className="place-gallery-expand">
                  <Expand size={17} aria-hidden="true" />
                </span>
              </button>
            )}
          </div>
          {count > 1 && (
            <>
              <button
                type="button"
                className="place-gallery-prev"
                aria-label="前の写真"
                onClick={() => move(-1)}
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                className="place-gallery-next"
                aria-label="次の写真"
                onClick={() => move(1)}
              >
                <ChevronRight aria-hidden="true" />
              </button>
              <span className="place-gallery-index" aria-live="polite" aria-atomic="true">
                {current + 1} / {count}
              </span>
            </>
          )}
        </div>
        <PhotoCredit photo={photo} />
      </div>
    )
  }
  return (
    <div
      role="group"
      aria-label={name + 'の写真'}
      onKeyDown={(event) => {
        if (count < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
        event.preventDefault()
        move(event.key === 'ArrowLeft' ? -1 : 1)
      }}
    >
      {frame(false)}
      {expanded && (
        <Modal title={name + 'の写真'} onClose={() => setExpanded(false)}>
          {frame(true)}
        </Modal>
      )}
    </div>
  )
}
