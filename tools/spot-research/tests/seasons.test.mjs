import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { japanDate } from '../../../src/domain/dates.ts'
import {
  availableInSeason,
  decodeSeason,
  filterSeasonalResult,
  seasonStatus,
  seasonWindow,
  seasonalIntent,
} from '../../../src/domain/seasonalSearch.ts'
import { seasonFromEvidence } from '../../spot-comparison/seasons.mjs'
import {
  buildComparisonRequest,
  buildGeminiEvidenceRequest,
  parseComparisonResponse,
  combineCandidates,
} from '../../spot-comparison/core.mjs'
import { balanceHobbyCandidates } from '../../../src/domain/hobbyBalance.ts'
import { comparisonSample } from '../../spot-comparison/sample.mjs'
import { braveQueries } from '../../spot-comparison/brave.mjs'
import { runComparison } from '../../spot-comparison/providers.mjs'
import { createComparison } from '../../spot-comparison/service.mjs'

const query = { stationId: '1130208', region: '東京都 新宿駅周辺', theme: '紅葉' }
const season = (period = '例年11月中旬〜12月上旬', topic = '紅葉') => ({
  topic,
  period,
  sourceUrl: 'https://example.com/shops/1',
  checkedAt: '2026-01-01',
})
const spot = (period, topic) => ({
  summary: '季節の景色を楽しむ架空の場所',
  matchReason: '景色を楽しめます',
  season: season(period, topic),
})

test('month beginnings never expand to month end; unparsed end precision fails closed', () => {
  for (const part of ['初め', 'はじめ', '初旬', '上旬']) {
    const period = `例年11月上旬〜12月${part}`
    assert.equal(seasonWindow(period, '2026-12-25').endDate, '2026-12-10')
    assert.equal(availableInSeason(spot(period), query, '2026-12-10'), true)
    assert.equal(availableInSeason(spot(period), query, '2026-12-11'), false)
    assert.equal(decodeSeason(season(period)).period, period)
  }
  assert.equal(seasonWindow('例年11月初め〜12月上旬').startDate.slice(5), '11-01')
  for (const period of ['例年11月〜12月前半', '例年11月〜12月5', '例年11月〜12月上旬以降'])
    assert.equal(availableInSeason(spot(period), query, '2026-12-25'), false, period)
  assert.equal(seasonWindow('例年11月〜12月頃まで').endDate.slice(5), '12-31')
})

test('slash dates retain exact evidence and require an explicit year or recurring estimate', () => {
  for (const period of ['2026年の見頃：11/24～12/10', '2026/11/24〜2026/12/10']) {
    assert.deepEqual(seasonWindow(period, '2026-12-05'), {
      basis: 'dated',
      startDate: '2026-11-24',
      endDate: '2026-12-10',
    })
    assert.equal(decodeSeason(season(period)).period, period)
  }
  assert.equal(seasonWindow('例年11/24～12/10', '2026-12-05').basis, 'typical')
  for (const period of [
    '11/24〜12/10',
    '2026年2/29〜3/1',
    '2026年11/24〜12/100',
    '2026年11/24〜12/10以降',
  ])
    assert.throws(() => seasonWindow(period), period)
})

const observed = (status = 'after', asOf = '2026-12-05') => ({
  ...season(),
  checkedAt: '2026-12-05',
  current: {
    asOf,
    status,
    evidence: `${asOf} 庭園喫茶：${status === 'after' ? '色あせ始め' : status === 'before' ? '色づき始め' : '紅葉見頃'}`,
  },
})

