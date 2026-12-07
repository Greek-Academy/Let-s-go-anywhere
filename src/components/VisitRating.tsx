import { Star } from 'lucide-react'
import { useApp } from '../state/AppState'
import { rateVisitedPlace, visitRatings, visitTitle } from '../domain/visitedPlaces'
import type { VisitedPlace } from '../domain/visitedPlaces'

export function VisitRating({ place }: { place: VisitedPlace }) {
  const { update, toast, storageProtected } = useApp()
  return (
    <fieldset
      className="visit-rating"
      aria-label={`${visitTitle(place)}の自分の評価`}
      disabled={storageProtected}
    >
      <legend>
        自分の評価 <span>{place.rating ? `${place.rating} / 5` : '未評価'}</span>
      </legend>
      <div className="visit-rating-stars">
        {visitRatings.map((rating) => (
          <button
            key={rating}
            type="button"
            aria-label={`${rating}つ星`}
            aria-pressed={place.rating === rating}
            className={rating <= (place.rating ?? 0) ? 'rated' : ''}
            onClick={() => {
              if (storageProtected) return
              update((s) => ({
                ...s,
                visitedPlaces: rateVisitedPlace(s.visitedPlaces, place, rating),
              }))
              toast(`${rating}つ星で評価しました`)
            }}
          >
            <Star
              size={25}
              fill={rating <= (place.rating ?? 0) ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
      {place.rating && (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            if (storageProtected) return
            update((s) => ({ ...s, visitedPlaces: rateVisitedPlace(s.visitedPlaces, place, null) }))
            toast('評価を解除しました')
          }}
        >
          評価を解除
        </button>
      )}
    </fieldset>
  )
}
