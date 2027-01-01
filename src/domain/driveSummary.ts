import { railStation } from './railStations'
import type { WebSearchResult } from './webSearch'
import { sameCenter } from './discoveryLocation'
import { sameDriveQuery } from './driveSearch'
import type { DriveQuery } from './driveSearch'
import type { SearchDraft } from '../state/WebSearchState'

export function driveLabel(drive: DriveQuery | undefined, theme: string) {
  if (!drive || drive.mode === 'free') return theme
  if (drive.mode === 'default') return drive.hobbies.join('・') || 'ジャンル指定なし'
  return (
    [...drive.activities, drive.road, drive.timing, drive.pace]
      .filter((t) => t !== 'こだわらない')
      .join('・') || '気分指定なし'
  )
}

export function queryLabel(query: WebSearchResult['query']) {
  const station = railStation(query.stationId)
  const origin = station
    ? station.name + '駅'
    : query.location || query.locationSearch
      ? '現在地'
      : query.region
  return [
    origin,
    driveLabel(query.drive, query.theme),
    query.drive && '片道' + query.drive.duration,
  ]
    .filter(Boolean)
    .join(' ／ ')
}

export function sameSearch(query: WebSearchResult['query'], draft: SearchDraft) {
  return (
    !query.locationSearch &&
    query.stationId === draft.stationId &&
    sameCenter(query.location, draft.location) &&
    query.theme === draft.theme &&
    sameDriveQuery(query.drive, draft.drive)
  )
}
