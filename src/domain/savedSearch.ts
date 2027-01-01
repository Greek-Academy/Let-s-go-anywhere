import type { WebSearchResult, WebSpot } from './webSearch'
import { sameWebSpot } from './webSearch'

/** Link a saved item to one search, keeping the origin and times from that same result.
 * Prefer the exact snapshot when several searches include the same place. */
export function matchingSearch(results: WebSearchResult[], saved: WebSpot) {
  for (const result of results) {
    if (result.mode !== saved.mode || result.retrievedAt !== saved.retrievedAt) continue
    const spot = result.spots.find((s) => sameWebSpot(s, saved))
    if (spot) return { result, spot }
  }
  return undefined
}
