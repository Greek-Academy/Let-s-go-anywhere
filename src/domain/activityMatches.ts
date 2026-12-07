import { driveActivities } from './driveSearch.ts'
import type { DriveQuery } from './driveSearch.ts'

export function searchActivities(drive?: DriveQuery): string[] {
  return drive?.mode === 'conditions' ? drive.activities : []
}

/** Each label describes this candidate, using only the selected, source-supported moods. */
export function decodeActivityMatches(
  value: unknown,
  allowed: readonly string[] = driveActivities,
): string[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > allowed.length ||
    new Set(value).size !== value.length ||
    value.some((activity) => typeof activity !== 'string' || !allowed.includes(activity))
  )
    throw new Error('候補と気分の対応を確認できません。')
  return [...value]
}