test('current observations require an exact place excerpt, observation date and matching state', () => {
  const value = observed()
  const input = { topic: value.topic, period: value.period, current: value.current }
  const claims = [`紅葉 ${value.period}`, value.current.evidence]
  const decoded = seasonFromEvidence(input, value.sourceUrl, value.checkedAt, claims, '庭園喫茶')
  assert.equal(seasonStatus(decoded, '2026-12-05'), 'after')
  assert.equal(seasonStatus(decoded, '2026-12-10'), 'after')
  for (const patch of [
    { status: 'active' },
    { asOf: '2026-12-06' },
    { evidence: '庭園喫茶：色あせ始め' },
    { evidence: '2025-12-05 庭園喫茶：色あせ始め' },
  ])
    assert.throws(() => decodeSeason({ ...value, current: { ...value.current, ...patch } }))
  assert.throws(() =>
    seasonFromEvidence(input, value.sourceUrl, value.checkedAt, [value.period], '庭園喫茶'),
  )
  assert.throws(() =>
    seasonFromEvidence(input, value.sourceUrl, value.checkedAt, claims, '別の庭園'),
  )
  assert.throws(() =>
    seasonFromEvidence(input, value.sourceUrl, value.checkedAt, undefined, '庭園喫茶'),
  )
})

test('this year takes precedence over typical estimates, without removing year-round merits', () => {
  const [cafe, garden] = mixedCandidates()
  const typical = {
    ...garden,
    season: season(),
    recommendations: [{ ...garden.recommendations[0], provider: 'openai' }],
  }
  for (const current of [garden, { ...garden, season: observed() }]) {
    for (const inputs of [
      [typical, current],
      [current, typical],
    ]) {
      const combined = combineCandidates(inputs.map((s) => ({ spots: [s] })))
      assert.equal(
        filterSeasonalResult({ ...combined, query, omitted: 0 }, '2026-12-05').spots.length,
        0,
      )
      const mixed = combineCandidates([{ spots: [...inputs, cafe] }])
      const visible = filterSeasonalResult(
        { ...mixed, query: mixedQuery, omitted: 0 },
        '2026-12-05',
      )
      assert.equal(visible.spots.length, 1)
      assert.equal(visible.spots[0].season, undefined)
      assert.equal(visible.spots[0].summary, cafe.summary)
    }
  }
  const lastYear = { ...garden, season: season('2025年11月1日〜2025年11月30日') }
  const combined = combineCandidates([{ spots: [lastYear, typical] }])
  assert.equal(
    filterSeasonalResult({ ...combined, query, omitted: 0 }, '2026-12-05').spots.length,
    1,
  )
})

test('newest dated observation wins; an old active report is not a prediction for tomorrow', () => {
  const garden = mixedCandidates()[1]
  const old = { ...garden, season: observed('after', '2026-12-03') }
  const recent = { ...garden, season: observed('active') }
  const combined = combineCandidates([{ spots: [old, recent] }])
  const today = filterSeasonalResult({ ...combined, query, omitted: 0 }, '2026-12-05')
  assert.equal(today.spots.length, 1)
  assert.equal(today.spots[0].season.current.status, 'active')
  assert.equal(
    filterSeasonalResult({ ...combined, query, omitted: 0 }, '2026-12-06').spots.length,
    0,
  )
  assert.equal(seasonStatus(observed('active'), '2026-12-06'), 'unknown')
})

test('place names containing sakura are year-round, while explicit blossom intent still applies', () => {
  for (const name of ['桜島', '桜木町', '桜新町', '桜台', '桜川', 'さくら市', 'サクラタウン']) {
    const theme = `${name}のカフェ`
    assert.deepEqual(seasonalIntent({ theme }), { required: false, topics: [] }, theme)
    assert.equal(
      availableInSeason(
        { summary: `${name}のお店`, matchReason: 'コーヒーを楽しむ' },
        { theme },
        '2026-07-01',
      ),
      true,
    )
  }
  for (const theme of [
    '桜',
    'さくら',
    'サクラ',
    '京都の桜',
    '桜並木',
    '夜桜',
    '桜の名所',
    '桜のある公園',
    '桜がきれいな庭園',
    '桜を見たい',
    '桜島で桜を見る',
    '桜木町で花見',
  ])
    assert.deepEqual(seasonalIntent({ theme }), { required: true, topics: ['桜'] }, theme)
  assert.deepEqual(seasonalIntent({ theme: '芝桜' }).topics, ['芝桜'])
  assert.deepEqual(seasonalIntent({ theme: '秋桜' }).topics, ['コスモス'])
})

