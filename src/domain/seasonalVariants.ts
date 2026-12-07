import type { SeasonInfo } from './seasonalSearch.ts'

/** Keep each search purpose with its own evidence when duplicate places are merged. */
export interface SeasonalVariant {
  summary: string
  matchReason: string
  sourceUrl: string
  recommendations: { provider: string; sourceUrl: string; reason: string }[]
  tags?: string[]
  matchedHobbies?: string[]
  matchedActivities?: string[]
  season?: SeasonInfo
}
interface Candidate extends Partial<SeasonalVariant> {
  seasonalVariants?: SeasonalVariant[]
  hobby?: string
  likedFor?: string[]
}

function variants(spot: Candidate): SeasonalVariant[] {
  if (spot.seasonalVariants) return spot.seasonalVariants
  if (!spot.summary || !spot.matchReason || !spot.sourceUrl || !spot.recommendations) return []
  return [
    {
      summary: spot.summary,
      matchReason: spot.matchReason,
      sourceUrl: spot.sourceUrl,
      recommendations: spot.recommendations,
      ...(spot.tags ? { tags: spot.tags } : {}),
      ...(spot.matchedHobbies ? { matchedHobbies: spot.matchedHobbies } : {}),
      ...(spot.matchedActivities ? { matchedActivities: spot.matchedActivities } : {}),
      ...(spot.season ? { season: spot.season } : {}),
    },
  ]
}

function presentation(variants: SeasonalVariant[]) {
  const primary = variants.find((v) => v.season) ?? variants[0]
  const recommendations = [primary, ...variants]
    .flatMap((v) => v.recommendations)
    .filter((r, i, all) => all.findIndex((other) => other.provider === r.provider) === i)
  return {
    summary: primary.summary,
    matchReason: primary.matchReason,
    sourceUrl: primary.sourceUrl,
    season: primary.season,
    recommendations,
  }
}

export function mergeSeasonalVariants(first: Candidate, second: Candidate) {
  if (!first.season && !second.season && !first.seasonalVariants && !second.seasonalVariants)
    return {}
  const seen = new Set<string>()
  const seasonalVariants = [...variants(first), ...variants(second)].filter((variant) => {
    const key = JSON.stringify(variant)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return seasonalVariants.length ? { seasonalVariants, ...presentation(seasonalVariants) } : {}
}

/** Rebuild only the current search view; stored snapshots and user annotations stay intact. */
export function selectSeasonalVariants<T extends Candidate>(
  spot: T,
  available: (variant: SeasonalVariant) => boolean,
): T | undefined {
  if (!spot.seasonalVariants) return spot
  const active = spot.seasonalVariants.filter(available)
  if (!active.length) return undefined
  const matchedHobbies = [...new Set(active.flatMap((v) => v.matchedHobbies ?? []))]
  const matchedActivities = [...new Set(active.flatMap((v) => v.matchedActivities ?? []))]
  return {
    ...spot,
    ...presentation(active),
    tags: [...new Set([...(spot.likedFor ?? []), ...active.flatMap((v) => v.tags ?? [])])].slice(
      0,
      3,
    ),
    matchedHobbies: matchedHobbies.length ? matchedHobbies : undefined,
    matchedActivities: matchedActivities.length ? matchedActivities : undefined,
    hobby: spot.hobby && matchedHobbies.includes(spot.hobby) ? spot.hobby : matchedHobbies[0],
  }
}
