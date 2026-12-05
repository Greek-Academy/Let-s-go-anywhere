import { japanDate } from './dates.ts'
import { validDate } from './evidence.ts'
import { selectSeasonalVariants } from './seasonalVariants.ts'
import type { SeasonalVariant } from './seasonalVariants.ts'

/** A short source excerpt, not dates invented or rounded by the model. */
export interface SeasonInfo {
  topic: string
  period: string
  sourceUrl: string
  checkedAt: string
  current?: { asOf: string; status: 'before' | 'active' | 'after'; evidence: string }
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
  seasonalVariants?: SeasonalVariant[]
}
const topics: [string, RegExp][] = [
  ['紅葉', /紅葉|黄葉|もみじ|モミジ|autumn foliage|fall foliage/iu],
  // A flower word or blossom context, not a substring of 桜島 / 桜木町 / さくら市.
  [
    '桜',
    /(?<!芝|秋)(?:桜|さくら|サクラ)(?=$|[^\p{L}\p{N}]|並木|まつり|祭り|祭|開花|満開|見頃|見ごろ|スポット|の(?:花|見頃|見ごろ|開花|名所|季節|通り抜け|ある|咲く|咲いて|見える)|(?:を|が|は|も)(?:見|楽し|咲|美し|綺麗|きれい|満開))|花見|cherry blossoms?/iu,
  ],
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

const boundary =
  /(?:(\d{4})年\s*)?(\d{1,2})月\s*(?:(\d{1,2})日|(上旬|中旬|下旬|初旬|初め|はじめ|末))?/gu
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
    : part === '上旬' || part === '初旬' || part === '初め' || part === 'はじめ'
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
  // Normalize only for date comparison; evidence and display retain the source spelling.
  const normalized = period
    .normalize('NFKC')
    .replace(
      /(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})(?!\d)/gu,
      (_, year, month, day) => `${year ? year + '年' : ''}${month}月${day}日`,
    )
  const matches = [...normalized.matchAll(boundary)]
  if (matches.length !== 2 || /中止|延期|終了|見頃過ぎ/u.test(normalized))
    throw new Error('シーズンの期間を確認できません。')
  const [start, end] = matches
  const between = normalized.slice(start.index! + start[0].length, end.index)
  if (!/^(?:\s|頃|ごろ)*(?:[〜~～–—－-]|から)(?:\s|頃|ごろ)*$/u.test(between))
    throw new Error('シーズンの範囲を確認できません。')
  // Never silently turn an unrecognized end qualifier (e.g. 前半) into the whole month.
  const suffix = normalized.slice(end.index! + end[0].length)
  if (!/^(?:\s|頃|ごろ)*(?:まで)?[。．]?\s*$/u.test(suffix))
    throw new Error('シーズンの終了時期を確認できません。')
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
    Object.keys(v).some(
      (k) => !['topic', 'period', 'sourceUrl', 'checkedAt', 'current'].includes(k),
    ) ||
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
  const current = v.current == null ? undefined : decodeCurrentSeason(v.current, v.checkedAt)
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
    ...(current ? { current } : {}),
  }
}

/** An observation needs its own explicit date, not merely the date we searched. */
function decodeCurrentSeason(value: NonNullable<SeasonInfo['current']>, checkedAt: string) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !['asOf', 'status', 'evidence'].includes(k)) ||
    !validDate(value.asOf) ||
    value.asOf > checkedAt ||
    !['before', 'active', 'after'].includes(value.status) ||
    typeof value.evidence !== 'string' ||
    !value.evidence.trim() ||
    value.evidence.length > 300 ||
    /[<>\u0000-\u001f\u007f]/u.test(value.evidence)
  )
    throw new Error('現在のシーズン情報を確認できません。')
  const text = value.evidence.normalize('NFKC')
  const dates = [...text.matchAll(/(\d{4})(?:年|\/|-)(\d{1,2})(?:月|\/|-)(\d{1,2})(?:日)?/gu)]
  if (
    !dates.some((m) => `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` === value.asOf)
  )
    throw new Error('現在の状況の情報日が出典にありません。')
  const status = /見頃(?:を)?過ぎ|色あせ始め|落葉|散り終わり|シーズン終了|見頃終了/u.test(text)
    ? 'after'
    : /色づき始め|青葉|開花前|つぼみ|未開花|見頃前/u.test(text)
      ? 'before'
      : /見頃|満開/u.test(text) && !/予想|見込み|例年|ではない|ではありません/u.test(text)
        ? 'active'
        : undefined
  if (status !== value.status) throw new Error('現在の状況と出典の記述が一致しません。')
  return { asOf: value.asOf, status: value.status, evidence: value.evidence.trim() }
}

export function seasonStatus(season: SeasonInfo, at = japanDate(new Date())) {
  try {
    const window = seasonWindow(season.period, at)
    if (season.checkedAt > at) return 'unknown'
    const current = season.current
    if (current?.asOf.slice(0, 4) === at.slice(0, 4) && current.asOf <= at) {
      if (current.status === 'after') return 'after'
      // A dated observation is not a prediction of conditions on following days.
      return current.asOf === at ? current.status : 'unknown'
    }
    if (at < window.startDate) return 'before'
    if (at > window.endDate) return 'after'
    return 'active'
  } catch {
    // A saved leap-day estimate may not define a valid period in the current year.
    return 'unknown'
  }
}

/** Apply within one place: current observations, then this year's periods, then estimates. */
export function preferCurrentSeasons<T extends SeasonalSpot>(spots: T[], at: string): T[] {
  const topic = (s: SeasonInfo) => seasonTopics(s.topic).sort().join('|') || s.topic
  const rank = (s: SeasonInfo) => {
    if (s.checkedAt > at) return '0'
    if (
      s.current &&
      typeof s.current.asOf === 'string' &&
      s.current.asOf <= at &&
      s.current.asOf.slice(0, 4) === at.slice(0, 4)
    )
      return `3:${s.current.asOf}:${s.current.status === 'after' ? 1 : 0}`
    try {
      const w = seasonWindow(s.period, at)
      const year = at.slice(0, 4)
      if (w.basis === 'dated' && w.startDate.slice(0, 4) <= year && year <= w.endDate.slice(0, 4))
        return '2'
    } catch {
      /* Invalid periods are rejected by availability checks. */
    }
    return '1'
  }
  return spots.filter(
    (s) =>
      !s.season ||
      !spots.some(
        (other) =>
          other.season &&
          topic(other.season) === topic(s.season!) &&
          rank(other.season) > rank(s.season!),
      ),
  )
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
  const spots = result.spots.flatMap((s) => {
    if (s.seasonalVariants && !['place-lookup', 'events'].includes(result.query.purpose ?? '')) {
      const preferred = preferCurrentSeasons(s.seasonalVariants, at)
      const current = selectSeasonalVariants(
        s,
        (v) => preferred.includes(v) && availableInSeason(v, result.query, at),
      )
      return current ? [current] : []
    }
    return availableInSeason(s, result.query, at) ? [s] : []
  })
  const removed = result.spots.length - spots.length
  return removed || spots.some((s, i) => s !== result.spots[i])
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
