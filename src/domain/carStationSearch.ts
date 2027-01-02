import { nearestRailStation } from './carLandmark'
import type { CarSearchConditions } from './carSearch'
import { railStation, stationRegion } from './railStations'
import { realStations, type RealMapState } from './realStations'
import { distanceMetres, nearbyRadius } from './stationDistance'

/** Only public catalogue data can populate a search from station details. */
export function carStationSearch(
  stationId: unknown,
  map: RealMapState,
): (CarSearchConditions & { name: string; coordinates: string | null }) | null {
  if (typeof stationId !== 'string') return null
  const station = realStations.find((item) => item.id === stationId)
  if (!station) return null
  const departure = map.selected === station.id ? railStation(map.departureStationId) : null
  const rail = departure ?? nearestRailStation(station)
  const point = { lat: station.latitude, lng: station.longitude }
  // The nearest train station can be on a different island.
  const nearby = distanceMetres(rail, point) <= nearbyRadius
  const address = station.locality === '所在地の詳細は未確認' ? '' : station.locality
  const region = nearby ? stationRegion(rail) : address
  const coordinates = region ? null : `${point.lat},${point.lng}`
  const name = station.name === '名称未登録の拠点' ? '' : station.name
  return {
    area: [region || coordinates, name].filter(Boolean).join(' '),
    type: station.type,
    provider: null,
    name,
    coordinates,
  }
}
