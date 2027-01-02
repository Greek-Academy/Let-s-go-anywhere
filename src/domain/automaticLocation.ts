import municipalityData from '../../tools/spot-comparison/gsi-municipalities.json' with { type: 'json' }
import type { PlaceLocation } from './placeLocation.ts'
import type { WebSpot } from './webSearch'

const normalized = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s・、,「」『』]/gu, '')

// 国土地理院の市区町村コード表を加工。町田市・四日市市などの途中で切らず、区まであれば区を優先する。
const towns = new Map<string, string[][]>()
for (const value of Object.values(municipalityData.municipalities)) {
  const [prefecture, area] = value.split(',')
  const units = area.split(/\s+/u)
  if (!towns.has(prefecture)) towns.set(prefecture, [])
  towns.get(prefecture)!.push(units)
}
for (const list of towns.values()) list.sort((a, b) => b.join('').length - a.join('').length)

const prefectures = [...towns.keys()]
function administrativeUnits(area: string) {
  const pref = prefectures.find((p) => area.startsWith(p))
  if (!pref) return
  const rest = area.slice(pref.length)
  const town = towns.get(pref)!.find((parts) => {
    const city = parts.join('')
    return rest.startsWith(city) || rest.includes('郡' + city)
  })
  return town && [...town].reverse().concat(pref)
}

export function locationQueryFor(spot: Pick<WebSpot, 'mode' | 'name' | 'area' | 'event'>) {
  if (spot.mode !== 'live') return
  const name = (spot.event?.venue ?? spot.name).trim()
  if (!name || name.length > 120 || /https?:|@|[\r\n]/iu.test(name + spot.area)) return
  const area = normalized(spot.area).replace(/^日本/u, '')
  const units = administrativeUnits(area)
  // Send the public name and administrative units only. No street address or GPS.
  if (!units) return
  return { name, area: units.join(', ') }
}

export function uniqueLocation(query: { name: string; area: string }, candidates: PlaceLocation[]) {
  const matches = candidates.filter((c) => {
    if (normalized(c.name) !== normalized(query.name)) return false
    // Match entire administrative units. 大阪市 differs from 東大阪市, just as
    // 淀川区 differs from 西淀川区. Accept both OSM order and joined addresses.
    const parts = c.address.split(/[,、，]/u).map(normalized)
    if (parts[0] === normalized(c.name)) parts.shift()
    const units = new Set(
      parts.flatMap((part) => administrativeUnits(part.replace(/^日本/u, '')) ?? [part]),
    )
    return query.area.split(', ').every((part) => units.has(normalized(part)))
  })
  if (matches.length !== 1) return
  // This timestamp records when the identity was established, not a check box.
  return { ...matches[0], confirmedAt: new Date().toISOString() }
}
