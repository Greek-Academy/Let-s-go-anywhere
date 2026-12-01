import tags from '../data/recommendationTags.json' with { type: 'json' }
import { interests } from '../data/options.ts'
import { driveTheme, emptyDriveChoices } from './driveSearch.ts'
import type { WebSearchResult } from './webSearch.ts'

export const PREFERENCE_PURPOSE = 'preferences' as const
export const preferenceTopics = [...new Set([...tags, ...interests.map((i) => i.name)])]
export const PREFERENCE_LIMIT = 3
export const PREFERENCE_CARD_LABEL = 'あなたの好みからのおすすめ'

export function decodePreferenceTags(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > PREFERENCE_LIMIT ||
    new Set(value).size !== value.length ||
    value.some((tag) => typeof tag !== 'string' || !preferenceTopics.includes(tag))
  )
    throw new Error('好みの検索条件を確認できません。')
  return [...value]
}

/** Share the departure point and driving constraints, never the selected hobbies or free text. */
export function preferenceQuery(
  normal: WebSearchResult['query'],
  topics: string[],
): WebSearchResult['query'] {
  const drive = normal.drive
    ? {
        ...emptyDriveChoices(),
        mode: 'conditions' as const,
        hobbies: [],
        duration: normal.drive.duration,
        road: normal.drive.road,
        timing: normal.drive.timing,
        pace: normal.drive.pace,
      }
    : undefined
  return {
    purpose: PREFERENCE_PURPOSE,
    preferenceTags: decodePreferenceTags(topics),
    region: normal.region,
    ...(normal.location ? { location: normal.location } : { stationId: normal.stationId }),
    ...(drive ? { drive } : {}),
    theme: drive ? driveTheme(drive) : '好みに合う立ち寄り先',
  }
}
