import { decodeSeason } from './seasonalSearch'
import type { SeasonInfo } from './seasonalSearch'
import type { SeasonalVariant } from './seasonalVariants'
import { decodePlaceRating } from './placeRating'
import { PLACE_LOOKUP_PURPOSE, PLACE_LOOKUP_REGION } from './placeLookup'
import { PREFERENCE_PURPOSE, decodePreferenceTags } from './preferenceQuery'
import type { PlaceRating } from './placeRating'
import { decodeSearchPlacePhoto } from './placePhoto'
import type { SearchPlacePhoto } from './placePhoto'
import { decodeEventDates, decodeEventSchedule, sameEventDates } from './eventSearch'
import type { EventDates, EventSchedule } from './eventSearch'
import { decodeDriveQuery, decodeDriveTravel, sameDriveQuery } from './driveSearch'
import type { DriveQuery, DriveTravel } from './driveSearch'
import { LOCATION_REGION, sameCenter, validDiscoveryCenter } from './discoveryLocation'
import type { DiscoveryCenter } from './discoveryLocation'
import { railStation, stationRegion } from './railStations'
import { decodeTags, decodeRecommendations, decodeReports } from './recommendations'
import type { Recommendation, ProviderReport } from './recommendations'
import { outboundHttpsUrl, researchSourceUrl } from './externalLinks'
import { samePlace } from './placeIdentity'
import { decodeHobbyMatches, searchHobbies } from './hobbyBalance'
import { decodeActivityMatches, searchActivities } from './activityMatches'
import { providerCandidateLimits } from './searchLimits'
import { decodeManualCategories } from './placeCategories'
import type { ManualCategories } from './placeCategories'
import { decodePlaceReservation, withoutReservationClaims } from './placeReservation'
import type { PlaceReservation } from './placeReservation'

export interface WebSpot {
  reservation?: PlaceReservation
  season?: SeasonInfo
  seasonalVariants?: SeasonalVariant[]
  /** Supported AI hobby classifications and the single display slot assigned after filtering. */
  matchedHobbies?: string[]
  hobby?: string
  /** Selected moods supported by the evidence for this candidate. */
  matchedActivities?: string[]
  /** Transient routing result. Stripped before persistence and sharing. */
  travel?: DriveTravel
  /** Live Google Places rating; excluded from persistence and sharing. */
  googleRating?: PlaceRating
  /** Live place photo; excluded from persistence and sharing. */
  googlePhoto?: SearchPlacePhoto
  event?: EventSchedule
  id: string
  name: string
  area: string
  summary: string
  matchReason: string
  sourceUrl: string
  retrievedAt: string
  verification: 'unconfirmed'
  mode: 'live' | 'sample'
  recommendations?: Recommendation[]
  tags?: string[]
  likedFor?: string[]
  /** Local user annotation. Never supplied by search providers or used as source evidence. */
  manualCategories?: ManualCategories
}
export interface WebSearchResult {
  seasonalOmitted?: number
  searchBackend?: 'brave'
  searchAttribution?: { html: string }
  spots: WebSpot[]
  query: {
    drive?: DriveQuery
    purpose?: 'events' | typeof PLACE_LOOKUP_PURPOSE | typeof PREFERENCE_PURPOSE
    preferenceTags?: string[]
    eventDates?: EventDates
    region: string
    theme: string
    stationId?: string
    location?: DiscoveryCenter
    locationSearch?: true
  }
  retrievedAt: string
  mode: 'live' | 'sample'
  omitted: number
  kind?: 'comparison'
  reports?: ProviderReport[]
  duplicates?: number
}

export function sameWebSpot(a: WebSpot, b: WebSpot) {
  return a.id === b.id || Boolean(a.recommendations && b.recommendations && samePlace(a, b))
}

const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('形式を確認できません。')
  return v as Record<string, unknown>
}
const shortText = (v: unknown, max = 300): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max || /[\u0000-\u001f\u007f]/u.test(v))
    throw new Error('文字情報を確認できません。')
  return v.trim()
}
const stamp = (v: unknown): string => {
  const value = shortText(v, 40)
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value)))
    throw new Error('検索日時を確認できません。')
  return value
}

