import { useNavigate } from 'react-router-dom'
import { resolveDiscoveryRegion } from '../domain/discoveryRegion'
import { sameCenter } from '../domain/discoveryLocation'
import { railStation } from '../domain/railStations'
import { areaAroundStation, createRealMapState } from '../domain/realStations'
import type { WebSearchResult } from '../domain/webSearch'
import { useApp } from '../state/AppState'
import { useDiscoveryLocation } from '../state/DiscoveryLocationState'
import { useLocationSearch } from '../state/LocationSearchState'

/** Prefer the origin used to find this spot over a later, unsubmitted edit. */
export function useCarDeparture(
  returnTitle?: string,
  query?: Pick<WebSearchResult['query'], 'stationId' | 'location' | 'locationSearch'> | null,
) {
  const { state, update, memoryOnly } = useApp()
  const location = useDiscoveryLocation()
  const cars = useLocationSearch()
  const navigate = useNavigate()
  const station = query?.stationId
    ? railStation(query.stationId)
    : query === null || location.enabled || query?.location || query?.locationSearch
      ? null
      : resolveDiscoveryRegion(
          state.discover.region,
          state.profile.stationId,
          state.discover.stationId,
        )
  // Never restore GPS from a result or extend its original lifetime.
  const fix =
    query !== null &&
    !station &&
    (!query?.location || sameCenter(query.location, location.fix?.center))
      ? location.fix
      : null
  const label = memoryOnly
    ? '車探しの見本を見る'
    : station
      ? `${station.name}駅周辺で車を探す`
      : fix
        ? '現在地周辺で車を探す'
        : 'レンタカー・カーシェアを探す'
  const open = () => {
    // Switching tabs should keep the user's zoom, list and filters for the same trip.
    const sameStation = station && cars.map.departureStationId === station.id
    const samePosition =
      fix &&
      cars.session?.point.timestamp === fix.timestamp &&
      sameCenter(fix.center, cars.session.point)
    if (!returnTitle && (sameStation || samePosition)) {
      navigate('/cars')
      return
    }
    if (!memoryOnly && station) {
      cars.reset()
      update((s) => ({
        ...s,
        realMap: { ...createRealMapState(), ...areaAroundStation(station) },
      }))
    } else if (!memoryOnly && fix) {
      cars.showPoint({
        ...fix.center,
        timestamp: fix.timestamp,
        accuracy: Math.ceil(fix.accuracy + 80),
      })
    } else if (!memoryOnly && returnTitle) {
      // A new trip without an origin should not implicitly use a previous car search.
      cars.reset()
      update((s) => ({ ...s, realMap: createRealMapState() }))
    }
    navigate('/cars', { state: { returnTitle } })
  }
  return { label, open }
}
