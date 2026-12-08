import { validDiscoveryCenter } from './discoveryLocation.ts'
import type { DiscoveryCenter } from './discoveryLocation.ts'
import { railStation } from './railStations.ts'

export const ROUTE_LIFETIME_MS = 5 * 60 * 1000
export interface RouteQuery {
  origin: { stationId: string } | { location: DiscoveryCenter }
  destination: { name: string; area: string }
  avoidHighways: boolean
  mode: 'live' | 'sample'
}
export interface ComparedRoute {
  id: string
  description: string | null
  distanceMeters: number | null
  usualSeconds: number | null
  currentSeconds: number | null
}
export interface RouteComparison {
  mode: 'live' | 'sample'
  departureAt: string
  checkedAt: string
  expiresAt: string
  routes: ComparedRoute[]
}
const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw new Error('経路情報の形式を確認できません。')
  return v as Record<string, unknown>
}
const text = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max || /[\u0000-\u001f\u007f]/u.test(v))
    throw new Error('経路情報の文字を確認できません。')
  return v.trim()
}
export function decodeRouteQuery(value: unknown): RouteQuery {
  const v = record(value)
  const origin = record(v.origin)
  const destination = record(v.destination)
  if (
    Object.keys(v).some((k) => !['origin', 'destination', 'avoidHighways', 'mode'].includes(k)) ||
    Object.keys(origin).length !== 1 ||
    Object.keys(destination).some((k) => !['name', 'area'].includes(k)) ||
    typeof v.avoidHighways !== 'boolean' ||
    !['live', 'sample'].includes(v.mode as string)
  )
    throw new Error('出発地と目的地を確認してください。')
  let parsedOrigin: RouteQuery['origin']
  if (typeof origin.stationId === 'string' && railStation(origin.stationId))
    parsedOrigin = { stationId: origin.stationId }
  else if (validDiscoveryCenter(origin.location))
    parsedOrigin = { location: { ...origin.location } }
  else throw new Error('出発地を選び直してください。')
  return {
    origin: parsedOrigin,
    destination: { name: text(destination.name, 160), area: text(destination.area, 160) },
    avoidHighways: v.avoidHighways,
    mode: v.mode as RouteQuery['mode'],
  }
}
export function decodeRouteComparison(value: unknown): RouteComparison {
  const v = record(value)
  const stamp = (value: unknown) => {
    const s = text(value, 40)
    if (!Number.isFinite(Date.parse(s))) throw new Error('経路情報の取得時刻を確認できません。')
    return s
  }
  const departureAt = stamp(v.departureAt)
  const checkedAt = stamp(v.checkedAt)
  const expiresAt = stamp(v.expiresAt)
  if (
    !['live', 'sample'].includes(v.mode as string) ||
    Date.parse(checkedAt) < Date.parse(departureAt) ||
    Date.parse(expiresAt) - Date.parse(departureAt) !== ROUTE_LIFETIME_MS ||
    !Array.isArray(v.routes) ||
    v.routes.length > 3
  )
    throw new Error('経路情報を確認できません。')
  const number = (value: unknown, max: number): number | null => {
    if (value === null) return null
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max)
      throw new Error('所要時間を確認できません。')
    return value
  }
  const ids = new Set<string>()
  const routes = v.routes.map((entry) => {
    const r = record(entry)
    const id = text(r.id, 40)
    if (ids.has(id)) throw new Error('経路が重複しています。')
    ids.add(id)
    return {
      id,
      description: r.description === null ? null : text(r.description, 300),
      distanceMeters: number(r.distanceMeters, 3_000_000),
      usualSeconds: number(r.usualSeconds, 172800),
      currentSeconds: number(r.currentSeconds, 172800),
    }
  })
  return { mode: v.mode as RouteComparison['mode'], departureAt, checkedAt, expiresAt, routes }
}
export function routesAreFresh(result: RouteComparison, now = Date.now()) {
  return Date.parse(result.departureAt) <= now && Date.parse(result.expiresAt) > now
}
