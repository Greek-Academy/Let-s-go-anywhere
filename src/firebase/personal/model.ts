import type { AppState } from '../../state/model'
import { Sha1 } from '@firebase/util'
import type { WebSpot } from '../../domain/webSearch'
import { decodeSavedWebSpots, sameWebSpot } from '../../domain/webSearch'
import { withoutDriveTravel } from '../../domain/driveSearch'
import { normalizePlaceText, reviewedPlaceIdentity } from '../../domain/placeIdentity'
import { decodePlaceLocation } from '../../domain/placeLocation'
import type { PlaceLocation } from '../../domain/placeLocation'

export interface PersonalValue {
  kind: 'saved' | 'visited'
  type: 'web' | 'outing'
  id: string
  spot: WebSpot | null
  title: string
  area: string
  recordedAt: string | null
  rating: number | null
  location: PlaceLocation | null
}
export interface PersonalRecord {
  revision: number
  mutationId: string
  value: PersonalValue | null
}
export interface PersonalChange {
  id: string
  key: string
  revision: number
  predecessor: string | null
  value: PersonalValue | null
}
export interface PersonalCache {
  version: 1
  uid: string
  records: Record<string, PersonalRecord>
  pending: PersonalChange[]
}
export const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
export const emptyCache = (uid: string): PersonalCache => ({
  version: 1,
  uid,
  records: {},
  pending: [],
})

export function placeKey(type: PersonalValue['type'], id: string, spot: WebSpot | null): string {
  if (!spot?.recommendations) return `${type}:${id}`
  const event = spot.event
  return JSON.stringify([
    spot.mode,
    normalizePlaceText(spot.name),
    reviewedPlaceIdentity(spot) ?? normalizePlaceText(spot.area),
    ...(event ? [event.startDate, event.endDate, normalizePlaceText(event.venue)] : []),
  ])
}
export function valueKey(value: PersonalValue): string {
  // An identifier, not an authentication primitive. Deletion markers omit the
  // old place's name, area, and all other display data.
  const digest = new Sha1()
  digest.update(new TextEncoder().encode(placeKey(value.type, value.id, value.spot)))
  return `${value.kind}:${digest
    .digest()
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`
}
export function valuesFromState(state: AppState): Record<string, PersonalValue> {
  const result: Record<string, PersonalValue> = {}
  const locations = new Map(state.placeLocations.map((b) => [b.recordKey, b.location]))
  const add = (value: PersonalValue) => {
    result[valueKey(value)] = value
  }
  for (const spot of state.savedWebSpots) {
    const clean = decodeSavedWebSpots([withoutDriveTravel(spot)])[0]
    add({
      kind: 'saved',
      type: 'web',
      id: clean.id,
      spot: clean,
      title: clean.name,
      area: clean.area,
      recordedAt: null,
      rating: null,
      location: locations.get(`web_${spot.id}`) ?? null,
    })
  }
  for (const id of state.savedEvents)
    add({
      kind: 'saved',
      type: 'outing',
      id,
      spot: null,
      title: id,
      area: '',
      recordedAt: null,
      rating: null,
      location: locations.get(`outing_${id}`) ?? null,
    })
  for (const place of state.visitedPlaces) {
    const spot =
      place.kind === 'web' ? decodeSavedWebSpots([withoutDriveTravel(place.spot)])[0] : null
    add({
      kind: 'visited',
      type: place.kind,
      id: place.id,
      spot,
      title: spot?.name ?? (place.kind === 'outing' ? place.title : ''),
      area: spot?.area ?? (place.kind === 'outing' ? place.area : ''),
      recordedAt: place.recordedAt,
      rating: place.rating ?? null,
      location: locations.get(`${place.kind}_${place.id}`) ?? null,
    })
  }
  return result
}
export function visibleValues(cache: PersonalCache): Record<string, PersonalValue> {
  const values: Record<string, PersonalValue> = {}
  for (const [key, record] of Object.entries(cache.records))
    if (record.value) values[key] = record.value
  for (const change of cache.pending) {
    if (change.value) values[change.key] = change.value
    else delete values[change.key]
  }
  return values
}
export function projectState(guest: AppState, cache: PersonalCache): AppState {
  const next: AppState = {
    ...guest,
    savedEvents: [],
    savedWebSpots: [],
    visitedPlaces: [],
    placeLocations: guest.placeLocations.filter((b) => b.recordKey.startsWith('link_')),
  }
  for (const value of Object.values(visibleValues(cache))) {
    if (value.kind === 'saved') {
      if (value.spot) {
        if (!next.savedWebSpots.some((s) => sameWebSpot(s, value.spot!)))
          next.savedWebSpots.push(value.spot)
      } else next.savedEvents.push(value.id)
    } else if (value.recordedAt) {
      const rating = value.rating === null ? {} : { rating: value.rating as 1 | 2 | 3 | 4 | 5 }
      next.visitedPlaces.push(
        value.spot
          ? {
              kind: 'web',
              id: value.spot.id,
              spot: value.spot,
              recordedAt: value.recordedAt,
              ...rating,
            }
          : {
              kind: 'outing',
              id: value.id,
              title: value.title,
              area: value.area,
              recordedAt: value.recordedAt,
              ...rating,
            },
      )
    }
    if (value.location) {
      const key = `${value.type}_${value.id}`
      const old = next.placeLocations.find((b) => b.recordKey === key)
      if (!old) next.placeLocations.push({ recordKey: key, location: value.location })
      else if ((value.location.confirmedAt ?? '') > (old.location.confirmedAt ?? ''))
        old.location = value.location
    }
  }
  return next
}
export function enqueue(
  cache: PersonalCache,
  before: Record<string, PersonalValue>,
  after: Record<string, PersonalValue>,
): PersonalCache {
  const pending = [...cache.pending]
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (equal(before[key], after[key])) continue
    const previous = [...pending].reverse().find((p) => p.key === key)
    pending.push({
      id: crypto.randomUUID(),
      key,
      revision: cache.records[key]?.revision ?? 0,
      predecessor: previous?.id ?? null,
      value: after[key] ?? null,
    })
  }
  // One move (or undo) changes the two documents of a single place. Use one
  // mutation ID for both so even an offline replay commits them together.
  const added = pending.slice(cache.pending.length)
  if (
    added.length === 2 &&
    oppositeListKey(added[0].key) === added[1].key &&
    added.some((change) => change.value === null) &&
    added.some((change) => change.value !== null)
  ) {
    added[1].id = added[0].id
  }
  return { ...cache, pending }
}
function oppositeListKey(key: string) {
  return (key.startsWith('saved:') ? 'visited:' : 'saved:') + key.slice(key.indexOf(':') + 1)
}

