import type { AppState } from '../state/model'
import { sameWebSpot } from './webSearch'
import type { WebSpot } from './webSearch'
import { decodeCategoryValues, latestManualCategories } from './placeCategories'
import { withoutDriveTravel } from './driveSearch'

type History = Pick<AppState, 'savedWebSpots' | 'visitedPlaces'>

/** Resolve only personal metadata; never replace source facts, season, rating or dates. */
export function withStoredCategories(spot: WebSpot, history: History): WebSpot {
  const copies = [
    ...history.savedWebSpots,
    ...history.visitedPlaces.flatMap((v) => (v.kind === 'web' ? [v.spot] : [])),
  ].filter((s) => sameWebSpot(s, spot))
  const manualCategories = latestManualCategories(
    spot.manualCategories,
    ...copies.map((s) => s.manualCategories),
  )
  return manualCategories ? { ...spot, manualCategories } : spot
}

export function setPlaceCategories<T extends History>(
  history: T,
  spot: WebSpot,
  values: string[],
  now = new Date().toISOString(),
): T {
  const previous = withStoredCategories(spot, history).manualCategories
  const manualCategories = {
    values: decodeCategoryValues(values),
    // Keep sequential edits ordered even within one clock tick or after a clock rollback.
    updatedAt: new Date(
      Math.max(Date.parse(now), previous ? Date.parse(previous.updatedAt) + 1 : 0),
    ).toISOString(),
  }
  const apply = (s: WebSpot) => (sameWebSpot(s, spot) ? { ...s, manualCategories } : s)
  return {
    ...history,
    savedWebSpots: history.savedWebSpots.map(apply),
    visitedPlaces: history.visitedPlaces.map((v) =>
      v.kind === 'web' && sameWebSpot(v.spot, spot) ? { ...v, spot: apply(v.spot) } : v,
    ),
  }
}

/** Idempotent addition, used by name search and one-tap likes. */
export function saveWebPlace<T extends History>(history: T, spot: WebSpot): T {
  if (
    history.savedWebSpots.some((s) => sameWebSpot(s, spot)) ||
    history.savedWebSpots.length >= 500
  )
    return history
  return {
    ...history,
    savedWebSpots: [
      ...history.savedWebSpots,
      withoutDriveTravel(withStoredCategories(spot, history)),
    ],
  }
}

export function removeSavedWebPlace<T extends History>(history: T, spot: WebSpot): T {
  return {
    ...history,
    savedWebSpots: history.savedWebSpots.filter((s) => !sameWebSpot(s, spot)),
    visitedPlaces: history.visitedPlaces.map((v) =>
      v.kind === 'web' && sameWebSpot(v.spot, spot)
        ? { ...v, spot: withStoredCategories(v.spot, history) }
        : v,
    ),
  }
}
