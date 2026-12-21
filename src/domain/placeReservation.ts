import { validDate } from './evidence.ts'
import { outboundHttpsUrl } from './savedUrls.ts'

/** A source excerpt, never an inference from a place's category or booking link. */
export interface PlaceReservation {
  requirement: 'required' | 'conditional'
  evidence: string
  sourceUrl: string
  checkedAt: string
}

export function hasReservationUncertainty(text: string): boolean {
  const excerpt = text.normalize('NFKC').replace(/\s+/gu, '')
  return (
    /[?？]|以前|従来|かつて|過去|昨年|当時|廃止|撤廃|解除|終了|中止|変更|移行|予定|検討|未定|不明|確認中|要確認|かもしれ|とは限|というわけ|わけでは|必ずしも|という意味|任意|可能性|見込み|表記例|表示例|記載例|必要性|否定|誤り|間違い|訂正/u.test(
      excerpt,
    ) || /(?:では|じゃ)(?:(?:ござい|あり)?ません|ない|なく)/u.test(excerpt)
  )
}

function requiresReservation(text: string): boolean {
  const excerpt = text.normalize('NFKC').replace(/\s+/gu, '')
  // Require an affirmative ending, rather than treating every unrecognised
  // continuation (e.g. 「ではございません」) as a positive statement.
  if (hasReservationUncertainty(text)) return false
  const rule = /完全予約制|事前予約制|予約制|要予約|予約必須|予約(?:が|は)必要|予約(?:が|を)必須/gu
  const matches = [...excerpt.matchAll(rule)]
  return (
    matches.length > 0 &&
    matches.every((match) => {
      if (/[非不無]/u.test(excerpt[match.index - 1] ?? '')) return false
      const after = excerpt.slice(match.index + match[0].length)
      const unwrapped = after.replace(/^[)\]】」』]+/u, '')
      return /^(?:です|でございます|である|となります|になります|となっています|となっております)?[)\]】」』]*(?=[。!！]|$)/u.test(
        unwrapped,
      )
    })
  )
}

/** Keep visible scopes even when the model incorrectly labels a rule as general. */
export function hasReservationScope(text: string): boolean {
  return /場合|団体|体験|ツアー|コース|限定|のみ|限り|以外|除く|ただし|但し|対象|[月火水木金土日]曜|平日|休日|祝日|週末|\d+(?:名|人|月|日|時)/u.test(
    text.normalize('NFKC').replace(/\s+/gu, ''),
  )
}

export function decodePlaceReservation(value: unknown): PlaceReservation | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const v = value as Record<string, unknown>
  if (
    Object.keys(v).some(
      (key) => !['requirement', 'evidence', 'sourceUrl', 'checkedAt'].includes(key),
    ) ||
    (v.requirement !== 'required' && v.requirement !== 'conditional') ||
    typeof v.evidence !== 'string' ||
    !v.evidence.trim() ||
    !requiresReservation(v.evidence) ||
    (/予約(?:は|が)?不要|予約なし|予約無し|予約の必要/u.test(
      v.evidence.normalize('NFKC').replace(/\s+/gu, ''),
    ) &&
      !/ただし|但し/u.test(v.evidence) &&
      !v.evidence
        .split(/[。！？!?]/u)
        .some((sentence) => hasReservationScope(sentence) && requiresReservation(sentence))) ||
    v.evidence.length > 300 ||
    /[\u0000-\u001f\u007f]|<\/?[a-z]/iu.test(v.evidence) ||
    typeof v.sourceUrl !== 'string' ||
    typeof v.checkedAt !== 'string' ||
    !validDate(v.checkedAt)
  )
    return
  try {
    return {
      requirement: hasReservationScope(v.evidence) ? 'conditional' : v.requirement,
      evidence: v.evidence.trim(),
      sourceUrl: outboundHttpsUrl(v.sourceUrl).href,
      checkedAt: v.checkedAt,
    }
  } catch {
    return
  }
}

/** Reservation assertions belong only in the source-checked reservation panel. */
export function withoutReservationClaims(text: string): string {
  return (
    text
      .split(/(?<=[。！？!?])/u)
      .filter(
        (sentence) =>
          !/予約|reservations?|booking|bookinadvance/iu.test(
            sentence.normalize('NFKC').replace(/\s+/gu, ''),
          ),
      )
      .join('')
      .trim() || '詳しい特徴は出典で確認してください。'
  )
}

/** A fresh search with no evidence must not inherit an older saved requirement. */
export function mergePlaceReservation(
  first: { reservation?: PlaceReservation; retrievedAt?: string },
  second: { reservation?: PlaceReservation; retrievedAt?: string },
): PlaceReservation | undefined {
  if (
    first.retrievedAt &&
    second.retrievedAt &&
    Date.parse(first.retrievedAt) !== Date.parse(second.retrievedAt)
  )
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
  // At the same search time (or without comparable timestamps), unknown or
  // conflicting evidence must remain unknown in later multi-candidate merges.
  return first.reservation && second.reservation ? first.reservation : undefined
}
