import type { EventSchedule } from './eventSearch.ts'
import { mergeSeasonalVariants } from './seasonalVariants.ts'
import type { SeasonalVariant } from './seasonalVariants.ts'
import reviews from '../data/placeIdentityReviews.json' with { type: 'json' }
import { latestManualCategories } from './placeCategories.ts'
import type { ManualCategories } from './placeCategories.ts'
import { mergePlaceReservation } from './placeReservation.ts'
import type { PlaceReservation } from './placeReservation.ts'

interface Candidate extends Partial<SeasonalVariant> {
  reservation?: PlaceReservation
  retrievedAt?: string
  seasonalVariants?: SeasonalVariant[]
  matchedHobbies?: string[]
  hobby?: string
  event?: EventSchedule
  name: string
  area: string
  sourceUrl: string
  recommendations?: { provider: string; sourceUrl: string; reason: string }[]
  tags?: string[]
  likedFor?: string[]
  manualCategories?: ManualCategories
  mode?: string
}
export const normalizePlaceText = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s・「」『』]/gu, '')
function source(value: string) {
  const url = new URL(value)
  url.hash = ''
  for (const key of [...url.searchParams.keys()])
    if (/^utm_/i.test(key)) url.searchParams.delete(key)
  url.searchParams.sort()
  return url.href
}
export function reviewedPlaceIdentity(candidate: Candidate) {
  return reviews.find(
    (entry) =>
      entry.names.some((name) => normalizePlaceText(name) === normalizePlaceText(candidate.name)) &&
      entry.areas.some((area) => normalizePlaceText(area) === normalizePlaceText(candidate.area)) &&
      entry.sources.some((url) => source(url) === source(candidate.sourceUrl)),
  )?.id
}

/** Never infer that a shared name, ward or article URL identifies the same branch. */
export function samePlace(a: Candidate, b: Candidate) {
  if (a.mode !== b.mode || normalizePlaceText(a.name) !== normalizePlaceText(b.name)) return false
  if (
    Boolean(a.event) !== Boolean(b.event) ||
    (a.event &&
      b.event &&
      (a.event.startDate !== b.event.startDate ||
        a.event.endDate !== b.event.endDate ||
        normalizePlaceText(a.event.venue) !== normalizePlaceText(b.event.venue)))
  )
    return false
  if (normalizePlaceText(a.area) === normalizePlaceText(b.area)) return true
  const identity = reviewedPlaceIdentity(a)
  return Boolean(identity && identity === reviewedPlaceIdentity(b))
}
export function mergePlace<T extends Candidate>(first: T, second: T): T {
  const manualCategories = latestManualCategories(first.manualCategories, second.manualCategories)
  const recommendations = [...(first.recommendations ?? [])]
  for (const proposal of second.recommendations ?? [])
    if (!recommendations.some((r) => r.provider === proposal.provider))
      recommendations.push(proposal)
  const explicit = first.likedFor !== undefined || second.likedFor !== undefined
  const selected = [
    ...new Set([
      ...(first.likedFor ?? first.tags ?? []),
      ...(second.likedFor ?? second.tags ?? []),
    ]),
  ]
  const tags = [
    ...new Set([...(explicit ? selected : []), ...(first.tags ?? []), ...(second.tags ?? [])]),
  ].slice(0, 3)
  const merged = {
    ...first,
    ...(second.retrievedAt &&
    (!first.retrievedAt || Date.parse(second.retrievedAt) > Date.parse(first.retrievedAt))
      ? { retrievedAt: second.retrievedAt }
      : {}),
    reservation: mergePlaceReservation(first, second),
    ...(manualCategories ? { manualCategories } : {}),
    ...(first.event && second.event
      ? {
          event: {
            ...first.event,
            occursOn: [...new Set([...first.event.occursOn, ...second.event.occursOn])]
              .sort()
              .slice(0, 2),
          },
        }
      : {}),
    recommendations,
    tags,
    ...(first.hobby || second.hobby ? { hobby: first.hobby ?? second.hobby } : {}),
    ...(first.matchedHobbies || second.matchedHobbies
      ? {
          matchedHobbies: [
            ...new Set([...(first.matchedHobbies ?? []), ...(second.matchedHobbies ?? [])]),
          ],
        }
      : {}),
    ...(explicit ? { likedFor: selected.filter((tag) => tags.includes(tag)) } : {}),
    ...(first.matchedActivities || second.matchedActivities
      ? {
          matchedActivities: [
            ...new Set([...(first.matchedActivities ?? []), ...(second.matchedActivities ?? [])]),
          ],
        }
      : {}),
    ...mergeSeasonalVariants(first, second),
  }
  if (!merged.reservation) delete merged.reservation
  return merged
}
/** A view only: original snapshots, IDs and individual selections stay in storage. */
export function groupPlaces<T extends Candidate>(candidates: T[]): T[] {
  const result: T[] = []
  for (const candidate of candidates) {
    const index = result.findIndex(
      (previous) =>
        previous.recommendations && candidate.recommendations && samePlace(previous, candidate),
    )
    if (index < 0) result.push(candidate)
    else result[index] = mergePlace(result[index], candidate)
  }
  return result
}