/** Stable identity ignores fragment/tracking and query order, not the source itself. */
export function sourceIdentity(value: string, comparison = false): string {
  const url = comparison ? outboundHttpsUrl(value) : researchSourceUrl(value)
  url.hash = ''
  for (const key of [...url.searchParams.keys()])
    if (/^utm_/i.test(key)) url.searchParams.delete(key)
  url.searchParams.sort()
  return url.href
}

export function decodeSavedWebSpots(value: unknown): WebSpot[] {
  if (!Array.isArray(value) || value.length > 500) throw new Error('保存件数を確認できません。')
  const ids = new Set<string>()
  const sources = new Set<string>()
  return value.map((entry) => {
    const s = record(entry)
    const fields = [
      'reservation',
      'event',
      'season',
      'seasonalVariants',
      'id',
      'name',
      'area',
      'summary',
      'matchReason',
      'sourceUrl',
      'retrievedAt',
      'verification',
      'mode',
      'recommendations',
      'tags',
      'likedFor',
      'matchedHobbies',
      'matchedActivities',
      'hobby',
      'manualCategories',
    ]
    if (Object.keys(s).some((key) => !fields.includes(key)))
      throw new Error('不明な保存項目があります。')
    const id = shortText(s.id, 80)
    if (!/^web_(live|sample)_[a-f0-9]{64}$/.test(id) || ids.has(id))
      throw new Error('保存IDが不正です。')
    if (s.verification !== 'unconfirmed' || !['live', 'sample'].includes(String(s.mode)))
      throw new Error('確認状態が不正です。')
    const mode = s.mode as WebSpot['mode']
    if (!id.startsWith(`web_${mode}_`)) throw new Error('保存IDと取得元が一致しません。')
    const metadata = comparisonMetadata(s)
    const sourceUrl = (metadata ? outboundHttpsUrl : researchSourceUrl)(
      shortText(s.sourceUrl, 2048),
    ).href
    const identity = metadata
      ? comparisonIdentity(mode, s)
      : `${mode}:${sourceIdentity(sourceUrl)}${mode === 'sample' ? ':' + shortText(s.name) : ''}`
    if (sources.has(identity)) throw new Error('同じ出典が重複しています。')
    ids.add(id)
    sources.add(identity)
    const reservation = decodePlaceReservation(s.reservation)
    return {
      id,
      name: shortText(s.name),
      area: shortText(s.area),
      summary: withoutReservationClaims(shortText(s.summary)),
      matchReason: withoutReservationClaims(shortText(s.matchReason)),
      sourceUrl,
      retrievedAt: stamp(s.retrievedAt),
      verification: 'unconfirmed',
      mode,
      ...metadata,
      ...(reservation ? { reservation } : {}),
      ...(s.manualCategories === undefined
        ? {}
        : { manualCategories: decodeManualCategories(s.manualCategories) }),
    }
  })
}

