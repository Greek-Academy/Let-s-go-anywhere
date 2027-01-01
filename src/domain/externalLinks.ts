import { railStation } from './railStations'
import { realStationDestination } from './realStations'
import { evidenceState, today } from './evidence'
import type { Evidence } from './evidence'
import { outboundHttpsUrl } from './savedUrls'
export { outboundHttpsUrl } from './savedUrls'
import { carSearchDestination } from './carSearch'
import type { CarSearchRequest } from './carSearch'

export type ExternalKind = 'official' | 'map' | 'sns'
/** Only a trusted, approved catalog adapter may supply these records. No private notes. */
export interface SiteTarget {
  url: string
  host: string
}
export interface ConfirmedSite {
  availability: 'available' | 'unavailable'
  evidence: Evidence<SiteTarget>
}
export type MapPlace =
  | { type: 'coordinates'; latitude: number; longitude: number }
  | { type: 'address'; address: string }
export interface ListingLinks {
  official?: ConfirmedSite
  app?: ConfirmedSite // HTTPS Universal / App Link, with an explicit official Web fallback.
  sns?: ConfirmedSite
  map?: { availability: 'available' | 'unavailable'; evidence: Evidence<MapPlace> }
}
export type ExternalRequest =
  | { type: 'station-snapshot'; id: string; target: 'source' | 'map' }
  | { type: 'directions'; stationId?: string; name: string; area: string; mode: 'live' | 'sample' }
  | CarSearchRequest
  | { type: 'personal'; url: string }
  | { type: 'research'; url: string; comparison?: boolean }
  | {
      type: 'listing'
      catalogSource: 'sample' | 'approved'
      kind: ExternalKind
      links?: ListingLinks
      stopped?: boolean
    }
export interface Destination {
  url: string
  host: string
  checkedAt?: string
}
export type LinkBlock = 'sample' | 'unconfirmed' | 'expired' | 'unavailable' | 'invalid'
export const linkBlockMessages: Record<LinkBlock, string> = {
  sample:
    'この掲載情報はサンプルです。確認済みのURL・所在地がないため、外部サイトや実際の地図は開きません。',
  unconfirmed: 'リンク先の確認が済んでいないため、今は開けません。',
  expired: 'リンク先の確認期限を過ぎています。再確認が済むまで案内を停止しています。',
  unavailable: 'このリンクは利用停止中です。利用できる別の案内があれば、そちらを確認してください。',
  invalid: 'このURLは開けません。HTTPSの公開ページURLか、元の投稿で確認してください。',
}
export interface LinkDecision {
  kind: ExternalKind
  block?: LinkBlock
  destination?: Destination
  app?: Destination
  fallback?: Destination
}

export function researchSourceUrl(input: string): URL {
  const url = outboundHttpsUrl(input)
  if (url.hostname !== 'kyoto.travel' && !url.hostname.endsWith('.kyoto.travel'))
    throw new Error('検索対象外の出典です。')
  return url
}

function confirmation<T>(
  record: { availability: string; evidence: Evidence<T> } | undefined,
  at: string,
): LinkBlock | undefined {
  if (!record) return 'unconfirmed'
  if (record.availability !== 'available') return 'unavailable'
  const state = evidenceState(record.evidence, at)
  if (state === 'withdrawn') return 'unavailable'
  if (state === 'expired') return 'expired'
  return state === 'confirmed' ? undefined : 'unconfirmed'
}
function site(
  record: ConfirmedSite | undefined,
  at: string,
  allowQuery = false,
): { destination?: Destination; block?: LinkBlock } {
  const block = confirmation(record, at)
  if (block || !record?.evidence.value) return { block: block ?? 'unconfirmed' }
  const { url: input, host } = record.evidence.value
  const url = outboundHttpsUrl(input)
  // Host approval is exact, never a substring or wildcard. Official links start with path-only URLs.
  if (host !== url.hostname || (!allowQuery && (url.search || url.hash)))
    return { block: 'invalid' }
  return {
    destination: { url: url.href, host: url.hostname, checkedAt: record.evidence.checkedAt! },
  }
}
function safelySite(record: ConfirmedSite | undefined, at: string, allowQuery = false) {
  try {
    return site(record, at, allowQuery)
  } catch {
    return { block: 'invalid' as const }
  }
}

