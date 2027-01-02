import { railStation, railStations } from '../../src/domain/railStations.ts'
import { durationRange } from '../../src/domain/driveSearch.ts'
import { japanDate } from '../../src/domain/dates.ts'
import { seasonalIntent } from '../../src/domain/seasonalSearch.ts'
import { comparisonDefinition, sourceUrl } from './core.mjs'
import { PilotError } from '../spot-research/core.mjs'
import { PLACE_LOOKUP_PURPOSE } from '../../src/domain/placeLookup.ts'
import { PREFERENCE_PURPOSE } from '../../src/domain/preferenceQuery.ts'

export const BRAVE_SEARCH_LIMIT = 4
export const EXTRA_SEARCH_LIMIT = 2

// A second pass should reach other destinations, not just rephrase the same search.
// Pick two well-connected towns in different directions. Distances are hints for
// evidence gathering only. Routes still checks each place from the original origin.
export function additionalQueries(query, now) {
  const center = query.location ?? railStation(query.stationId)
  const [min, max] = durationRange(query.drive.duration)
  const target =
    ((min + Math.min(max, min + 80)) / 120) *
    (query.drive.road === '一般道でゆっくり' ? 21 : min === 0 ? 15 : 36)
  const cos = Math.cos((center.lat * Math.PI) / 180)
  const ranked = railStations
    .flatMap((station) => {
      const x = (station.lng - center.lng) * cos * 111
      const y = (station.lat - center.lat) * 111
      const distance = Math.hypot(x, y)
      if (distance < target * 0.45 || distance > target * 1.55) return []
      const score = Math.min(5, station.lines.length) - 6 * Math.abs(distance / target - 1)
      return [{ station, x, y, score }]
    })
    .sort((a, b) => b.score - a.score)
  const first = ranked[0]
  const second = ranked.find((v) => first.x * v.x + first.y * v.y < 0)
  const terms =
    query.preferenceTags ??
    (query.drive.mode === 'free'
      ? [query.theme]
      : [...query.drive.hobbies, ...query.drive.activities, query.drive.timing].filter(
          (t) => t !== 'こだわらない',
        ))
  const initial = JSON.parse(comparisonDefinition(query, 10, undefined, now).input)
  const origin = initial.nearbyReference ?? initial.station
  return [first, second]
    .map((area, i) => {
      const region = area
        ? area.station.prefecture + ' ' + area.station.name
        : origin.prefecture + ' ' + origin.name + '発 車で片道' + query.drive.duration
      return [
        region,
        terms.filter((_, index) => terms.length < 2 || index % 2 === i).join(' '),
        i ? '観光協会 おすすめ 名所 一覧' : 'ドライブ 人気 立ち寄りスポット ランキング',
        seasonalIntent(query).required ? japanDate(now) + ' 見頃' : '',
      ]
        .filter(Boolean)
        .join(' ')
        .slice(0, 600)
    })
    .slice(0, EXTRA_SEARCH_LIMIT)
}

// Use the catalog's geographic reference instead of transmitting GPS to Brave.
// The precise (rounded) origin and all conditions still go to Gemini and Routes.
export function braveQueries(query, now = new Date()) {
  const input = JSON.parse(comparisonDefinition(query, 10, undefined, now).input)
  if (query.purpose === PLACE_LOOKUP_PURPOSE)
    return [`${input.name} 公式 所在地`, `${input.name} 観光協会 施設名`]
  const origin = input.station ?? input.nearbyReference
  // A nearby trip should not bias every evidence query toward out-of-prefecture day trips.
  // Routes remains responsible for checking the actual driving time.
  const nearby = query.drive?.duration === '1時間以内'
  const place = `${origin.prefecture} ${origin.name}${nearby ? '駅周辺' : '発'}`
  const hobbies = query.drive?.hobbies ?? []
  const groups = Array.from(
    { length: Math.min(BRAVE_SEARCH_LIMIT, Math.max(3, hobbies.length)) },
    () => [],
  )
  hobbies.forEach((hobby, index) => groups[index % groups.length].push(hobby))
  const theme =
    query.purpose === PREFERENCE_PURPOSE
      ? query.preferenceTags.join(' ')
      : query.drive?.mode === 'conditions'
        ? [...query.drive.activities, query.drive.timing, query.drive.road, query.drive.pace]
            .filter((v) => v !== 'こだわらない')
            .join(' ')
        : query.drive?.mode === 'default'
          ? ''
          : query.theme
  const variants = nearby
    ? query.purpose === PREFERENCE_PURPOSE
      ? ['近く レストラン カフェ', '近場 観光スポット', '周辺 お出かけ']
      : [
          '近く おすすめ 観光スポット',
          '近場 おでかけ 施設',
          '周辺 立ち寄りスポット 観光協会',
          '近く デートスポット',
        ]
    : query.purpose === PREFERENCE_PURPOSE
      ? [
          '日帰り レストラン カフェ ご飯',
          '周辺県 自然 観光 お出かけスポット',
          '観光協会 おすすめ ドライブコース',
        ]
      : [
          '日帰り おすすめ 観光スポット',
          '周辺県 おでかけ 行き先 一覧',
          '観光協会 おすすめ ドライブコース',
          'デート 立ち寄りスポット',
        ]
  return [
    ...new Set(
      groups.map((group, index) =>
        [
          place,
          nearby && index > 0
            ? '車で30分圏内'
            : query.drive
              ? `車で片道${query.drive.duration} ドライブ`
              : '駅周辺',
          (group.length ? group : hobbies).join(' '),
          theme,
          variants[index],
          seasonalIntent(query).required ? `${japanDate(now)} 見頃 時期 公式` : '',
        ]
          .filter(Boolean)
          .join(' ')
          .slice(0, 600),
      ),
    ),
  ]
}