export async function parseWebSearchResult(
  value: unknown,
  expected: WebSearchResult['query'],
): Promise<WebSearchResult> {
  const data = record(value)
  const reports =
    data.kind === 'comparison'
      ? decodeReports(data.reports, data.searchBackend === 'brave' && !!expected.drive)
      : undefined
  const poolLimit =
    reports?.[0]?.provider === 'gemini'
      ? providerCandidateLimits.gemini * (reports[0].supplemented ? 2 : 1)
      : 20
  const query = record(data.query)
  const drive = query.drive === undefined ? undefined : decodeDriveQuery(query.drive)
  if (
    !sameDriveQuery(drive, expected.drive) ||
    (drive && (drive.mode === 'events') !== (query.purpose === 'events'))
  )
    throw new Error('ドライブの検索条件と結果が一致しません。')
  const dates = query.purpose === 'events' ? decodeEventDates(query.eventDates) : undefined
  if (
    (query.purpose !== undefined &&
      query.purpose !== 'events' &&
      query.purpose !== PREFERENCE_PURPOSE &&
      query.purpose !== PLACE_LOOKUP_PURPOSE) ||
    (dates
      ? query.theme !== 'イベント' || data.kind !== 'comparison'
      : query.eventDates !== undefined) ||
    expected.purpose !== query.purpose ||
    !sameEventDates(expected.eventDates, dates)
  )
    throw new Error('イベントの検索条件と結果が一致しません。')
  const preferenceTags =
    query.purpose === PREFERENCE_PURPOSE ? decodePreferenceTags(query.preferenceTags) : undefined
  if (
    JSON.stringify(preferenceTags) !== JSON.stringify(expected.preferenceTags) ||
    (query.purpose !== PREFERENCE_PURPOSE && query.preferenceTags !== undefined) ||
    (query.purpose === PREFERENCE_PURPOSE &&
      (data.kind !== 'comparison' ||
        (drive &&
          (drive.mode !== 'conditions' || drive.hobbies.length || drive.activities.length))))
  )
    throw new Error('好みの検索条件と結果が一致しません。')
  if (
    query.purpose === PLACE_LOOKUP_PURPOSE &&
    (data.kind !== 'comparison' ||
      query.region !== PLACE_LOOKUP_REGION ||
      query.drive !== undefined ||
      query.location !== undefined ||
      query.stationId !== undefined ||
      query.locationSearch !== undefined)
  )
    throw new Error('場所名の検索条件と結果が一致しません。')
  if (
    (expected.location !== undefined &&
      (!validDiscoveryCenter(query.location) || !sameCenter(query.location, expected.location))) ||
    (query.location !== undefined &&
      (!validDiscoveryCenter(query.location) ||
        query.region !== LOCATION_REGION ||
        query.stationId !== undefined ||
        data.kind !== 'comparison')) ||
    (query.locationSearch !== undefined &&
      (query.locationSearch !== true ||
        query.region !== LOCATION_REGION ||
        query.stationId !== undefined ||
        query.location !== undefined ||
        data.kind !== 'comparison')) ||
    (data.kind !== 'comparison' && query.region !== '京都市') ||
    query.region !== expected.region ||
    query.theme !== expected.theme ||
    (expected.stationId !== undefined && query.stationId !== expected.stationId) ||
    (query.stationId !== undefined &&
      (!railStation(query.stationId) ||
        query.region !== stationRegion(railStation(query.stationId)!)))
  )
    throw new Error('検索条件と結果が一致しません。再検索は自動では行いません。')
  if (
    !['live', 'sample'].includes(String(data.mode)) ||
    !Array.isArray(data.spots) ||
    data.spots.length > (data.kind === 'comparison' ? 20 : 3)
  )
    throw new Error('検索結果の形式を確認できません。')
  if (
    !Number.isInteger(data.omitted) ||
    Number(data.omitted) < 0 ||
    Number(data.omitted) > (data.kind === 'comparison' ? poolLimit : 3)
  )
    throw new Error('検索結果の件数を確認できません。')
  const seasonalOmitted = data.seasonalOmitted
  if (
    seasonalOmitted !== undefined &&
    (!Number.isInteger(seasonalOmitted) ||
      Number(seasonalOmitted) < 0 ||
      Number(seasonalOmitted) > Number(data.omitted))
  )
    throw new Error('季節による除外件数を確認できません。')
  const mode = data.mode as WebSpot['mode']
  const retrievedAt = stamp(data.retrievedAt)
  const spots: WebSpot[] = []
  const seen = new Set<string>()
  for (const entry of data.spots) {
    const s = record(entry)
    if (s.verification !== 'unconfirmed') throw new Error('検索結果の確認状態が不正です。')
    const metadata = comparisonMetadata(s)
    if (Boolean(metadata?.event) !== Boolean(dates))
      throw new Error('イベントの開催情報がありません。')
    if (metadata?.matchedHobbies) decodeHobbyMatches(metadata.matchedHobbies, searchHobbies(drive))
    if (metadata?.matchedActivities)
      decodeActivityMatches(metadata.matchedActivities, searchActivities(drive))
    for (const variant of metadata?.seasonalVariants ?? []) {
      if (variant.matchedHobbies) decodeHobbyMatches(variant.matchedHobbies, searchHobbies(drive))
      if (variant.matchedActivities)
        decodeActivityMatches(variant.matchedActivities, searchActivities(drive))
    }
    if (dates) decodeEventSchedule(s.event, dates)
    if ((data.kind === 'comparison') !== Boolean(metadata))
      throw new Error('検索方法と候補が一致しません。')
    const sourceUrl = (metadata ? outboundHttpsUrl : researchSourceUrl)(
      shortText(s.sourceUrl, 2048),
    ).href
    // Demo fixtures may use one site entrance for different fictitious places.
    const identity = metadata
      ? comparisonIdentity(mode, s)
      : `${mode}:${sourceIdentity(sourceUrl)}${mode === 'sample' ? ':' + shortText(s.name) : ''}`
    if (seen.has(identity)) continue
    seen.add(identity)
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity))
    const hash = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
    const googleRating = mode === 'live' ? decodePlaceRating(s.googleRating) : undefined
    const googlePhoto = mode === 'live' ? decodeSearchPlacePhoto(s.googlePhoto) : undefined
    const reservation = decodePlaceReservation(s.reservation)
    spots.push({
      id: `web_${mode}_${hash}`,
      name: shortText(s.name),
      area: shortText(s.area),
      summary: withoutReservationClaims(shortText(s.summary)),
      matchReason: withoutReservationClaims(shortText(s.matchReason)),
      sourceUrl,
      retrievedAt,
      verification: 'unconfirmed',
      mode,
      ...metadata,
      ...(googleRating ? { googleRating } : {}),
      ...(googlePhoto ? { googlePhoto } : {}),
      ...(reservation ? { reservation } : {}),
      ...(drive
        ? {
            travel:
              s.travel === undefined
                ? { status: 'unconfirmed' as const }
                : decodeDriveTravel(s.travel, mode),
          }
        : {}),
    })
  }
  const searchAttribution = data.searchAttribution
  const brave = data.searchBackend === 'brave'
  if (
    data.searchBackend !== undefined &&
    (!brave ||
      reports?.length !== 1 ||
      reports[0]?.provider !== 'gemini' ||
      searchAttribution !== undefined)
  )
    throw new Error('検索元の情報を確認できません。')
  if (
    !brave &&
    reports?.[0]?.provider === 'gemini' &&
    reports[0].state === 'completed' &&
    searchAttribution === undefined
  )
    throw new Error('Google検索の出典情報を確認できません。')
  if (searchAttribution !== undefined) {
    const attribution = record(searchAttribution)
    if (
      Object.keys(attribution).length !== 1 ||
      typeof attribution.html !== 'string' ||
      !attribution.html.trim() ||
      attribution.html.length > 100_000 ||
      data.kind !== 'comparison' ||
      !Array.isArray(data.reports) ||
      data.reports.length !== 1 ||
      data.reports[0]?.provider !== 'gemini'
    )
      throw new Error('Google検索の出典情報を確認できません。')
  }
  return {
    ...(seasonalOmitted !== undefined ? { seasonalOmitted: Number(seasonalOmitted) } : {}),
    ...(brave ? { searchBackend: 'brave' as const } : {}),
    ...(searchAttribution
      ? { searchAttribution: { html: (searchAttribution as { html: string }).html } }
      : {}),
    spots,
    query: {
      ...(drive ? { drive } : {}),
      ...(dates ? { purpose: 'events' as const, eventDates: dates } : {}),
      ...(query.purpose === PLACE_LOOKUP_PURPOSE ? { purpose: PLACE_LOOKUP_PURPOSE } : {}),
      ...(preferenceTags ? { purpose: PREFERENCE_PURPOSE, preferenceTags } : {}),
      region: shortText(query.region, 120),
      theme: shortText(query.theme, 80),
      ...(typeof query.stationId === 'string' ? { stationId: query.stationId } : {}),
      ...(validDiscoveryCenter(query.location) ? { location: query.location } : {}),
      ...(query.locationSearch === true ? { locationSearch: true as const } : {}),
    },
    retrievedAt,
    mode,
    omitted: Number(data.omitted) + data.spots.length - spots.length,
    ...(data.kind === 'comparison'
      ? {
          kind: 'comparison' as const,
          reports: reports!,
          duplicates: duplicateCount(data.duplicates, poolLimit),
        }
      : {}),
  }
}

