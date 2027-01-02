/** OSM facility coordinates, matched by name and municipality or chosen by the user; never an area geocode. */
export interface PlaceLocation {
  provider: 'openstreetmap'
  sourceId: string
  name: string
  address: string
  latitude: number
  longitude: number
  retrievedAt: string
  confirmedAt?: string
}
export interface LocationBinding {
  recordKey: string
  location: PlaceLocation
}
export interface LocationQuery {
  name: string
  area: string
  refresh?: boolean
}
const fail = (): never => {
  throw new Error('位置情報の形式を確認できません。')
}
const text = (v: unknown, max: number, empty = false): string =>
  typeof v === 'string' &&
  v.length <= max &&
  (empty || v.trim()) &&
  !/[\u0000-\u001f\u007f]/u.test(v)
    ? v.trim()
    : fail()
const timestamp = (v: unknown): string => {
  const s = text(v, 40)
  return /^\d{4}-\d\d-\d\dT/.test(s) && Number.isFinite(Date.parse(s)) ? s : fail()
}
export function decodeLocationQuery(value: unknown): LocationQuery {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail()
  const v = value as Record<string, unknown>
  if (
    Object.keys(v).some((k) => !['name', 'area', 'refresh'].includes(k)) ||
    (v.refresh !== undefined && typeof v.refresh !== 'boolean')
  )
    return fail()
  return {
    name: text(v.name, 120),
    area: text(v.area, 120, true),
    ...(v.refresh ? { refresh: true } : {}),
  }
}
export function decodePlaceLocation(value: unknown): PlaceLocation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail()
  const v = value as Record<string, unknown>
  if (
    Object.keys(v).some(
      (k) =>
        ![
          'provider',
          'sourceId',
          'name',
          'address',
          'latitude',
          'longitude',
          'retrievedAt',
          'confirmedAt',
        ].includes(k),
    ) ||
    v.provider !== 'openstreetmap' ||
    typeof v.sourceId !== 'string' ||
    !/^(node|way|relation)\/[1-9]\d{0,15}$/.test(v.sourceId) ||
    typeof v.latitude !== 'number' ||
    !Number.isFinite(v.latitude) ||
    v.latitude < 20 ||
    v.latitude > 46 ||
    typeof v.longitude !== 'number' ||
    !Number.isFinite(v.longitude) ||
    v.longitude < 122 ||
    v.longitude > 154
  )
    return fail()
  return {
    provider: 'openstreetmap',
    sourceId: v.sourceId,
    name: text(v.name, 200),
    address: text(v.address, 600),
    latitude: v.latitude,
    longitude: v.longitude,
    retrievedAt: timestamp(v.retrievedAt),
    ...(v.confirmedAt === undefined ? {} : { confirmedAt: timestamp(v.confirmedAt) }),
  }
}
export function decodeLocationBindings(value: unknown): LocationBinding[] {
  if (!Array.isArray(value) || value.length > 2500) return fail()
  const seen = new Set<string>()
  return value.map((v) => {
    if (
      !v ||
      Object.keys(v).some((k) => !['recordKey', 'location'].includes(k)) ||
      typeof v.recordKey !== 'string' ||
      !/^(web|outing|link)_[A-Za-z0-9_-]{1,160}$/.test(v.recordKey) ||
      seen.has(v.recordKey)
    )
      return fail()
    seen.add(v.recordKey)
    const location = decodePlaceLocation(v.location)
    if (!location.confirmedAt) return fail()
    return { recordKey: v.recordKey, location }
  })
}
export function locationSourceUrl(location: PlaceLocation) {
  return `https://www.openstreetmap.org/${location.sourceId}`
}
