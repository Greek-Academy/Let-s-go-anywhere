import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { placeLookupQuery } from '../../../src/domain/placeLookup.ts'
import {
  buildComparisonRequest,
  buildGeminiEvidenceRequest,
  comparisonDefinition,
  validateComparisonQuery,
} from '../../spot-comparison/core.mjs'
import { braveQueries } from '../../spot-comparison/brave.mjs'
import { runComparison } from '../../spot-comparison/providers.mjs'
import { createComparison } from '../../spot-comparison/service.mjs'
import { comparisonSample } from '../../spot-comparison/sample.mjs'

const query = placeLookupQuery('高尾山')
test('live Brave pipeline uses two name searches and one extraction, skipping configured Places and Routes', async () => {
  const calls = []
  const response = comparisonSample('gemini', query)
  const { sourceUrl, ...spot } = JSON.parse(response.candidates[0].content.parts[0].text).spots[0]
  delete response.candidates[0].groundingMetadata
  response.candidates[0].content.parts[0].text = JSON.stringify({
    spots: [{ ...spot, sourceId: 's0' }],
  })
  const result = await runComparison({
    query,
    searchProvider: 'brave',
    braveApiKey: 'test',
    geminiApiKey: 'test',
    placesApiKey: 'must-not-use',
    routesApiKey: 'must-not-use',
    fetcher: async (url) => {
      calls.push(url)
      if (url.startsWith('https://api.search.brave.com/'))
        return Response.json({
          grounding: { generic: [{ url: sourceUrl, title: spot.name, snippets: [spot.summary] }] },
        })
      assert.ok(url.startsWith('https://generativelanguage.googleapis.com/'))
      return Response.json(response)
    },
  })
  assert.equal(result.reports[0].state, 'completed')
  assert.equal(result.spots.length, 1)
  assert.equal(result.reports[0].braveSearchCalls, 2)
  assert.equal(calls.length, 3)
  assert.deepEqual(
    calls.slice(0, 2).map((url) => new URL(url).searchParams.get('q')),
    braveQueries(query),
  )
  assert.equal(result.spots[0].googleRating, undefined)
  assert.equal(result.spots[0].travel, undefined)
})

test('named lookup accepts names without GPS and rejects mixed origin, drive, old event or oversized inputs', () => {
  assert.deepEqual(validateComparisonQuery({ purpose: 'place-lookup', theme: ' 高尾山 ' }), query)
  for (const patch of [
    { theme: '' },
    { theme: 'a'.repeat(81) },
    { theme: '山\n海' },
    { theme: 1 },
    { location: { lat: 35, lng: 139 } },
    { stationId: '1130208' },
    { drive: {} },
    { region: '東京都' },
    { eventDates: {} },
    { rating: 5 },
  ]) {
    assert.throws(() => validateComparisonQuery({ ...query, ...patch }))
  }
  assert.throws(() => validateComparisonQuery({ purpose: 'events', theme: '高尾山' }))
})

test('all provider prompts search for the named place itself without inventing an origin or nearby recommendations', () => {
  const definition = comparisonDefinition(query)
  assert.deepEqual(JSON.parse(definition.input), {
    purpose: 'place-lookup',
    name: '高尾山',
    country: '日本',
    maxCandidates: 5,
  })
  assert.equal(definition.outputSchema.properties.spots.maxItems, 5)
  assert.match(definition.instructions, /mountain, park, shrine or landmark itself/)
  for (const provider of ['openai', 'anthropic', 'gemini']) {
    const request = buildComparisonRequest(provider, query)
    assert.match(JSON.stringify(request), /高尾山/)
    assert.doesNotMatch(JSON.stringify(request), /"latitude"|"longitude"|"hobbies"|"oneWayMinutes"/)
  }
  assert.deepEqual(braveQueries(query), ['高尾山 公式 所在地', '高尾山 観光協会 施設名'])
  const extraction = buildGeminiEvidenceRequest(query, {
    text: '高尾山の資料',
    sources: [{ id: 's0', url: 'https://example.com/takao', claims: ['高尾山は東京都八王子市'] }],
  })
  assert.match(extraction.systemInstruction.parts[0].text, /named-place lookup/)
  assert.equal(extraction.tools, undefined)
})

test('lookup results use source validation without routes, Google ratings or external calls in demo mode', async () => {
  for (const searchProvider of ['comparison', 'gemini', 'brave']) {
    const result = await runComparison({
      query,
      searchProvider,
      demo: true,
      routesApiKey: 'unused',
      placesApiKey: 'unused',
      fetcher: () => {
        throw new Error('unexpected network')
      },
    })
    assert.ok(result.reports.every((r) => r.state === 'completed'))
    const parsed = result
    assert.equal(parsed.spots.length, 1)
    assert.equal(parsed.spots[0].name, '高尾山（検索サンプル）')
    assert.equal(parsed.query.purpose, 'place-lookup')
    assert.equal(parsed.spots[0].travel, undefined)
    assert.equal(parsed.spots[0].googleRating, undefined)
  }
})

test('looking up a visited place does not overwrite the restorable discovery result', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'driveplus-place-lookup-'))
  try {
    const service = createComparison({ demo: true, directory })
    const before = await service.search({ stationId: '1130208', theme: '自然' })
    const found = await service.search(query)
    assert.equal(found.spots[0].name, '高尾山（検索サンプル）')
    assert.deepEqual(service.lastResult(), before)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
