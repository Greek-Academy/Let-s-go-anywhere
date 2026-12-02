import { japanDate } from './dates.ts'
import { validDate } from './evidence.ts'

/** A short source excerpt, not dates invented or rounded by the model. */
export interface SeasonInfo {
  topic: string
  period: string
  sourceUrl: string
  checkedAt: string
}
interface SeasonQuery {
  purpose?: string
  theme?: string
  preferenceTags?: string[]
  drive?: { mode: string; hobbies: string[]; activities: string[] }
}
interface SeasonalSpot {
  summary: string
  matchReason: string
  season?: SeasonInfo
}
const topics: [string, RegExp][] = [
  ['紅葉', /紅葉|黄葉|もみじ|モミジ|autumn foliage|fall foliage/iu],
  ['桜', /(?<!芝|秋)桜|さくら|サクラ|花見|cherry blossoms?/iu],
  ['梅', /梅林|梅園|梅の花|梅まつり|観梅/u],
  ['紫陽花', /紫陽花|あじさい|アジサイ/u],
  ['藤', /藤棚|藤の花|藤まつり/u],
  ['ひまわり', /ひまわり|ヒマワリ|向日葵/u],
  ['コスモス', /コスモス|秋桜/u],
  ['ネモフィラ', /ネモフィラ/u],
  ['芝桜', /芝桜/u],
  ['チューリップ', /チューリップ/u],
  ['ラベンダー', /ラベンダー/u],
  ['バラ', /バラ園|薔薇|バラの花|バラまつり/u],
  ['蛍', /蛍|ホタル|ほたる/u],
  ['新緑', /新緑/u],
  ['雪景色', /雪景色|樹氷|流氷|スキー|スノーボード/u],
  ['イルミネーション', /イルミネーション/u],
  ['花火', /花火/u],
]
const seasonalWords = /見頃|見ごろ|開花|花畑|季節限定|季節イベント|果物狩り|いちご狩り|ぶどう狩り/u
export const seasonTopics = (text: string) =>
  topics.filter(([, re]) => re.test(text)).map(([t]) => t)

export function seasonalIntent(query: SeasonQuery) {
  if (query.purpose === 'place-lookup' || query.purpose === 'events')
    return { required: false, topics: [] as string[] }
  const selected =
    query.purpose === 'preferences'
      ? (query.preferenceTags ?? [])
      : query.drive?.mode === 'default'
        ? query.drive.hobbies
        : query.drive?.mode === 'conditions'
          ? query.drive.activities
          : [query.theme ?? '']
  // "花・紅葉" is an either/or activity, not a request for autumn foliage only.
  const text = selected.join(' ')
  const requested = text.includes('花・紅葉') ? [] : seasonTopics(text)
  const required =
    selected.length > 0 &&
    selected.every(
      (s) => seasonTopics(s).length > 0 || seasonalWords.test(s) || s.includes('花・紅葉'),
    )
  return { required, topics: requested }
}

const boundary = /(?:(\d{4})年\s*)?(\d{1,2})月\s*(?:(\d{1,2})日|(上旬|中旬|下旬|初旬|末))?/gu
function dateBound(
  year: number,
  month: number,
  day: string | undefined,
  part: string | undefined,
  end: boolean,
) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const d = day
    ? Number(day)
    : part === '上旬' || part === '初旬'
      ? end
        ? 10
        : 1
      : part === '中旬'
        ? end
          ? 20
          : 11
        : part === '下旬'
          ? end
            ? last
            : 21
          : part === '末'
            ? last
            : end
              ? last
              : 1
  const value = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  if (!validDate(value)) throw new Error('シーズンの日付を確認できません。')
  return value
}

