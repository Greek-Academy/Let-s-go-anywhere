import { decodeSearchPlacePhoto, type SearchPlacePhoto } from './placePhoto.ts'
import { decodeRouteQuery } from './routeComparison.ts'

export const REST_STOP_LIFETIME_MS = 10 * 60 * 1000
export const REST_STOP_INTERVAL_SECONDS = 30 * 60
export const REST_STOP_MAX_SECONDS = 24 * 60 * 60
export const restStopKinds = ['rest-area', 'roadside-station', 'cafe'] as const
export type RestStopKind = (typeof restStopKinds)[number]
export const restStopLabels: Record<RestStopKind, string> = {
  'rest-area': 'SA・PAなどの休憩施設',
  'roadside-station': '道の駅',
  cafe: 'カフェ',
}
export interface RestStop {
  googlePhoto?: SearchPlacePhoto
  id: string
  name: string
  kind: RestStopKind
  fromOriginSeconds: number
  remainingSeconds: number
  detourSeconds: number
  mapsUrl: string
  attributions: string[]
}
export interface RestStopSlot {
  targetSeconds: number
  status: 'found' | 'none' | 'unavailable'
  stop: RestStop | null
}
export interface RestStopResult {
  mode: 'sample' | 'live'
  checkedAt: string
  expiresAt: string
  route: { description: string | null; durationSeconds: number } | null
  slots: RestStopSlot[]
}
/** Reject explicit restrictions. A name without one does not establish parking availability. */
export function excludesPassengerCars(name: string): boolean {
  const label = name.normalize('NFKC').replace(/[\s・/()]/gu, '')
  return (
    /(?:大型(?:車両|自動車|車)?|トラック|貨物車|バス|二輪車?|バイク|緊急車両|関係者)(?:専用|限定|のみ)/u.test(
      label,
    ) ||
    /(?:一般車|普通車|乗用車)(?:両)?(?:は)?(?:利用|駐車|進入|入場)?(?:不可|禁止)/u.test(label) ||
    /(?:trucks?|buses|largevehicles?)(?:parking)?only/iu.test(label)
  )
}
export const decodeRestStopQuery = decodeRouteQuery
export function restStopTargets(durationSeconds: number): number[] {
  const targets: number[] = []
  for (
    let t = REST_STOP_INTERVAL_SECONDS;
    t <= durationSeconds - 15 * 60;
    t += REST_STOP_INTERVAL_SECONDS
  )
    targets.push(t)
  return targets
}
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('休憩候補の形式を確認できません。')
  return value as Record<string, unknown>
}
const text = (value: unknown, max = 300): string => {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/u.test(value)
  )
    throw new Error('休憩候補の情報を確認できません。')
  return value.trim()
}
const seconds = (value: unknown, max = REST_STOP_MAX_SECONDS): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max)
    throw new Error('休憩候補の所要時間を確認できません。')
  return value
}
export function decodeRestStopResult(value: unknown): RestStopResult {
  const v = record(value)
  const checkedAt = text(v.checkedAt, 40)
  const expiresAt = text(v.expiresAt, 40)
  if (
    !Number.isFinite(Date.parse(checkedAt)) ||
    Date.parse(expiresAt) - Date.parse(checkedAt) !== REST_STOP_LIFETIME_MS ||
    !['live', 'sample'].includes(v.mode as string)
  )
    throw new Error('休憩候補の取得時刻を確認できません。')
  const route = v.route === null ? null : record(v.route)
  const parsedRoute = route
    ? {
        description: route.description === null ? null : text(route.description),
        durationSeconds: seconds(route.durationSeconds),
      }
    : null
  const targets = parsedRoute ? restStopTargets(parsedRoute.durationSeconds) : []
  if (!Array.isArray(v.slots) || v.slots.length !== targets.length)
    throw new Error('休憩候補の区間を確認できません。')
  const ids = new Set<string>()
  let previousSeconds = 0
  const slots = v.slots.map((item, i): RestStopSlot => {
    const slot = record(item)
    if (
      slot.targetSeconds !== targets[i] ||
      !['found', 'none', 'unavailable'].includes(slot.status as string)
    )
      throw new Error('休憩候補の順序を確認できません。')
    let stop: RestStop | null = null
    if (slot.status === 'found') {
      const s = record(slot.stop)
      const id = text(s.id, 200)
      const mapsUrl = text(s.mapsUrl, 1500)
      const url = new URL(mapsUrl)
      const fromOriginSeconds = seconds(s.fromOriginSeconds)
      if (
        ids.has(id) ||
        !restStopKinds.includes(s.kind as RestStopKind) ||
        url.protocol !== 'https:' ||
        url.hostname !== 'www.google.com' ||
        !url.pathname.startsWith('/maps/') ||
        url.username ||
        url.password ||
        url.port ||
        fromOriginSeconds - previousSeconds < 15 * 60 ||
        Math.abs(fromOriginSeconds - targets[i]) > 12 * 60 ||
        !Array.isArray(s.attributions) ||
        s.attributions.length > 10
      )
        throw new Error('休憩候補の情報を確認できません。')
      previousSeconds = fromOriginSeconds
      ids.add(id)
      const googlePhoto = v.mode === 'live' ? decodeSearchPlacePhoto(s.googlePhoto) : undefined
      stop = {
        ...(googlePhoto ? { googlePhoto } : {}),
        id,
        name: text(s.name, 200),
        kind: s.kind as RestStopKind,
        fromOriginSeconds,
        remainingSeconds: seconds(s.remainingSeconds),
        detourSeconds: seconds(s.detourSeconds, 600),
        mapsUrl,
        attributions: s.attributions.map((a) => text(a, 300)),
      }
      if (excludesPassengerCars(stop.name))
        return { targetSeconds: targets[i], status: 'none', stop: null }
      if (stop.remainingSeconds < 900) throw new Error('目的地付近の候補は表示できません。')
    } else if (slot.stop !== null) throw new Error('休憩候補の状態を確認できません。')
    return { targetSeconds: targets[i], status: slot.status as RestStopSlot['status'], stop }
  })
  return { mode: v.mode as RestStopResult['mode'], checkedAt, expiresAt, route: parsedRoute, slots }
}
export function restStopsAreFresh(result: RestStopResult, now = Date.now()) {
  return Date.parse(result.checkedAt) <= now && now < Date.parse(result.expiresAt)
}