const mixedQuery = {
  ...query,
  drive: { mode: 'default', hobbies: ['季節イベント', 'グルメ'], activities: [] },
}
const mixedCandidates = () => {
  const common = { name: '庭園喫茶', area: '東京都・架空', sourceUrl: season().sourceUrl }
  return [
    {
      ...common,
      summary: '通年の喫茶店',
      matchReason: 'コーヒーを楽しめます',
      tags: ['カフェ'],
      matchedHobbies: ['グルメ'],
      recommendations: [
        { provider: 'openai', sourceUrl: common.sourceUrl, reason: 'コーヒーを楽しめます' },
      ],
    },
    {
      ...common,
      ...spot('2026年11月1日〜2026年11月30日'),
      summary: '紅葉の庭',
      matchReason: '紅葉の見頃',
      tags: ['自然'],
      matchedHobbies: ['季節イベント'],
      recommendations: [
        { provider: 'anthropic', sourceUrl: common.sourceUrl, reason: '紅葉の見頃' },
      ],
    },
  ]
}

test('duplicates retain seasonal evidence in either order, then fall back to only year-round merits', () => {
  for (const candidates of [mixedCandidates(), mixedCandidates().reverse()]) {
    const combined = combineCandidates(candidates.map((s) => ({ spots: [s] })))
    assert.equal(combined.spots.length, 1)
    assert.equal(combined.spots[0].season?.period, '2026年11月1日〜2026年11月30日')
    const spots = balanceHobbyCandidates(combined.spots, mixedQuery.drive.hobbies)
    spots[0].manualCategories = { values: ['季節イベント'], updatedAt: '2026-11-20T03:00:00.000Z' }
    assert.equal(spots[0].hobby, '季節イベント')
    const raw = { spots, query: mixedQuery, omitted: 0 }
    const before = JSON.stringify(raw)
    const after = filterSeasonalResult(raw, '2026-12-15')
    assert.equal(after.spots.length, 1)
    assert.equal(after.spots[0].hobby, 'グルメ')
    assert.deepEqual(after.spots[0].matchedHobbies, ['グルメ'])
    assert.equal(after.spots[0].season, undefined)
    assert.equal(after.spots[0].summary, '通年の喫茶店')
    assert.deepEqual(after.spots[0].tags, ['カフェ'])
    assert.equal(after.spots[0].recommendations.length, 1)
    assert.equal(after.spots[0].recommendations[0].reason, 'コーヒーを楽しめます')
    assert.deepEqual(
      after.spots[0].manualCategories,
      spots[0].manualCategories,
      'manual categories neither expire nor override seasonal eligibility',
    )
    assert.equal(JSON.stringify(raw), before, 'stored snapshots are not rewritten')
    assert.equal(filterSeasonalResult({ ...raw, query }, '2026-12-15').spots.length, 0)
  }
})

test('a later seasonal source remains usable after the first merged period ends', () => {
  const a = mixedCandidates()[1]
  const b = {
    ...a,
    season: season('2026年11月1日〜2026年12月10日'),
    recommendations: [{ ...a.recommendations[0], provider: 'openai' }],
  }
  const combined = combineCandidates([{ spots: [a] }, { spots: [b] }])
  const raw = { ...combined, query, omitted: 0 }
  assert.equal(filterSeasonalResult(raw, '2026-12-01').spots[0]?.season.period, b.season.period)
  assert.equal(filterSeasonalResult(raw, '2026-12-11').spots.length, 0)
})

