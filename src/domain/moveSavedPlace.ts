import type { AppState } from '../state/model'
import { removeSavedWebPlace, withStoredCategories } from './placeCategoryState'
import { restoreLocation, retainPlaceLocations } from './savedMap'
import { addVisitedPlace, sameDestination, type VisitDestination } from './visitedPlaces'
import { sameWebSpot } from './webSearch'

/** A move updates both lists at once. The undo only touches this destination. */
export function moveSavedPlace(state: AppState, destination: VisitDestination, now: string) {
  const eventIndex = state.savedEvents.indexOf(destination.id)
  const saved =
    destination.kind === 'web'
      ? state.savedWebSpots
          .map((spot, index) => ({ spot, index }))
          .filter(({ spot }) => sameWebSpot(spot, destination.spot))
      : []
  if (destination.kind === 'web' ? !saved.length : eventIndex < 0) return null

  const matches = (place: VisitDestination) => sameDestination(place, destination)
  const alreadyVisited = state.visitedPlaces.some(matches)
  const visitedPlaces = addVisitedPlace(state.visitedPlaces, destination, now, state.savedWebSpots)
  const visit = visitedPlaces.find(matches)
  if (!visit) return null

  // A grouped Web result can have a different ID from its earlier visit.
  const recordKey = visit.kind + '_' + visit.id
  const keys =
    destination.kind === 'web'
      ? saved.map(({ spot }) => 'web_' + spot.id)
      : ['outing_' + destination.id]
  const bindings = state.placeLocations.filter((b) => keys.includes(b.recordKey))
  let next = { ...state, visitedPlaces }
  if (destination.kind === 'web') next = removeSavedWebPlace(next, destination.spot)
  else next.savedEvents = state.savedEvents.filter((id) => id !== destination.id)
  const copy =
    bindings.length && !state.placeLocations.some((b) => b.recordKey === recordKey)
      ? { ...bindings[0], recordKey }
      : undefined
  next = restoreLocation(next, copy)

  function undo(current: AppState): AppState {
    // Never erase a later save, rating, or replacement visit.
    let restored = current
    if (destination.kind === 'web') {
      if (
        current.savedWebSpots.length + saved.length > 500 ||
        current.savedWebSpots.some((s) => sameWebSpot(s, destination.spot))
      )
        return current
      const savedWebSpots = [...current.savedWebSpots]
      for (const { spot, index } of saved)
        savedWebSpots.splice(index, 0, withStoredCategories(spot, current))
      restored = { ...current, savedWebSpots }
    } else {
      if (current.savedEvents.includes(destination.id) || current.savedEvents.length >= 1000)
        return current
      const savedEvents = [...current.savedEvents]
      savedEvents.splice(eventIndex, 0, destination.id)
      restored = { ...current, savedEvents }
    }
    if (!alreadyVisited) {
      restored.visitedPlaces = current.visitedPlaces.filter(
        (p) => !matches(p) || p.recordedAt !== now || p.rating !== undefined,
      )
    } else if (copy) {
      // Remove a transferred pin only while it is still the untouched copy.
      restored.placeLocations = current.placeLocations.filter(
        (b) => b.recordKey !== recordKey || b.location !== copy.location,
      )
    }
    for (const binding of bindings) restored = restoreLocation(restored, binding)
    return retainPlaceLocations(restored)
  }
  return { next: retainPlaceLocations(next), undo, alreadyVisited }
}