function comparisonMetadata(
  s: Record<string, unknown>,
):
  | Pick<
      WebSpot,
      | 'recommendations'
      | 'tags'
      | 'likedFor'
      | 'event'
      | 'matchedHobbies'
      | 'matchedActivities'
      | 'hobby'
      | 'season'
      | 'seasonalVariants'
    >
  | undefined {
  if (s.recommendations === undefined) {
    if (
      s.season !== undefined ||
      s.seasonalVariants !== undefined ||
      s.tags !== undefined ||
      s.likedFor !== undefined ||
      s.event !== undefined ||
      s.matchedHobbies !== undefined ||
      s.matchedActivities !== undefined ||
      s.hobby !== undefined
    )
      throw new Error('提案元がありません。')
    return undefined
  }
  const recommendations = decodeRecommendations(s.recommendations)
  const tags = decodeTags(s.tags)
  const season = s.season === undefined ? undefined : decodeSeason(s.season)
  if (
    season &&
    !recommendations.some(
      (r) => sourceIdentity(r.sourceUrl, true) === sourceIdentity(season.sourceUrl, true),
    )
  )
    throw new Error('シーズンの出典が候補と一致しません。')
  if (
    !recommendations.some(
      (r) =>
        sourceIdentity(r.sourceUrl, true) === sourceIdentity(shortText(s.sourceUrl, 2048), true),
    )
  )
    throw new Error('提案元と出典が一致しません。')
  const likedFor = s.likedFor === undefined ? undefined : decodeTags(s.likedFor)
  if (likedFor?.some((t) => !tags.includes(t))) throw new Error('好みの理由が不正です。')
  const matchedHobbies =
    s.matchedHobbies === undefined ? undefined : decodeHobbyMatches(s.matchedHobbies)
  if (
    matchedHobbies
      ? typeof s.hobby !== 'string' || !matchedHobbies.includes(s.hobby)
      : s.hobby !== undefined
  )
    throw new Error('表示する趣味と候補が一致しません。')
  return {
    ...(season ? { season } : {}),
    ...(s.seasonalVariants === undefined
      ? {}
      : { seasonalVariants: decodeSeasonalVariants(s.seasonalVariants) }),
    ...(matchedHobbies ? { matchedHobbies, hobby: s.hobby as string } : {}),
    ...(s.matchedActivities === undefined
      ? {}
      : { matchedActivities: decodeActivityMatches(s.matchedActivities) }),
    ...(s.event === undefined ? {} : { event: decodeEventSchedule(s.event) }),
    recommendations: recommendations.map((recommendation) => ({
      ...recommendation,
      reason: withoutReservationClaims(recommendation.reason),
    })),
    tags,
    ...(likedFor === undefined ? {} : { likedFor }),
  }
}