test('local source periods, inclusive boundaries and Japan midnight decide eligibility', () => {
  const s = spot('2026年11月1日〜2026年12月10日')
  for (const [day, expected] of [
    ['2026-07-01', false],
    ['2026-10-31', false],
    ['2026-11-01', true],
    ['2026-12-10', true],
    ['2026-12-11', false],
    ['2027-11-01', false],
  ])
    assert.equal(availableInSeason(s, query, day), expected, day)
  assert.equal(availableInSeason(s, query, japanDate(new Date('2026-12-10T14:59:59Z'))), true)
  assert.equal(availableInSeason(s, query, japanDate(new Date('2026-12-10T15:00:00Z'))), false)
  const north = spot('例年9月下旬〜10月上旬')
  const south = spot('例年11月下旬〜12月上旬')
  assert.equal(availableInSeason(north, query, '2026-11-25'), false)
  assert.equal(availableInSeason(south, query, '2026-11-25'), true)
})

test('typical estimates retain source precision; winter spans and leap days are valid', () => {
  assert.deepEqual(seasonWindow('例年11月中旬〜12月上旬', '2026-11-20'), {
    basis: 'typical',
    startDate: '2026-11-11',
    endDate: '2026-12-10',
  })
  assert.deepEqual(seasonWindow('毎年12月〜2月', '2027-01-05'), {
    basis: 'typical',
    startDate: '2026-12-01',
    endDate: '2027-02-28',
  })
  assert.equal(seasonStatus(season('毎年12月〜2月', '雪景色'), '2027-01-05'), 'active')
  assert.equal(seasonWindow('2024年2月29日〜2024年3月1日').startDate, '2024-02-29')
  const leap = decodeSeason({ ...season('例年2月29日〜3月1日'), checkedAt: '2024-02-29' })
  assert.equal(seasonStatus(leap, '2024-02-29'), 'active')
  assert.equal(seasonStatus(leap, '2025-03-01'), 'unknown')
  assert.equal(availableInSeason({ ...spot(), season: leap }, query, '2025-03-01'), false)
  for (const period of [
    '11月〜12月',
    '例年11月',
    '例年13月〜14月',
    '2026年2月29日〜2026年3月1日',
    '2026年12月20日〜2026年12月10日',
    '例年11月、12月',
    '2026年11月〜12月 中止',
    '例年2026年11月〜12月',
  ])
    assert.throws(() => seasonWindow(period), period)
})

test('unknown seasons fail closed; year-round merits, flower-or-foliage, historical lookup and events remain independent', () => {
  const cafe = { summary: '通年営業の喫茶店', matchReason: 'コーヒーを楽しめます' }
  assert.equal(availableInSeason(cafe, query, '2026-07-01'), false)
  assert.equal(availableInSeason(cafe, { theme: 'カフェ' }, '2026-07-01'), true)
  assert.equal(
    availableInSeason({ summary: '紅葉の名所', matchReason: '景色が魅力' }, { theme: '自然' }),
    false,
  )
  assert.equal(
    availableInSeason(spot(), { purpose: 'preferences', preferenceTags: ['自然'] }, '2026-07-01'),
    false,
  )
  assert.equal(
    availableInSeason(spot(), { purpose: 'place-lookup', theme: '紅葉の公園' }, '2026-07-01'),
    true,
  )
  assert.equal(availableInSeason(spot(), { purpose: 'events' }, '2026-07-01'), true)
  assert.equal(availableInSeason(spot('例年3月下旬〜4月上旬', '桜'), query, '2026-04-01'), false)
  assert.equal(
    availableInSeason(
      spot('例年3月下旬〜4月上旬', '桜'),
      {
        drive: { mode: 'conditions', hobbies: [], activities: ['花・紅葉を楽しみたい'] },
      },
      '2026-04-01',
    ),
    true,
  )
  assert.deepEqual(seasonalIntent({ theme: '芝桜' }).topics, ['芝桜'])
})

