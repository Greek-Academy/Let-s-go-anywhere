import assert from 'node:assert/strict'
import test from 'node:test'
import { driveQuery, driveTheme, emptyDriveChoices } from '../../../src/domain/driveSearch.ts'
import { selectSeasonalVariants } from '../../../src/domain/seasonalVariants.ts'
import {
  buildComparisonRequest,
  buildGeminiEvidenceRequest,
  parseComparisonResponse,
  combineCandidates,
} from '../../spot-comparison/core.mjs'
import { comparisonSample } from '../../spot-comparison/sample.mjs'
import { runComparison } from '../../spot-comparison/providers.mjs'

const activities = ['自然に包まれたい', '星空を見たい']
const drive = driveQuery('conditions', { ...emptyDriveChoices(), activities })
const query = { stationId: '1130208', region: '東京都 新宿駅周辺', theme: driveTheme(drive), drive }
const payload = (response, provider) =>
  provider === 'gemini'
    ? response.candidates[0].content.parts[0]
    : provider === 'openai'
      ? response.output[1].content[0]
      : response.content[2]

test('all providers request candidate-specific mood evidence; Brave/Gemini extraction constrains labels to selected moods', () => {
  const request = buildComparisonRequest('openai', query)
  const item = request.text.format.schema.properties.spots.items
  assert.deepEqual(item.properties.matchedActivities.items.enum, activities)
  assert.ok(item.required.includes('matchedActivities'))
  assert.equal(item.properties.matchedHobbies, undefined)
  assert.match(request.instructions, /Do not copy every selected mood/)
  assert.match(buildComparisonRequest('anthropic', query).system, /matchedActivities/)
  assert.match(
    buildComparisonRequest('gemini', query).systemInstruction.parts[0].text,
    /matchedActivities/,
  )
  const extraction = buildGeminiEvidenceRequest(query, {
    text: '架空の検索根拠',
    sources: [{ id: 's0', claims: ['架空の根拠'] }],
  })
  assert.deepEqual(
    extraction.generationConfig.responseFormat.text.schema.properties.spots.items.properties
      .matchedActivities.items.enum,
    activities,
  )
  assert.match(
    extraction.systemInstruction.parts.map((p) => p.text).join(' '),
    /Do not copy every selected mood/,
  )
  for (const mode of ['default', 'free', 'conditions']) {
    const otherDrive = driveQuery(mode)
    const other = { ...query, drive: otherDrive, theme: driveTheme(otherDrive, '海へ') }
    assert.equal(
      buildComparisonRequest('openai', other).text.format.schema.properties.spots.items.properties
        .matchedActivities,
      undefined,
    )
    const response = comparisonSample('openai', other)
    const part = payload(response, 'openai')
    const data = JSON.parse(part.text)
    data.spots[0].matchedActivities = activities
    part.text = JSON.stringify(data)
    assert.equal(parseComparisonResponse('openai', response, other).omitted, 1)
  }
})

test('missing, duplicated, unselected and malformed mood matches are omitted for every provider', () => {
  for (const provider of ['openai', 'anthropic', 'gemini']) {
    for (const matches of [
      undefined,
      [],
      [activities[0], activities[0]],
      ['海を見たい'],
      ['自然'],
      activities[0],
    ]) {
      const response = comparisonSample(provider, query)
      const part = payload(response, provider)
      const data = JSON.parse(part.text)
      data.spots[0].matchedActivities = matches
      part.text = JSON.stringify(data)
      const result = parseComparisonResponse(provider, response, query)
      assert.equal(result.omitted, 1)
      assert.equal(result.spots.length, 9)
      assert.deepEqual(result.spots[0].matchedActivities, [activities[1]])
    }
  }
})

test('deduplication unions supported moods; removing seasonal evidence also removes its mood', () => {
  const first = parseComparisonResponse('openai', comparisonSample('openai', query), query).spots[0]
  const second = {
    ...first,
    matchedActivities: [activities[1]],
    season: {
      topic: '紅葉',
      period: '例年11月',
      sourceUrl: first.sourceUrl,
      checkedAt: '2026-01-01',
    },
  }
  const combined = combineCandidates([{ spots: [first] }, { spots: [second, first] }])
  assert.equal(combined.spots.length, 1)
  const merged = combined.spots[0]
  assert.deepEqual(merged.matchedActivities, activities)
  assert.deepEqual(selectSeasonalVariants(merged, (variant) => !variant.season).matchedActivities, [
    activities[0],
  ])
  assert.deepEqual(
    selectSeasonalVariants(merged, (variant) => Boolean(variant.season)).matchedActivities,
    [activities[1]],
  )
})

test('the complete demo pipeline preserves distinct per-candidate moods after routing and deduplication', async () => {
  for (const searchProvider of ['comparison', 'gemini', 'brave']) {
    const result = await runComparison({ query, demo: true, searchProvider })
    assert.equal(result.spots.length, 10)
    assert.deepEqual(result.spots[0].matchedActivities, [activities[0]])
    assert.deepEqual(result.spots[1].matchedActivities, [activities[1]])
    assert.ok(result.spots.every((spot) => spot.hobby === undefined && spot.travel))
  }
})