function decodeSeasonalVariants(value: unknown): SeasonalVariant[] {
  if (!Array.isArray(value) || !value.length)
    throw new Error('季節の推薦根拠の件数を確認できません。')
  return value.map((entry) => {
    const v = record(entry)
    if (
      Object.keys(v).some(
        (k) =>
          ![
            'summary',
            'matchReason',
            'sourceUrl',
            'recommendations',
            'tags',
            'matchedHobbies',
            'matchedActivities',
            'season',
          ].includes(k),
      )
    )
      throw new Error('季節の推薦根拠の形式を確認できません。')
    const matchedHobbies =
      v.matchedHobbies === undefined ? undefined : decodeHobbyMatches(v.matchedHobbies)
    // Reuse the same source, provider and period validation as an unmerged candidate.
    // The strict field list above excludes recursive variants and user annotations.
    const metadata = comparisonMetadata({ ...v, hobby: matchedHobbies?.[0] })
    if (!metadata?.recommendations) throw new Error('季節の推薦根拠に提案元がありません。')
    return {
      summary: withoutReservationClaims(shortText(v.summary)),
      matchReason: withoutReservationClaims(shortText(v.matchReason)),
      sourceUrl: outboundHttpsUrl(shortText(v.sourceUrl, 2048)).href,
      recommendations: metadata.recommendations,
      tags: metadata.tags,
      ...(matchedHobbies ? { matchedHobbies } : {}),
      ...(metadata.matchedActivities ? { matchedActivities: metadata.matchedActivities } : {}),
      ...(metadata.season ? { season: metadata.season } : {}),
    }
  })
}
function comparisonIdentity(mode: string, s: Record<string, unknown>) {
  const norm = (v: unknown) =>
    shortText(v)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s・「」『』]/gu, '')
  const event = s.event === undefined ? undefined : decodeEventSchedule(s.event)
  return `${mode}:comparison:${norm(s.name)}|${norm(s.area)}${event ? `|event:${event.startDate}:${event.endDate}:${norm(event.venue)}` : ''}`
}
function duplicateCount(v: unknown, max: number): number {
  if (!Number.isInteger(v) || Number(v) < 0 || Number(v) > max)
    throw new Error('重複件数が不正です。')
  return Number(v)
}