test('source excerpts must be present in that source, malformed metadata cannot become confirmed dates', () => {
  const value = { topic: '紅葉', period: '例年11月中旬〜12月上旬' }
  assert.equal(
    seasonFromEvidence(value, season().sourceUrl, '2026-11-20', [
      '紅葉の見頃：例年11月中旬〜12月上旬。',
    ]).period,
    value.period,
  )
  assert.throws(() =>
    seasonFromEvidence(value, season().sourceUrl, '2026-11-20', ['別の場所の案内']),
  )
  for (const patch of [
    { checkedAt: '2026-02-30' },
    { sourceUrl: 'javascript:alert(1)' },
    { topic: '<script>' },
    { confirmed: true },
  ])
    assert.throws(() => decodeSeason({ ...season(), ...patch }))
  assert.equal(
    availableInSeason(
      { ...spot(), season: { ...season(), checkedAt: '2027-01-01' } },
      query,
      '2026-11-20',
    ),
    false,
  )
})

test('every provider gets a server-owned JST date and seasonal schema; lookup and search budgets stay unchanged', () => {
  const now = new Date('2026-07-01T15:00:00Z')
  for (const provider of ['openai', 'anthropic', 'gemini']) {
    const serialized = JSON.stringify(buildComparisonRequest(provider, query, now))
    assert.match(serialized, /2026-07-02/)
    assert.match(serialized, /season/)
  }
  const searches = braveQueries(query, now)
  assert.equal(searches.length, 3)
  assert.ok(searches.every((q) => q.includes('2026-07-02') && q.includes('見頃')))
  assert.equal(braveQueries({ purpose: 'place-lookup', theme: '高尾山' }, now).length, 2)
  const extraction = buildGeminiEvidenceRequest(
    query,
    { text: '資料', sources: [{ id: 's0', url: season().sourceUrl, claims: ['資料'] }] },
    now,
  )
  assert.equal(extraction.tools, undefined)
  assert.match(extraction.contents[0].parts[0].text, /2026-07-02/)
})

test('Brave excludes unavailable seasons before paid Maps calls; no retries, fallback or fabricated filler', async () => {
  const original = JSON.parse(comparisonSample('gemini', query).candidates[0].content.parts[0].text)
    .spots[0]
  const evidence = {
    grounding: {
      generic: [
        {
          url: original.sourceUrl,
          title: '架空の紅葉の公園',
          snippets: ['紅葉の見頃は例年11月中旬〜12月上旬。'],
        },
      ],
    },
  }
  const { sourceUrl: _url, ...fields } = original
  const response = {
    candidates: [
      {
        finishReason: 'STOP',
        content: {
          parts: [
            {
              text: JSON.stringify({
                spots: [
                  {
                    ...fields,
                    summary: '紅葉を楽しむ架空の公園',
                    matchReason: '紅葉の見頃に訪れる場所',
                    sourceId: 's0',
                    season: { topic: '紅葉', period: '例年11月中旬〜12月上旬' },
                  },
                ],
              }),
            },
          ],
        },
      },
    ],
  }
  for (const [date, count] of [
    ['2026-07-02', 0],
    ['2026-11-20', 1],
  ]) {
    const calls = []
    const result = await runComparison({
      query,
      now: new Date(date + 'T03:00:00Z'),
      searchProvider: 'brave',
      braveApiKey: 'test',
      geminiApiKey: 'test',
      placesApiKey: count ? undefined : 'must-not-use',
      routesApiKey: 'must-not-use',
      fetcher: async (url) => {
        calls.push(url)
        if (url.startsWith('https://api.search.brave.com/')) return Response.json(evidence)
        assert.ok(
          url.startsWith('https://generativelanguage.googleapis.com/'),
          'no Maps request for excluded places',
        )
        return Response.json(response)
      },
    })
    assert.equal(result.spots.length, count)
    assert.equal(result.seasonalOmitted ?? 0, 1 - count)
    assert.equal(result.reports[0].state, 'completed')
    assert.equal(calls.length, 4)
  }
})

