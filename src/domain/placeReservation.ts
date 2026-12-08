import { validDate } from './evidence.ts'
import { outboundHttpsUrl } from './savedUrls.ts'

/** A source excerpt, never an inference from a place's category or booking link. */
export interface PlaceReservation {
  requirement: 'required' | 'conditional'
  evidence: string
  sourceUrl: string
  checkedAt: string
}

function requiresReservation(text: string): boolean {
  const excerpt = text.normalize('NFKC').replace(/\s+/gu, '')
  const rule = /完全予約制|事前予約制|予約制|要予約|予約必須|予約(?:が|は)必要|予約(?:が|を)必須/gu
  return [...excerpt.matchAll(rule)].some((match) => {
    const after = excerpt.slice(match.index + match[0].length)
    return !/^(?:では(?:あり)?(?:ません|ない|なく)|は(?:あり)?(?:ません|ない)|ありません|な(?:い|し|く)|とは限|を(?:廃止|終了)|でした|だった|ですか|でしょうか|か|[？?])/u.test(
      after,
    )
  })
}

export function decodePlaceReservation(value: unknown): PlaceReservation | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const v = value as Record<string, unknown>
  if (
    Object.keys(v).some(
      (key) => !['requirement', 'evidence', 'sourceUrl', 'checkedAt'].includes(key),
    ) ||
    !['required', 'conditional'].includes(String(v.requirement)) ||
    typeof v.evidence !== 'string' ||
    !v.evidence.trim() ||
    !requiresReservation(v.evidence) ||
    (v.requirement === 'required' && /予約(?:は|が)?不要|予約なし|予約無し/u.test(v.evidence)) ||
    v.evidence.length > 300 ||
    /[\u0000-\u001f\u007f]|<\/?[a-z]/iu.test(v.evidence) ||
    typeof v.sourceUrl !== 'string' ||
    typeof v.checkedAt !== 'string' ||
    !validDate(v.checkedAt)
  )
    return
  try {
    return {
      requirement: v.requirement as PlaceReservation['requirement'],
      evidence: v.evidence.trim(),
      sourceUrl: outboundHttpsUrl(v.sourceUrl).href,
      checkedAt: v.checkedAt,
    }
  } catch {
    return
  }
}

/** A fresh search with no evidence must not inherit an older saved requirement. */
export function mergePlaceReservation(
  first: { reservation?: PlaceReservation; retrievedAt?: string },
  second: { reservation?: PlaceReservation; retrievedAt?: string },
): PlaceReservation | undefined {
  if (first.retrievedAt && second.retrievedAt && first.retrievedAt !== second.retrievedAt)
    return Date.parse(first.retrievedAt) > Date.parse(second.retrievedAt)
      ? first.reservation
      : second.reservation
  if (first.reservation && second.reservation) {
    if (first.reservation.checkedAt !== second.reservation.checkedAt)
      return first.reservation.checkedAt > second.reservation.checkedAt
        ? first.reservation
        : second.reservation
    // Conflicting scopes should be checked at the source, not silently combined.
    if (
      first.reservation.requirement !== second.reservation.requirement ||
      first.reservation.evidence !== second.reservation.evidence
    )
      return
  }
  return first.reservation ?? second.reservation
}