export function braveEvidence(responses) {
  const sources = []
  const seen = new Set()
  let remaining = 48_000
  const batches = responses.map((response) =>
    Array.isArray(response?.grounding?.generic) ? response.grounding.generic.slice(0, 50) : [],
  )
  // Interleave sources so the first hobby cannot consume the context budget.
  for (let index = 0; index < Math.max(0, ...batches.map((b) => b.length)); index++) {
    for (const batch of batches) {
      const item = batch[index]
      const url = sourceUrl(item?.url)
      const snippets = Array.isArray(item?.snippets)
        ? item.snippets.filter((s) => typeof s === 'string' && s.trim()).join('\n')
        : ''
      if (!url || !snippets || seen.has(url) || sources.length >= 60 || remaining <= 0) continue
      const claims = [
        `${typeof item.title === 'string' ? item.title.slice(0, 300) : ''}\n${snippets}`.slice(
          0,
          Math.min(4500, remaining),
        ),
      ]
      seen.add(url)
      remaining -= claims[0].length
      sources.push({ id: `s${sources.length}`, url, claims })
    }
  }
  if (!sources.length)
    throw new PilotError(
      'sources',
      'Brave検索で候補を確認できる情報を取得できませんでした。条件を変えてお試しください。',
      502,
    )
  return {
    text: 'Brave Searchで取得したページの抜粋。各候補は対応するsourceIdの内容に基づいて作成してください。',
    sources,
  }
}

export async function searchBrave(
  query,
  { apiKey, fetcher = fetch, signal, onAttempt = () => {}, now = new Date(), supplement = false },
) {
  if (!apiKey) throw new PilotError('key', 'Brave SearchのAPIキーを設定してください。', 503)
  // A fixed batch, no retries or fallback. All requests finish before returning,
  // including failures, so another app search cannot overlap unfinished requests.
  const responses = await Promise.allSettled(
    (supplement ? additionalQueries(query, now) : braveQueries(query, now)).map(async (q) => {
      const url = new URL('https://api.search.brave.com/res/v1/llm/context')
      url.search = new URLSearchParams({
        q,
        country: 'JP',
        search_lang: 'jp',
        count: '30',
        maximum_number_of_tokens: '4096',
        maximum_number_of_urls: '15',
        maximum_number_of_tokens_per_url: '1024',
        context_threshold_mode: 'balanced',
        safesearch: 'moderate',
        enable_local: 'false',
      }).toString()
      onAttempt()
      const response = await fetcher(url.href, {
        redirect: 'manual',
        signal,
        headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
      })
      if (!response.ok)
        throw new PilotError(
          'brave',
          response.status === 401 || response.status === 403
            ? 'Brave SearchのAPIキーとSearchプランの有効化をご確認ください。'
            : response.status === 429
              ? 'Brave Searchの利用枠または同時リクエスト制限に達しました。管理画面をご確認ください。'
              : 'Brave検索に接続できませんでした。時間をおいてお試しください。',
          502,
        )
      return response.json()
    }),
  )
  const failed = responses.find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
  return braveEvidence(responses.map((r) => r.value))
}