test('provider parser rejects a seasonal period invented by the extractor but keeps independent valid cards', () => {
  const now = new Date('2026-11-20T03:00:00Z')
  const raw = comparisonSample('gemini', query)
  const cards = JSON.parse(raw.candidates[0].content.parts[0].text).spots.slice(0, 2)
  raw.candidates[0].content.parts[0].text = JSON.stringify({
    spots: cards.map((s, i) => ({
      ...s,
      sourceId: 's' + i,
      season: { topic: '紅葉', period: '例年11月〜12月' },
    })),
  })
  const parsed = parseComparisonResponse(
    'gemini',
    raw,
    query,
    undefined,
    {
      sources: cards.map((s, i) => ({
        id: 's' + i,
        url: s.sourceUrl,
        claims: [i ? '紅葉 例年11月〜12月' : '営業時間の案内'],
      })),
    },
    now,
  )
  assert.equal(parsed.spots.length, 1)
  assert.equal(parsed.omitted, 1)
})

test('cached results expire on read without rewriting history or spending another request', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-10T14:59:59Z') })
  const directory = mkdtempSync(join(tmpdir(), 'driveplus-seasons-'))
  try {
    const file = join(directory, 'result.json')
    const result = { spots: [spot()], query, omitted: 0 }
    writeFileSync(file, JSON.stringify(result))
    const before = readFileSync(file)
    const service = createComparison({
      directory,
      apiKey: 'test',
      anthropicApiKey: 'test',
      fetcher: () => assert.fail('no network'),
    })
    assert.equal(service.lastResult().spots.length, 1)
    t.mock.timers.tick(1000)
    assert.equal(service.lastResult().spots.length, 0)
    assert.equal(service.status().attempts.length, 0)
    assert.deepEqual(readFileSync(file), before)
    assert.equal(result.spots.length, 1)
    assert.equal(filterSeasonalResult(result, '2026-12-11').seasonalOmitted, 1)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('an expired duplicate from one provider cannot hide a supported current period from another', async () => {
  const result = await runComparison({
    query,
    now: new Date('2026-11-20T03:00:00Z'),
    apiKey: 'test',
    anthropicApiKey: 'test',
    fetcher: async (url) => {
      const provider = url.includes('openai') ? 'openai' : 'anthropic'
      const envelope = comparisonSample(provider, query)
      const part = provider === 'openai' ? envelope.output[1].content[0] : envelope.content[2]
      const first = JSON.parse(part.text).spots[0]
      const year = provider === 'openai' ? 2025 : 2026
      part.text = JSON.stringify({
        spots: [
          {
            ...first,
            summary: '紅葉のある架空の場所',
            matchReason: '紅葉の見頃に楽しむ',
            season: { topic: '紅葉', period: `${year}年11月1日〜${year}年12月10日` },
          },
        ],
      })
      return Response.json(envelope)
    },
  })
  assert.equal(result.spots.length, 1)
  assert.equal(result.spots[0].season.period, '2026年11月1日〜2026年12月10日')
  assert.equal(result.seasonalOmitted, 1)
})

test('a provider reporting this year has ended vetoes a second provider typical estimate before Maps', async () => {
  const calls = []
  const result = await runComparison({
    query,
    now: new Date('2026-12-05T03:00:00Z'),
    apiKey: 'test',
    anthropicApiKey: 'test',
    routesApiKey: 'must-not-use',
    placesApiKey: 'must-not-use',
    fetcher: async (url) => {
      calls.push(url)
      assert.ok(url.includes('api.openai.com') || url.includes('api.anthropic.com'))
      const provider = url.includes('openai') ? 'openai' : 'anthropic'
      const envelope = comparisonSample(provider, query)
      const part = provider === 'openai' ? envelope.output[1].content[0] : envelope.content[2]
      const first = JSON.parse(part.text).spots[0]
      part.text = JSON.stringify({
        spots: [
          {
            ...first,
            summary: '紅葉の庭園',
            matchReason: '紅葉を楽しむ',
            season: {
              topic: '紅葉',
              period:
                provider === 'openai' ? '例年11月中旬〜12月上旬' : '2026年の見頃：11/1～11/30',
              current: null,
            },
          },
        ],
      })
      return Response.json(envelope)
    },
  })
  assert.equal(result.spots.length, 0)
  assert.equal(result.seasonalOmitted, 2)
  assert.equal(calls.length, 2)
})
