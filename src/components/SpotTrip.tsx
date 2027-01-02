import { useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CarFront, Route, MapPin } from 'lucide-react'
import { useApp } from '../state/AppState'
import { useDiscoveryLocation } from '../state/DiscoveryLocationState'
import { useCarDeparture } from '../hooks/useCarDeparture'
import { sameCenter } from '../domain/discoveryLocation'
import { resolveDiscoveryRegion } from '../domain/discoveryRegion'
import { locationLifetime } from '../domain/nearbyStations'
import { railStation, stationLabel } from '../domain/railStations'
import type { RouteQuery } from '../domain/routeComparison'
import type { WebSearchResult, WebSpot } from '../domain/webSearch'
import { DiscoveryRegionSheet } from './DiscoveryRegionSheet'
import { RouteComparison } from './RouteComparison'
import { RestStops } from './RestStops'
import { SpotDirections } from './SpotDirections'
import { PrimaryButton } from './ui'
import './spotTrip.css'

export function SpotTrip({
  spot,
  query,
  children,
}: {
  spot: WebSpot
  query?: WebSearchResult['query']
  children: ReactNode
}) {
  const { state, update } = useApp()
  const gps = useDiscoveryLocation()
  const [choosing, setChoosing] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  // On return from the car map, keep the user's explicit choice for this history entry.
  // Neither the coordinates nor the name of the place are copied into browser history.
  const changed = location.state?.useSelectedDeparture === true
  const useSelectedDeparture = () => {
    if (!changed)
      navigate(location.pathname + location.search, {
        replace: true,
        state: { ...location.state, useSelectedDeparture: true },
      })
  }
  const panel = useRef<HTMLElement>(null)
  // Use the original search when available. Never revive expired GPS or persist a fix.
  const hasSource = !!(query?.stationId || query?.location || query?.locationSearch)
  const useSelection = changed || !hasSource
  const station = useSelection
    ? gps.enabled
      ? null
      : resolveDiscoveryRegion(
          state.discover.region,
          state.profile.stationId,
          state.discover.stationId,
        )
    : railStation(query?.stationId)
  const fix =
    !station &&
    gps.fix &&
    (changed || (query?.location && sameCenter(query.location, gps.fix.center)))
      ? gps.fix
      : null
  const origin = station ? { stationId: station.id } : fix ? { location: fix.center } : null
  const label = station ? stationLabel(station) : fix ? '取得した現在地の周辺' : ''
  const route: RouteQuery | null = origin
    ? {
        origin,
        destination: { name: spot.event?.venue ?? spot.name, area: spot.area },
        avoidHighways: query?.drive?.road === '一般道でゆっくり',
        mode: spot.mode,
      }
    : null
  // The request key also remounts both panels, so a late response cannot overwrite a new trip.
  const key = JSON.stringify(route)
  const cars = useCarDeparture(spot.name, origin)
  const choose = () => setChoosing(true)
  const jump = () => {
    panel.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'start' })
  }
  return (
    <>
      {changed && label && (
        <p className="small muted">
          出発地を{label}に変更しました。新しい所要時間は「ルート・休憩」で確認できます。
        </p>
      )}
      <SpotDirections spot={spot} query={origin} />
      <div className="spot-trip-actions">
        <PrimaryButton variant="secondary" icon={Route} onClick={jump}>
          ルート・休憩
        </PrimaryButton>
        <PrimaryButton variant="secondary" icon={CarFront} onClick={cars.open}>
          {cars.label}
        </PrimaryButton>
      </div>
      {children}
      <section className="spot-trip" aria-label="この場所への行き方" tabIndex={-1} ref={panel}>
        <div className="spot-trip-origin">
          <p>
            <MapPin size={18} aria-hidden="true" />
            {label ? label + 'からこの場所へ' : 'この場所までの出発地'}
          </p>
          <button type="button" className="text-button" onClick={choose}>
            {label ? '出発地を変更' : '出発地を選ぶ'}
          </button>
        </div>
        <RouteComparison key={'routes' + key} query={route} originLabel={label} />
        <RestStops
          key={'rests' + key}
          query={route}
          originLabel={label}
          originExpiresAt={fix ? fix.timestamp + locationLifetime : undefined}
          onChooseOrigin={choose}
        />
      </section>
      {choosing && (
        <DiscoveryRegionSheet
          value={state.discover.region}
          originId={state.profile.stationId}
          stationId={state.discover.stationId}
          onRouteLocation={useSelectedDeparture}
          onSave={(region, stationId) => {
            useSelectedDeparture()
            update((s) => ({ ...s, discover: { ...s.discover, region, stationId } }))
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  )
}