// A pending rating or a later undo can share a key with the conflicted move.
// Show and resolve both sides, leaving all unrelated changes in the queue.
export function conflictEdits(pending: PersonalChange[]) {
  const first = pending[0]
  if (!first) return []
  const other = oppositeListKey(first.key)
  const ids = new Set(pending.filter((c) => c.key === first.key).map((c) => c.id))
  const linked = pending.some((c) => c.key === other && ids.has(c.id))
  const latest = new Map<string, PersonalChange>()
  for (const edit of pending)
    if (edit.key === first.key || (linked && edit.key === other)) latest.set(edit.key, edit)
  return [...latest.values()]
}
export function decodeValue(input: unknown): PersonalValue {
  const v = input as PersonalValue
  if (
    !v ||
    typeof v !== 'object' ||
    Object.keys(v).sort().join() !==
      ['kind', 'type', 'id', 'spot', 'title', 'area', 'recordedAt', 'rating', 'location']
        .sort()
        .join() ||
    !['saved', 'visited'].includes(v.kind) ||
    !['web', 'outing'].includes(v.type) ||
    typeof v.id !== 'string' ||
    !/^[\w-]{1,100}$/.test(v.id) ||
    typeof v.title !== 'string' ||
    !v.title ||
    v.title.length > 300 ||
    typeof v.area !== 'string' ||
    v.area.length > 300 ||
    (v.kind === 'saved'
      ? v.recordedAt !== null || v.rating !== null
      : typeof v.recordedAt !== 'string' || !Number.isFinite(Date.parse(v.recordedAt))) ||
    (v.rating !== null && ![1, 2, 3, 4, 5].includes(v.rating))
  )
    throw new Error('同期データの形式を確認できません。')
  const spot = v.type === 'web' ? decodeSavedWebSpots([v.spot])[0] : null
  if ((spot && spot.id !== v.id) || (v.type === 'outing' && v.spot !== null))
    throw new Error('場所のIDが一致しません。')
  const location = v.location === null ? null : decodePlaceLocation(v.location)
  if (location && !location.confirmedAt) throw new Error('未確認の位置は同期できません。')
  return { ...v, spot, location }
}
export function decodeCache(raw: string, uid: string): PersonalCache {
  const c = JSON.parse(raw) as PersonalCache
  if (c.version !== 1 || c.uid !== uid || !c.records || !Array.isArray(c.pending))
    throw new Error('同期の保存データを読み取れません。')
  for (const [key, r] of Object.entries(c.records)) {
    if (!Number.isInteger(r.revision) || r.revision < 1 || typeof r.mutationId !== 'string')
      throw new Error('同期の版が不正です。')
    if (r.value) {
      r.value = decodeValue(r.value)
      if (valueKey(r.value) !== key) throw new Error('同期のキーが不正です。')
    }
  }
  for (const p of c.pending) {
    if (
      typeof p.id !== 'string' ||
      typeof p.key !== 'string' ||
      !Number.isInteger(p.revision) ||
      p.revision < 0 ||
      (p.predecessor !== null && typeof p.predecessor !== 'string')
    )
      throw new Error('送信待ちデータが不正です。')
    if (p.value) {
      p.value = decodeValue(p.value)
      if (valueKey(p.value) !== p.key) throw new Error('同期のキーが不正です。')
    }
  }
  return c
}
