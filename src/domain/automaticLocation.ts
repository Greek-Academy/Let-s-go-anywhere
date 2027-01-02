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

export function locationQueryFor(spot: Pick<WebSpot, 'mode' | 'name' | 'area' | 'event'>) {
  if (spot.mode !== 'live') return
  const name = (spot.event?.venue ?? spot.name).trim()
  if (!name || name.length > 120 || /https?:|@|[\r\n]/iu.test(name + spot.area)) return
  const area = normalized(spot.area).replace(/^日本/u, '')
  const pref = [...towns.keys()].find((p) => area.startsWith(p))
  if (!pref) return
  const rest = area.slice(pref.length)
  const town = towns.get(pref)!.find((parts) => {
    const city = parts.join('')
    return rest.startsWith(city) || rest.includes('郡' + city)
  })
  // Send the public name and administrative units only. No street address or GPS.
  if (!town) return
  return { name, area: [...town].reverse().concat(pref).join(', ') }
}

export function uniqueLocation(query: { name: string; area: string }, candidates: PlaceLocation[]) {
  const matches = candidates.filter((c) => {
    const address = normalized(c.address).replace(normalized(c.name), '')
    return (
      normalized(c.name) === normalized(query.name) &&
      query.area.split(', ').every((part) => address.includes(normalized(part)))
    )
  })
  if (matches.length !== 1) return
  // This timestamp records when the identity was established, not a check box.
  return { ...matches[0], confirmedAt: new Date().toISOString() }
}
