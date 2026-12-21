import {
  decodePlaceReservation,
  hasReservationScope,
  hasReservationUncertainty,
} from '../../src/domain/placeReservation.ts'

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
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !['requirement', 'evidence'].includes(key)) ||
    !['required', 'conditional'].includes(value.requirement) ||
    typeof value.evidence !== 'string' ||
    !value.evidence.trim() ||
    value.evidence.length > 300 ||
    !Array.isArray(claims) ||
    !claims.every((claim) => typeof claim === 'string') ||
    typeof placeName !== 'string'
  )
    return
  const name = normalize(placeName)
  if (!name) return
  const namesPlace = (text) => {
    const normalized = normalize(text)
    const start = normalized.indexOf(name)
    // Never remove parenthesised branch names or accept another annex as this place.
    return start >= 0 && !/^(?:別館|分館|本館)/u.test(normalized.slice(start + name.length))
  }
  const excerpt = normalize(value.evidence)
  const supported = []
  for (const claim of claims) {
    const [title, ...lines] = claim.split('\n')
    const titled =
      lines.length > 0 &&
      namesPlace(title) &&
      !/予約/u.test(title) &&
      !hasReservationScope(title) &&
      !hasReservationUncertainty(title)
    const body = titled ? lines.join('\n') : claim
    const text = plain(body)
    if (!/予約/u.test(text) || (!titled && !namesPlace(text))) continue
    // A newline is layout, not a sentence boundary. Include every booking/scope
    // sentence plus its immediate neighbours; refuse an overlong context instead
    // of trimming away a qualifier, exception, question or negation.
    const sentences = text.match(/[^。！？!?]*[。！？!?]+|[^。！？!?]+$/gu) ?? []
    const relevant = sentences.flatMap((sentence, i) =>
      /予約/u.test(sentence) || hasReservationScope(sentence) || hasReservationUncertainty(sentence)
        ? [i]
        : [],
    )
    if (!relevant.length) continue
    const start = Math.max(0, relevant[0] - 1)
    const end = Math.min(sentences.length, relevant.at(-1) + 2)
    const context = sentences.slice(start, end).join('').trim()
    const reservation = decodePlaceReservation({
      requirement: value.requirement,
      evidence: context,
      sourceUrl,
      checkedAt,
    })
    // Multiple places or contradictory snippets from the same source cannot
    // establish a requirement for this candidate.
    if (!reservation || /隣の|近隣の|別の施設|別館|分館/u.test(context)) return
    if (
      !titled &&
      !sentences.some(
        (sentence) =>
          namesPlace(sentence) &&
          decodePlaceReservation({
            requirement: value.requirement,
            evidence: sentence.trim(),
            sourceUrl,
            checkedAt,
          }),
      )
    )
      return
    if (supported.some((entry) => entry.reservation.requirement !== reservation.requirement)) return
    supported.push({ reservation, matches: normalize(context).includes(excerpt) })
  }
  return supported.find((entry) => entry.matches)?.reservation
}
