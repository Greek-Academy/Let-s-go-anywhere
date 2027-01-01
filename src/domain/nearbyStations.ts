import { filterRealStations } from './realStations'
import { stationsByDistance, nearbyBounds } from './stationDistance'
export { nearbyRadius, distanceMetres, nearbyBounds } from './stationDistance'
import type { RealMapState } from './realStations'

export type LocationFix = { lat: number; lng: number; accuracy: number; timestamp: number }
export const locationLifetime = 10 * 60 * 1000
export function nearbyStations(map: RealMapState, point: LocationFix) {
  const candidates = filterRealStations({
    ...map,
    departureStationId: null,
    bounds: nearbyBounds(point),
  })
  return stationsByDistance(candidates, point)
}
