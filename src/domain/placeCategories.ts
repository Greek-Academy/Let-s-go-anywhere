import tags from '../data/recommendationTags.json' with { type: 'json' }
import { interests } from '../data/options.ts'

/** Shared vocabulary, independent of AI evidence and the user's current search. */
export const placeCategoryOptions = [...new Set([...tags, ...interests.map((i) => i.name)])]

export interface ManualCategories {
  values: string[]
  updatedAt: string
}

export function decodeCategoryValues(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > placeCategoryOptions.length ||
    new Set(value).size !== value.length ||
    value.some((v) => typeof v !== 'string' || !placeCategoryOptions.includes(v))
  )
    throw new Error('カテゴリーを確認できません。')
  return placeCategoryOptions.filter((v) => value.includes(v))
}

export function decodeManualCategories(value: unknown): ManualCategories {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('本人のカテゴリーを確認できません。')
  const entry = value as Record<string, unknown>
  const date = entry.updatedAt
  if (
    Object.keys(entry).some((key) => !['values', 'updatedAt'].includes(key)) ||
    typeof date !== 'string' ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString() !== date
  )
    throw new Error('カテゴリーの更新日時を確認できません。')
  return { values: decodeCategoryValues(entry.values), updatedAt: date }
}

/** Empty values are an explicit reset. Never union an old selection back into a newer edit. */
export function latestManualCategories(
  ...entries: (ManualCategories | undefined)[]
): ManualCategories | undefined {
  return entries
    .filter((e): e is ManualCategories => !!e)
    .sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) ||
        Number(a.values.length > 0) - Number(b.values.length > 0) ||
        JSON.stringify(a.values).localeCompare(JSON.stringify(b.values)),
    )[0]
}

export function placePreferenceTags(spot: {
  manualCategories?: ManualCategories
  likedFor?: string[]
  tags?: string[]
  matchedHobbies?: string[]
}) {
  const automatic = spot.tags?.length ? spot.tags : (spot.matchedHobbies ?? [])
  // Untouched legacy likedFor (including []) keeps its original meaning.
  if (!spot.manualCategories) return spot.likedFor ?? automatic
  return spot.manualCategories.values.length ? spot.manualCategories.values : automatic
}
