import type { Outing } from '../data/types'
import type { AppState } from '../state/model'
import type { WebSpot } from './webSearch'
import { sameWebSpot } from './webSearch'
import { groupPlaces } from './placeIdentity'
import { preferenceTopics, PREFERENCE_LIMIT } from './preferenceQuery'
import { placePreferenceTags } from './placeCategories'
import { withStoredCategories } from './placeCategoryState'
import { balancePreferenceCandidates } from './preferenceBalance'

type History = Pick<AppState, 'savedWebSpots' | 'savedEvents' | 'visitedPlaces'>
type Signal = { tags: string[]; liked: boolean; visited: boolean; rating?: number }
const known = (labels: string[]) => [...new Set(labels.filter((t) => preferenceTopics.includes(t)))]
const spotTags = (spot: WebSpot) => known(placePreferenceTags(spot))

/** Only explicit place characteristics, never demographics or the current hobby selections. */
export function inferPlacePreferences(
  history: History,
  outings: readonly Outing[],
  mode: WebSpot['mode'],
  catalogIsSample: boolean,
) {
  const signals: Signal[] = []
  const saved = groupPlaces(history.savedWebSpots.filter((s) => s.mode === mode))
  const visits = history.visitedPlaces.filter((p) => p.kind === 'web' && p.spot.mode === mode)
  for (const spot of saved) {
    const visit = visits.find((v) => v.kind === 'web' && sameWebSpot(v.spot, spot))
    signals.push({
      tags: spotTags(withStoredCategories(spot, history)),
      liked: true,
      visited: !!visit,
      rating: visit?.rating,
    })
  }
  for (const visit of visits) {
    if (visit.kind !== 'web' || saved.some((s) => sameWebSpot(s, visit.spot))) continue
    signals.push({ tags: spotTags(visit.spot), liked: false, visited: true, rating: visit.rating })
  }
  if (catalogIsSample === (mode === 'sample')) {
    for (const outing of outings) {
      const liked = history.savedEvents.includes(outing.id)
      const visit = history.visitedPlaces.find((v) => v.kind === 'outing' && v.id === outing.id)
      if (!liked && !visit) continue
      if (outing.lifecycle?.availability === 'withdrawn') continue
      signals.push({ tags: known(outing.tags), liked, visited: !!visit, rating: visit?.rating })
    }
  }
  const scores = new Map<string, number>()
  let evidenceCount = 0
  for (const signal of signals) {
    // An explicit rating overrides a like: visiting a place does not imply enjoying it.
    const weight =
      signal.rating === undefined
        ? signal.liked
          ? 2
          : signal.visited
            ? 1
            : 0
        : signal.rating >= 4
          ? signal.rating - 1
          : signal.rating <= 2
            ? -3
            : 0
    if (!signal.tags.length || !weight) continue
    if (weight > 0) evidenceCount++
    for (const tag of signal.tags)
      scores.set(tag, (scores.get(tag) ?? 0) + weight / signal.tags.length)
  }
  const topics = [...scores]
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1] || preferenceTopics.indexOf(a[0]) - preferenceTopics.indexOf(b[0]))
    .slice(0, PREFERENCE_LIMIT)
    .map(([tag]) => tag)
  return { topics, evidenceCount }
}

/** Keep ordinary results intact and balance new places after removing known destinations. */
export function newPreferenceCandidates(
  candidates: WebSpot[],
  normal: WebSpot[],
  history: History,
) {
  const knownPlaces = [
    ...normal,
    ...history.savedWebSpots,
    ...history.visitedPlaces.flatMap((v) => (v.kind === 'web' ? [v.spot] : [])),
  ]
  return balancePreferenceCandidates(
    groupPlaces(candidates).filter(
      (spot) => !knownPlaces.some((known) => sameWebSpot(spot, known)),
    ),
  )
}
