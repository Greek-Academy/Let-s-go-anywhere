import type { Outing } from '../data/types'
import { withoutDriveTravel } from './driveSearch'
import { sameWebSpot } from './webSearch'
import type { WebSpot } from './webSearch'

export const MAX_VISITED_PLACES = 500

export type VisitDestination =
  | { kind: 'outing'; id: string; title: string; area: string }
  | { kind: 'web'; id: string; spot: WebSpot }

export type VisitedPlace = VisitDestination & { recordedAt: string }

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
): VisitedPlace[] {
  if (
    places.length >= MAX_VISITED_PLACES ||
    places.some((place) => sameDestination(place, destination))
  )
    return places
  const snapshot = destination.kind === 'web' ? webDestination(destination.spot) : destination
  return [{ ...snapshot, recordedAt }, ...places]
}
