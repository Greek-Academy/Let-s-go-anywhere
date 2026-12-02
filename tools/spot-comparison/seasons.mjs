import { decodeSeason, seasonTopics } from '../../src/domain/seasonalSearch.ts'

export const seasonSchema = {
  anyOf: [
    { type: 'null' },
    {
      type: 'object',
      additionalProperties: false,
      required: ['topic', 'period'],
      properties: {
        topic: { type: 'string' },
        period: { type: 'string' },
      },
    },
  ],
}

export const seasonInstructions = `Use searchDate (Asia/Tokyo) to recommend seasonal attractions only during their source-supported season. Apply this to EVERY candidate, including personalized recommendations. Autumn foliage, blossoms, flower fields, fireflies, snow and other limited-season experiences require season metadata; a famous seasonal place is not sufficient evidence of being in season. Never fill a seasonal search with unrelated year-round places.
For a seasonal recommendation, set season.topic to the experience and season.period to a short EXACT excerpt (up to 180 characters) from the candidate's cited source specifying its period. Include the year for a dated period, or explicit 例年/毎年/平年 for a recurring estimate. Keep source precision: e.g. "例年11月中旬〜12月上旬" or "2026年11月1日〜2026年12月10日". Do not invent these example dates for a real place, infer a year, convert 旬 to exact days, use nationwide dates, or mix periods from different places. Both boundaries must include their month. If the cited evidence cannot establish a period, omit the seasonal candidate.
For a year-round recommendation, set season to null and describe only its year-round merits; do not advertise out-of-season experiences in summary or matchReason. A park may be recommended for an independent year-round activity even outside foliage season. A season is NOT an event schedule and does not imply confirmed conditions today. Return fewer or zero candidates rather than guessing.`

export function seasonFromEvidence(value, sourceUrl, checkedAt, claims) {
  if (value === undefined || value === null) return undefined
  if (
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !['topic', 'period'].includes(k))
  )
    throw new Error('Invalid seasonal evidence')
  const season = decodeSeason({ ...value, sourceUrl, checkedAt })
  // Brave snippets and Gemini's source-associated claims are available to the
  // extractor. An invented or unrelated period must not survive extraction.
  const normalize = (s) => s.normalize('NFKC').replace(/\s+/gu, '')
  if (claims && !claims.some((claim) => normalize(claim).includes(normalize(season.period))))
    throw new Error('Season period is absent from the cited evidence')
  const declaredTopics = seasonTopics(season.topic)
  if (
    claims &&
    declaredTopics.length &&
    !declaredTopics.some((topic) => seasonTopics(claims.join(' ')).includes(topic))
  )
    throw new Error('Season topic is absent from the cited evidence')
  return season
}
