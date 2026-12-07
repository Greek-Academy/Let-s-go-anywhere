import type { Outing } from '../data/types'
import { withoutDriveTravel } from './driveSearch'
import { sameWebSpot } from './webSearch'
import type { WebSpot } from './webSearch'
import { withStoredCategories } from './placeCategoryState'

export const MAX_VISITED_PLACES = 500

export type VisitDestination =
  | { kind: 'outing'; id: string; title: string; area: string }
  | { kind: 'web'; id: string; spot: WebSpot }

export const visitRatings = [1, 2, 3, 4, 5] as const
export type VisitRating = (typeof visitRatings)[number]
export type VisitedPlace = VisitDestination & { recordedAt: string; rating?: VisitRating }

export function rateVisitedPlace(
  places: VisitedPlace[],
  destination: VisitDestination,
  rating: VisitRating | null,
): VisitedPlace[] {
  if (rating !== null && !visitRatings.includes(rating)) return places
  return places.map((place) => {
    if (!sameDestination(place, destination)) return place
    const { rating: _rating, ...rest } = place
    return rating === null ? rest : { ...rest, rating }
  })
}

export function outingDestination(outing: Outing): VisitDestination {
  return { kind: 'outing', id: outing.id, title: outing.title, area: outing.area }
}

export function webDestination(spot: WebSpot): VisitDestination {
  return { kind: 'web', id: spot.id, spot: withoutDriveTravel(spot) }
}

export function sameDestination(a: VisitDestination, b: VisitDestination): boolean {
  if (a.kind === 'web' && b.kind === 'web') return sameWebSpot(a.spot, b.spot)
  return a.kind === b.kind && a.id === b.id
}

export function visitTitle(place: VisitDestination): string {
  return place.kind === 'web' ? place.spot.name : place.title
}

/** Keep the first snapshot and its recording date, including across repeated searches. */
export function addVisitedPlace(
  places: VisitedPlace[],
  destination: VisitDestination,
  recordedAt: string,
  savedWebSpots: WebSpot[] = [],
): VisitedPlace[] {
  if (
    places.length >= MAX_VISITED_PLACES ||
    places.some((place) => sameDestination(place, destination))
  )
    return places
  const snapshot =
    destination.kind === 'web'
      ? webDestination(
          withStoredCategories(destination.spot, { savedWebSpots, visitedPlaces: places }),
        )
      : destination
  return [{ ...snapshot, recordedAt }, ...places]
}