/** Pass a verified destination only; origin, user identity, notes and answers are not inputs. */
function mapDestination(
  record: ListingLinks['map'],
  at: string,
): { destination?: Destination; block?: LinkBlock } {
  const block = confirmation(record, at)
  if (block || !record?.evidence.value) return { block: block ?? 'unconfirmed' }
  const place = record.evidence.value
  let query: string
  if (place.type === 'coordinates') {
    const { latitude, longitude } = place
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      return { block: 'invalid' }
    query = `${latitude},${longitude}`
  } else if (place.type === 'address') {
    if (
      typeof place.address !== 'string' ||
      !place.address.trim() ||
      place.address.length > 300 ||
      /[\u0000-\u001f\u007f]/.test(place.address)
    )
      return { block: 'invalid' }
    query = place.address.trim()
  } else return { block: 'invalid' }
  const url = new URL('https://www.google.com/maps/search/')
  url.searchParams.set('api', '1')
  url.searchParams.set('query', query)
  if (url.href.length > 2048) return { block: 'invalid' }
  return {
    destination: { url: url.href, host: url.hostname, checkedAt: record.evidence.checkedAt! },
  }
}

export function evaluateExternalRequest(request: ExternalRequest, at = today()): LinkDecision {
  // Only pass the displayed public place and optional departure station.
  // Google Maps handles a missing origin itself. Never pass GPS, preferences or notes.
  if (request.type === 'directions') {
    if (request.mode !== 'live') return { kind: 'map', block: 'sample' }
    const station = railStation(request.stationId)
    if (
      (request.stationId && !station) ||
      [request.name, request.area].some(
        (field) =>
          typeof field !== 'string' ||
          !field.trim() ||
          field.length > 300 ||
          /[\u0000-\u001f\u007f]/u.test(field),
      )
    )
      return { kind: 'map', block: 'invalid' }
    const url = new URL('https://www.google.com/maps/dir/')
    url.searchParams.set('api', '1')
    if (station) url.searchParams.set('origin', station.prefecture + ' ' + station.name + '駅')
    url.searchParams.set('destination', request.area + ' ' + request.name)
    url.searchParams.set('travelmode', 'driving')
    if (url.href.length > 2048) return { kind: 'map', block: 'invalid' }
    return { kind: 'map', destination: { url: url.href, host: url.hostname } }
  }
  const kind =
    request.type === 'station-snapshot'
      ? request.target === 'map'
        ? 'map'
        : 'sns'
      : request.type === 'car-search'
        ? request.target === 'map'
          ? 'map'
          : 'official'
        : request.type === 'personal'
          ? 'sns'
          : request.type === 'research'
            ? 'official'
            : request.kind
  try {
    if (request.type === 'station-snapshot')
      return { kind, destination: realStationDestination(request.id, request.target) }
    if (request.type === 'car-search') return { kind, destination: carSearchDestination(request) }
    if (request.type === 'research') {
      const url = request.comparison
        ? outboundHttpsUrl(request.url)
        : researchSourceUrl(request.url)
      return { kind, destination: { url: url.href, host: url.hostname } }
    }
    if (request.type === 'personal') {
      // This remains a personal, unverified link. It does not become published listing data.
      const url = outboundHttpsUrl(request.url)
      return { kind, destination: { url: url.href, host: url.hostname } }
    }
    if (request.catalogSource !== 'approved') return { kind, block: 'sample' }
    if (request.stopped) return { kind, block: 'unavailable' }
    const official = safelySite(request.links?.official, at)
    if (kind === 'official')
      return {
        kind,
        ...official,
        app: official.destination ? safelySite(request.links?.app, at).destination : undefined,
      }
    const primary =
      kind === 'map'
        ? mapDestination(request.links?.map, at)
        : safelySite(request.links?.sns, at, true)
    return { kind, ...primary, fallback: official.destination }
  } catch {
    return { kind, block: 'invalid' }
  }
}
