import type { AppState } from '../state/model'
import type { Outing } from '../data/types'
import type { PlaceLocation } from './placeLocation'
import type { VisitRating } from './visitedPlaces'

export type SavedMapFilter = 'all' | 'saved' | 'visited'
export type SavedMapRating = VisitRating | 'unrated'
export interface SavedMapState {
  filter: SavedMapFilter
  ratings: SavedMapRating[]
  center: { lat: number; lng: number }
  zoom: number
  positioned: boolean
  selected: string | null
}
export const createSavedMapState = (): SavedMapState => ({
  filter: 'all',
  ratings: [],
  center: { lat: 36.2, lng: 138.2 },
  zoom: 5,
  positioned: false,
  selected: null,
})
export interface SavedMapPlace {
  key: string
  recordKeys: string[]
  title: string
  area: string
  href: string
  saved: boolean
  visited: boolean
  ratings: SavedMapRating[]
  location?: PlaceLocation
  sample: boolean
}
/** Derive status and stars from the original records on every edit. No second wishlist. */
export function savedMapPlaces(state: AppState, outings: readonly Outing[]): SavedMapPlace[] {
  const locations = new Map(state.placeLocations.map((b) => [b.recordKey, b.location]))
  const records = new Map<string, SavedMapPlace>()
  const add = (
    key: string,
    title: string,
    area: string,
    href: string,
    saved: boolean,
    visited: boolean,
    rating: SavedMapRating = 'unrated',
    sample = false,
  ) => {
    const previous = records.get(key)
    if (previous) {
      previous.saved ||= saved
      previous.visited ||= visited
      if (visited) previous.ratings = [...new Set([...previous.ratings, rating])]
      return
    }
    records.set(key, {
      key,
      recordKeys: [key],
      title,
      area,
      href,
      saved,
      visited,
      ratings: visited ? [rating] : [],
      location: locations.get(key),
      sample,
    })
  }
  for (const spot of state.savedWebSpots)
    add(
      `web_${spot.id}`,
      spot.name,
      spot.area,
      `/web-spots/${spot.id}`,
      true,
      false,
      'unrated',
      spot.mode === 'sample',
    )
  for (const id of state.savedEvents) {
    const outing = outings.find((o) => o.id === id)
    add(
      `outing_${id}`,
      outing?.title ?? '掲載が終了した場所',
      outing?.area ?? '',
      `/events/${id}`,
      true,
      false,
      'unrated',
      true,
    )
  }
  for (const place of state.visitedPlaces) {
    const web = place.kind === 'web'
    add(
      `${place.kind}_${place.id}`,
      web ? place.spot.name : place.title,
      web ? place.spot.area : place.area,
      `/${web ? 'web-spots' : 'events'}/${place.id}`,
      false,
      true,
      place.rating ?? 'unrated',
      !web || place.spot.mode === 'sample',
    )
  }
  for (const link of state.links)
    add(
      `link_${link.id}`,
      link.title,
      '保存した投稿',
      `/saved?link=${encodeURIComponent(link.id)}`,
      true,
      false,
    )
  const places: SavedMapPlace[] = []
  for (const record of records.values()) {
    // A shared name or municipality is not branch identity. Only a confirmed OSM object is.
    const same =
      record.location &&
      places.find(
        (p) => p.location?.sourceId === record.location!.sourceId && p.sample === record.sample,
      )
    if (!same) {
      places.push(record)
      continue
    }
    same.recordKeys.push(...record.recordKeys)
    same.saved ||= record.saved
    same.visited ||= record.visited
    same.ratings = [...new Set([...same.ratings, ...record.ratings])]
    // Prefer a place's existing detail over a saved social link.
    if (same.key.startsWith('link_') && !record.key.startsWith('link_')) {
      same.title = record.title
      same.area = record.area
      same.href = record.href
    }
  }
  return places
}
export function filterSavedMapPlaces(
  places: SavedMapPlace[],
  view: Pick<SavedMapState, 'filter' | 'ratings'>,
) {
  return places.filter(
    (p) =>
      view.filter === 'all' ||
      (view.filter === 'saved'
        ? p.saved
        : p.visited && (!view.ratings.length || p.ratings.some((r) => view.ratings.includes(r)))),
  )
}
export function mapPlaceStatus(place: SavedMapPlace) {
  return [place.saved ? '♥ 行きたい' : '', place.visited ? '✓ 行ったところ' : '']
    .filter(Boolean)
    .join('・')
}
export function mapPlaceRating(place: SavedMapPlace) {
  return place.visited
    ? `自分の評価：${place.ratings.map((r) => (r === 'unrated' ? '未評価' : `★${r}`)).join('・')}`
    : '自分の評価：未訪問'
}

/** Position metadata is retained only while one of its original records exists. */
export function retainPlaceLocations(state: AppState) {
  const keys = new Set([
    ...state.savedWebSpots.map((p) => `web_${p.id}`),
    ...state.savedEvents.map((id) => `outing_${id}`),
    ...state.visitedPlaces.map((p) => `${p.kind}_${p.id}`),
    ...state.links.map((p) => `link_${p.id}`),
  ])
  const kept = state.placeLocations.filter((b) => keys.has(b.recordKey))
  return kept.length === state.placeLocations.length ? state : { ...state, placeLocations: kept }
}

// Undo only the binding removed with this saved place. Never overwrite later corrections.
export function restoreLocation(
  state: AppState,
  binding?: AppState['placeLocations'][number],
): AppState {
  if (!binding || state.placeLocations.some((b) => b.recordKey === binding.recordKey)) return state
  return { ...state, placeLocations: [...state.placeLocations, binding] }
}