/** Preserve month/旬 precision in the displayed excerpt; bounds are for filtering only. */
export function seasonWindow(period: string, at = japanDate(new Date())) {
  if (!validDate(at)) throw new Error('判定日が不正です。')
  const normalized = period.normalize('NFKC')
  const matches = [...normalized.matchAll(boundary)]
  if (matches.length !== 2 || /中止|延期|終了|見頃過ぎ/u.test(normalized))
    throw new Error('シーズンの期間を確認できません。')
  const [start, end] = matches
  const between = normalized.slice(start.index! + start[0].length, end.index)
  if (!/^(?:\s|頃|ごろ)*(?:[〜~～–—－-]|から)(?:\s|頃|ごろ)*$/u.test(between))
    throw new Error('シーズンの範囲を確認できません。')
  const years = [...normalized.matchAll(/(\d{4})年/gu)].map((m) => +m[1])
  const typical = /例年|平年|毎年/u.test(normalized)
  if (typical ? years.length > 0 : years.length === 0)
    throw new Error('今年の情報と例年の目安を区別できません。')
  const month1 = +start[2],
    month2 = +end[2]
  if (month1 < 1 || month1 > 12 || month2 < 1 || month2 > 12)
    throw new Error('シーズンの月が不正です。')
  const crossesYear = month2 < month1
  const currentYear = +at.slice(0, 4)
  const year1 = typical
    ? currentYear - (crossesYear && +at.slice(5, 7) <= month2 ? 1 : 0)
    : +(start[1] ?? years[0])
  const year2 = typical ? year1 + Number(crossesYear) : +(end[1] ?? year1 + Number(crossesYear))
  const startDate = dateBound(year1, month1, start[3], start[4], false)
  const endDate = dateBound(year2, month2, end[3], end[4], true)
  if (startDate > endDate || Date.parse(endDate) - Date.parse(startDate) > 366 * 86400000)
    throw new Error('シーズンの順序・長さが不正です。')
  return { basis: typical ? ('typical' as const) : ('dated' as const), startDate, endDate }
}

export function decodeSeason(value: unknown): SeasonInfo {
  const v = value as SeasonInfo
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    Object.keys(v).some((k) => !['topic', 'period', 'sourceUrl', 'checkedAt'].includes(k)) ||
    typeof v.topic !== 'string' ||
    !v.topic.trim() ||
    v.topic.length > 40 ||
    typeof v.period !== 'string' ||
    !v.period.trim() ||
    v.period.length > 180 ||
    /[<>\u0000-\u001f\u007f]/u.test(v.topic + v.period) ||
    typeof v.checkedAt !== 'string' ||
    !validDate(v.checkedAt) ||
    typeof v.sourceUrl !== 'string'
  )
    throw new Error('シーズン情報の形式を確認できません。')
  seasonWindow(v.period, v.checkedAt)
  // The caller also requires this URL to match the candidate's validated sources.
  const url = new URL(v.sourceUrl)
  if (
    v.sourceUrl.length > 2048 ||
    /[\s\\]/u.test(v.sourceUrl) ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password
  )
    throw new Error('シーズンの出典を確認できません。')
  return {
    topic: v.topic.trim(),
    period: v.period.trim(),
    sourceUrl: url.href,
    checkedAt: v.checkedAt,
  }
}

export function seasonStatus(season: SeasonInfo, at = japanDate(new Date())) {
  try {
    const window = seasonWindow(season.period, at)
    if (season.checkedAt > at) return 'unknown'
    if (at < window.startDate) return 'before'
    if (at > window.endDate) return 'after'
    return 'active'
  } catch {
    // A saved leap-day estimate may not define a valid period in the current year.
    return 'unknown'
  }
}

export function availableInSeason(
  spot: SeasonalSpot,
  query: SeasonQuery,
  at = japanDate(new Date()),
) {
  // Historical records and date-specific events have separate semantics.
  if (query.purpose === 'place-lookup' || query.purpose === 'events') return true
  const intent = seasonalIntent(query)
  if (spot.season) {
    try {
      if (seasonStatus(decodeSeason(spot.season), at) !== 'active') return false
      return (
        !intent.required ||
        !intent.topics.length ||
        seasonTopics(spot.season.topic).some((topic) => intent.topics.includes(topic))
      )
    } catch {
      return false
    }
  }
  const description = spot.summary + ' ' + spot.matchReason
  return !intent.required && !seasonTopics(description).length && !seasonalWords.test(description)
}

export function filterSeasonalResult<
  T extends {
    spots: SeasonalSpot[]
    query: SeasonQuery
    omitted: number
    seasonalOmitted?: number
  },
>(result: T, at = japanDate(new Date())): T {
  const spots = result.spots.filter((s) => availableInSeason(s, result.query, at))
  const removed = result.spots.length - spots.length
  return removed
    ? {
        ...result,
        spots,
        omitted: result.omitted + removed,
        seasonalOmitted: (result.seasonalOmitted ?? 0) + removed,
      }
    : result
}

export function seasonalEmptyMessage(query: SeasonQuery, omitted = 0) {
  const intent = seasonalIntent(query)
  if (!intent.required && !omitted) return null
  const topic = intent.topics.length === 1 ? intent.topics[0] : '季節の'
  return `今の時期に楽しめる${topic}スポットは見つかりませんでした`
}
