import { decodePlaceReservation } from '../../src/domain/placeReservation.ts'

export const reservationSchema = {
  anyOf: [
    { type: 'null' },
    {
      type: 'object',
      additionalProperties: false,
      required: ['requirement', 'evidence'],
      properties: {
        requirement: { type: 'string', enum: ['required', 'conditional'] },
        evidence: { type: 'string' },
      },
    },
  ],
}

export const reservationInstructions = ` For every candidate, set reservation to null unless its cited evidence explicitly requires advance booking for THIS place. Prefer official facility, organizer or tourism information. A booking link, accepting reservations, recommended reservations, popularity or the type of activity is NOT evidence of a requirement. Never infer that reservations are unnecessary from missing information. Do not assert booking requirements elsewhere in summary or matchReason.
When supported, provide reservation.requirement = "required" only for general admission/use; use "conditional" for a specific experience, course, group size, date, time or season. reservation.evidence must be a short EXACT contiguous excerpt (up to 300 characters) containing the full booking rule, including its scope, dates and exceptions. The place name must appear in the excerpt or in the source's page title. Keep source wording; do not insert a name into a quote. Never truncate away a condition or attach a nearby place's rule. If the evidence cannot establish the full rule for the named place, use null. Do not add searches or invent dates. The app supplies the source URL and retrieval date.`

const plain = (text) => text.replace(/\*\*/gu, '').replace(/\s+/gu, ' ').trim()
const normalize = (text) => plain(text).normalize('NFKC').replace(/\s+/gu, '')

export function reservationFromEvidence(value, sourceUrl, checkedAt, claims, placeName) {
  if (!value || !Array.isArray(claims) || typeof placeName !== 'string') return
  let reservation = decodePlaceReservation({
    ...value,
    evidence: typeof value.evidence === 'string' ? plain(value.evidence) : value.evidence,
    sourceUrl,
    checkedAt,
  })
  if (!reservation) return
  let excerpt = normalize(reservation.evidence)
  const name = normalize(placeName).replace(/[（(].*?[）)]/gu, '')
  // The extractor sometimes returns only the booking cell of a facility's
  // information row. Retain the complete, named row from that SAME source so
  // its scope/qualifiers remain visible, without manufacturing any wording.
  const row = claims.flatMap((claim) => {
    const title = normalize(claim.split('\n')[0])
    return claim.split('\n').filter((line) => {
      const text = normalize(line)
      return (
        name &&
        (text.includes(name) || title.includes(name)) &&
        text.includes(excerpt) &&
        plain(line).length <= 300
      )
    })
  })[0]
  if (row) {
    reservation = decodePlaceReservation({
      ...reservation,
      evidence: plain(row),
      requirement: /場合|体験|ツアー|コース|団体|土曜|日曜|平日|限定|\d+名/u.test(row)
        ? 'conditional'
        : reservation.requirement,
    })
    if (!reservation) return
    excerpt = normalize(reservation.evidence)
  }
  if (
    !name ||
    !claims.some((claim) => {
      const title = normalize(claim.split('\n')[0])
      if (!excerpt.includes(name) && !title.includes(name)) return false
      const text = normalize(claim)
      const start = text.indexOf(excerpt)
      if (start < 0) return false
      const end = start + excerpt.length
      // Do not accept a truncated rule that drops a preceding condition or a
      // following negation/exception. Whole sentences and complete snippets work.
      return (
        (row ||
          start === 0 ||
          /[。！？.!?「【]/u.test(text[start - 1]) ||
          start === title.length) &&
        (row ||
          end === text.length ||
          /[。！？.!?」】]/u.test(text[end]) ||
          /[。！？.!?]$/u.test(excerpt))
      )
    })
  )
    return
  return reservation
}
