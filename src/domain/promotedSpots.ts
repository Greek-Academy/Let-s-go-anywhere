import { driveActivities, durationRange } from './driveSearch'
import type { DriveChoices, DriveQuery } from './driveSearch'
import type { DiscoveryCenter } from './discoveryLocation'
import { distanceMetres } from './nearbyStations'
import { outboundHttpsUrl } from './externalLinks'
import { samePlace } from './placeIdentity'
import type { WebSpot } from './webSearch'
import type { HiddenSpotCandidate } from './hiddenSpots'

export interface PromotedSpotInput {
  name: string
  area: string
  address: string
  lat: number
  lng: number
  summary: string
  officialUrl: string
  image: string
  imageCredit: string
  published: boolean
  sponsored: boolean
  targetActivities: DriveChoices['activities']
  startsOn: string
  endsOn: string
}
export interface PromotedSpot extends PromotedSpotInput {
  id: string
  revision: number
  updatedAt: string
}
export const promotedHiddenId = (id: string) => `promoted_${id}`
export const promotedSpotCandidate = (spot: PromotedSpot): HiddenSpotCandidate => ({
  name: spot.name,
  area: spot.area,
  sourceUrl: spot.officialUrl,
  mode: 'live',
})
export const emptyPromotedSpot = (): PromotedSpotInput => ({
  name: '',
  area: '',
  address: '',
  lat: 35,
  lng: 135,
  summary: '',
  officialUrl: '',
  image: '',
  imageCredit: '',
  published: false,
  sponsored: false,
  targetActivities: [],
  startsOn: '',
  endsOn: '',
})
const date = (value: unknown): value is string =>
  typeof value === 'string' &&
  (value === '' ||
    (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value))

/** The public document contains publishable information only; no contact or contract data. */
export function decodePromotedSpotInput(value: unknown): PromotedSpotInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('登録内容を確認してください。')
  const v = value as PromotedSpotInput
  if (Object.keys(v).sort().join() !== Object.keys(emptyPromotedSpot()).sort().join())
    throw new Error('登録項目が一致しません。')
  const text = (s: unknown, max: number, label: string) => {
    if (typeof s !== 'string' || !s.trim() || s.length > max || /[\u0000-\u001f\u007f]/u.test(s))
      throw new Error(`${label}を1〜${max}文字で入力してください。`)
    return s.trim()
  }
  if (
    !Number.isFinite(v.lat) ||
    v.lat < 20 ||
    v.lat > 46 ||
    !Number.isFinite(v.lng) ||
    v.lng < 122 ||
    v.lng > 154
  )
    throw new Error('緯度・経度は日本周辺の座標を入力してください。')
  if (typeof v.published !== 'boolean' || typeof v.sponsored !== 'boolean')
    throw new Error('公開設定を確認してください。')
  if (
    !Array.isArray(v.targetActivities) ||
    v.targetActivities.length > driveActivities.length ||
    new Set(v.targetActivities).size !== v.targetActivities.length ||
    v.targetActivities.some((activity) => !driveActivities.includes(activity))
  )
    throw new Error('表示対象の気分を選択肢から選んでください。')
  if (!date(v.startsOn) || !date(v.endsOn) || (v.startsOn && v.endsOn && v.startsOn > v.endsOn))
    throw new Error('掲載期間の開始日・終了日を確認してください。')
  if (
    typeof v.image !== 'string' ||
    v.image.length > 280000 ||
    (v.image !== '' && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v.image))
  )
    throw new Error('画像はJPEG・PNG・WebPで200KB以内にしてください。')
  if (
    typeof v.imageCredit !== 'string' ||
    v.imageCredit.length > 200 ||
    (v.image && !v.imageCredit.trim())
  )
    throw new Error('画像の提供元・利用許諾を入力してください。')
  let officialUrl: string
  try {
    officialUrl = outboundHttpsUrl(v.officialUrl).href
  } catch {
    throw new Error('公式URLはHTTPSの公開ページを入力してください。')
  }
  return {
    ...v,
    targetActivities: [...v.targetActivities],
    name: text(v.name, 100, 'スポット名'),
    area: text(v.area, 100, '地域'),
    address: text(v.address, 200, '所在地'),
    summary: text(v.summary, 300, '紹介文'),
    officialUrl,
    imageCredit: v.imageCredit.trim(),
  }
}
export function promotedIsActive(spot: PromotedSpot, today: string) {
  return (
    spot.published &&
    (!spot.startsOn || spot.startsOn <= today) &&
    (!spot.endsOn || today <= spot.endsOn)
  )
}
/** Distance bands are an explicit discovery heuristic, NOT an estimated driving duration.
 * 1 hour in the picker maps to 30 km of straight-line distance. No routing API is called.
 * The broad default includes nearby listings; only narrower choices impose a lower bound. */
export function promotedDistanceBand(duration: DriveChoices['duration']): [number, number] {
  const [min, max] = durationRange(duration)
  return [duration === '1〜5時間' ? 0 : min / 2, max / 2]
}
export function matchingPromotedSpots(
  spots: PromotedSpot[],
  center: DiscoveryCenter | null,
  drive: DriveQuery | undefined,
  today: string,
  hidden: string[],
) {
  if (
    drive?.mode !== 'conditions' ||
    !drive.activities.length ||
    !center ||
    !Number.isFinite(center.lat) ||
    !Number.isFinite(center.lng)
  )
    return []
  const [min, max] = promotedDistanceBand(drive.duration)
  const hiddenSpots = spots.filter((spot) => hidden.includes(promotedHiddenId(spot.id)))
  return spots
    .filter(
      (spot) =>
        promotedIsActive(spot, today) &&
        spot.targetActivities.some((activity) => drive.activities.includes(activity)) &&
        !hiddenSpots.some((hidden) => hidden.id === spot.id || samePromotedPlace(hidden, spot)),
    )
    .map((spot) => ({ spot, distanceKm: distanceMetres(center, spot) / 1000 }))
    .filter(({ distanceKm }) => distanceKm >= min && distanceKm <= max)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.spot.id.localeCompare(b.spot.id))
    .filter(
      ({ spot }, index, all) =>
        !all.slice(0, index).some(({ spot: other }) => samePromotedPlace(spot, other)),
    )
}
export function samePromotedPlace(a: PromotedSpot, b: PromotedSpot | WebSpot) {
  if ('mode' in b && (b.mode !== 'live' || b.event)) return false
  return samePlace(
    { name: a.name, area: a.area, sourceUrl: a.officialUrl, mode: 'live' },
    {
      name: b.name,
      area: b.area,
      sourceUrl: 'officialUrl' in b ? b.officialUrl : b.sourceUrl,
      mode: 'live',
    },
  )
}
export function excludePromotedDuplicates(spots: WebSpot[], promoted: PromotedSpot[]) {
  return spots.filter((spot) => !promoted.some((p) => samePromotedPlace(p, spot)))
}
