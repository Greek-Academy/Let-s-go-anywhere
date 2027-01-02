import type { RealStation } from './realStations'
import { railStations, stationLabel, STATION_RADIUS_METERS, type RailStation } from './railStations'
import { distanceMetres } from './stationDistance'

// Only compare fixed public catalogue positions. A saved car never needs the user's GPS.
const nearest = new WeakMap<RealStation, RailStation>()

export function nearestRailStation(station: RealStation): RailStation {
  const cached = nearest.get(station)
  if (cached) return cached
  const point = { lat: station.latitude, lng: station.longitude }
  let closest = railStations[0]
  let shortest = Infinity
  for (const rail of railStations) {
    // A degree of latitude spans more than 110 km everywhere in this dataset.
    if (Math.abs(point.lat - rail.lat) * 110_000 > shortest) continue
    const distance = distanceMetres(rail, point)
    if (distance < shortest) {
      shortest = distance
      closest = rail
    }
  }
  nearest.set(station, closest)
  return closest
}

export function carLandmark(station: RealStation): string {
  const rail = nearestRailStation(station)
  const metres = distanceMetres(rail, { lat: station.latitude, lng: station.longitude })
  const area = station.locality === '所在地の詳細は未確認' ? '' : station.locality
  // A far-away station may be on a different island. Prefer the registered address
  // or the public pin itself over suggesting that such a station is nearby.
  if (metres > STATION_RADIUS_METERS) {
    return (
      area || `拠点の位置：北緯${station.latitude.toFixed(4)}° 東経${station.longitude.toFixed(4)}°`
    )
  }
  const distance = `${Math.max(1, Math.round(metres)).toLocaleString('ja-JP')}m`
  return `${stationLabel(rail)}から直線約${distance}${area ? '・' + area : ''}`
}
