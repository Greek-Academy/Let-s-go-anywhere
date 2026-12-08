import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { addVectorBasemap, type MapLoadState } from './VectorBasemap'
import { groupStations } from '../domain/stationClusters'
import type { Bounds } from '../domain/realStations'
import { mapPlaceStatus, type SavedMapPlace, type SavedMapState } from '../domain/savedMap'

type Props = {
  places: SavedMapPlace[]
  view: Pick<SavedMapState, 'center' | 'zoom' | 'selected'>
  fitRequest: number
  onMove: (center: SavedMapState['center'], zoom: number) => void
  onSelect: (place: SavedMapPlace) => void
  onCluster: (places: SavedMapPlace[]) => void
}
export function SavedPlacesMap(props: Props) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const markers = useRef<L.LayerGroup | null>(null)
  const basemap = useRef<ReturnType<typeof addVectorBasemap> | null>(null)
  const callbacks = useRef(props)
  callbacks.current = props
  const [loadState, setLoadState] = useState<MapLoadState>('loading')
  const [viewport, setViewport] = useState<{ bounds: Bounds; zoom: number } | null>(null)
  useEffect(() => {
    if (!container.current) return
    const instance = L.map(container.current, {
      center: callbacks.current.view.center,
      zoom: callbacks.current.view.zoom,
      minZoom: 3,
      maxZoom: 18,
      zoomControl: false,
      zoomAnimation: false,
      fadeAnimation: false,
      attributionControl: false,
      scrollWheelZoom: false,
      maxBounds: [
        [20, 122],
        [46, 154],
      ],
      maxBoundsViscosity: 1,
    })
    map.current = instance
    basemap.current = addVectorBasemap(instance, setLoadState)
    markers.current = L.layerGroup().addTo(instance)
    L.control
      .zoom({ position: 'topright', zoomInTitle: '地図を拡大', zoomOutTitle: '地図を縮小' })
      .addTo(instance)
    const report = () => {
      const b = instance.getBounds()
      setViewport({
        zoom: instance.getZoom(),
        bounds: { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() },
      })
    }
    instance.on('moveend', () => {
      report()
      const c = instance.getCenter()
      callbacks.current.onMove({ lat: c.lat, lng: c.lng }, instance.getZoom())
    })
    report()
    const observer = new ResizeObserver(() => instance.invalidateSize({ animate: false }))
    observer.observe(container.current)
    return () => {
      observer.disconnect()
      basemap.current?.remove()
      instance.remove()
      map.current = null
      markers.current = null
    }
  }, [])
  useEffect(() => {
    if (!props.fitRequest) return
    const points = callbacks.current.places.flatMap((p) =>
      p.location ? [[p.location.latitude, p.location.longitude] as [number, number]] : [],
    )
    if (!points.length) return
    const frame = requestAnimationFrame(() =>
      map.current?.fitBounds(points, { padding: [35, 35], maxZoom: 16, animate: false }),
    )
    return () => cancelAnimationFrame(frame)
  }, [props.fitRequest])
  useEffect(() => {
    const layer = markers.current
    if (!layer || !viewport) return
    layer.clearLayers()
    const points = props.places.flatMap((p) =>
      p.location ? [{ ...p, latitude: p.location.latitude, longitude: p.location.longitude }] : [],
    )
    for (const group of groupStations(points, viewport.zoom, viewport.bounds)) {
      const clustered = group.stations.length > 1
      const place = group.stations[0]
      const button = document.createElement('button')
      button.type = 'button'
      button.className = clustered
        ? 'saved-map-cluster'
        : `saved-map-pin ${place.visited ? 'visited' : 'wanted'} ${place.saved && place.visited ? 'both' : ''} ${props.view.selected === place.key ? 'selected' : ''}`
      button.textContent = clustered
        ? String(group.stations.length)
        : place.saved && place.visited
          ? '♥✓'
          : place.visited
            ? '✓'
            : '♥'
      button.dataset.placeCount = String(group.stations.length)
      button.dataset.focusKey = `map-pin:${place.key}`
      button.setAttribute(
        'aria-label',
        clustered
          ? `${group.stations.length}か所の場所を選ぶ`
          : `${place.title}・${mapPlaceStatus(place)}のカード`,
      )
      if (!clustered) button.setAttribute('aria-pressed', String(props.view.selected === place.key))
      L.DomEvent.disableClickPropagation(button)
      button.addEventListener('click', () => {
        if (clustered) callbacks.current.onCluster(group.stations)
        else callbacks.current.onSelect(place)
      })
      L.marker([group.latitude, group.longitude], {
        keyboard: false,
        zIndexOffset: props.view.selected === place.key ? 1000 : 0,
        icon: L.divIcon({
          html: button,
          className: 'saved-map-marker',
          iconSize: [44, 44],
          iconAnchor: [22, 22],
        }),
      }).addTo(layer)
    }
  }, [props.places, props.view.selected, viewport])
  return (
    <div className="saved-map-surface real-map-surface">
      <div
        ref={container}
        className="real-map-canvas"
        role="region"
        aria-label="保存した場所の地図。指で移動、2本指で拡大縮小"
      />
      {loadState !== 'ready' && (
        <div className="saved-map-load" role="status">
          {loadState === 'loading' ? (
            '背景地図を読み込み中…'
          ) : loadState === 'error' ? (
            <>
              <span>背景地図を取得できません。一覧は利用できます。</span>
              <button className="text-button" onClick={() => basemap.current?.retry()}>
                地図を再読み込み
              </button>
            </>
          ) : (
            '背景地図がない区画を含みます'
          )}
        </div>
      )}
    </div>
  )
}
