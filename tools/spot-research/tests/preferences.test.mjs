import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preferenceQuery } from '../../../src/domain/preferenceQuery.ts'
import { driveQuery, driveTheme } from '../../../src/domain/driveSearch.ts'
import {
  buildComparisonRequest,
  buildGeminiEvidenceRequest,
  validateComparisonQuery,
} from '../../spot-comparison/core.mjs'
import { braveQueries } from '../../spot-comparison/brave.mjs'
import { createComparison } from '../../spot-comparison/service.mjs'
const drive = driveQuery('default', undefined, ['音楽'])
const normal = {
  stationId: '1130208',
  region: '東京都 新宿駅周辺',
  theme: driveTheme(drive),
  drive,
}
const query = preferenceQuery(normal, ['自然', 'カフェ'])

test('only a bounded set of known topics is accepted, independent from hobby and activity selections', () => {
  assert.deepEqual(validateComparisonQuery(query), query)
  for (const patch of [
    { preferenceTags: [] },
    { preferenceTags: ['自然', '自然'] },
    { preferenceTags: ['private text'] },
    { preferenceTags: ['自然', 'アート', '景色', 'カフェ'] },
    { preferenceTags: null },
    { visitedPlaces: ['private place'] },
    { drive },
    { drive: { ...query.drive, activities: ['動物に会いたい'] } },
  ])
    assert.throws(() => validateComparisonQuery({ ...query, ...patch }))
  assert.throws(() => validateComparisonQuery({ ...normal, preferenceTags: ['自然'] }))
})

test('all providers and Brave queries use inferred topics and omit the selected hobby', () => {
  for (const provider of ['openai', 'anthropic', 'gemini']) {
    const request = JSON.stringify(buildComparisonRequest(provider, query))
    assert.match(request, /preferenceTags/)
    assert.match(request, /自然/)
    assert.doesNotMatch(request, /音楽/)
  }
  const queries = braveQueries(query)
  assert.equal(queries.length, 3)
  assert.ok(queries.every((q) => q.includes('自然 カフェ') && !q.includes('音楽')))
  const request = buildGeminiEvidenceRequest(query, {
    text: '資料',
    sources: [{ id: 's0', claims: ['資料'], url: 'https://example.com/park' }],
  })
  assert.match(request.systemInstruction.parts[0].text, /preferenceTags/)
  assert.equal(request.tools, undefined)
})

test('personal recommendations retain the previous normal result and use distinct sample cards', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'driveplus-preferences-'))
  try {
    const service = createComparison({ demo: true, directory })
    const first = await service.search(normal)
    const before = service.lastResult()
    const result = await service.search(query)
    assert.ok(result.reports.every((r) => r.state === 'completed'))
    assert.ok(result.spots.length > 0)
    assert.ok(result.spots.every((s) => !first.spots.some((n) => n.name === s.name)))
    assert.deepEqual(service.lastResult(), before)
  } finally {
    rmSync(directory, { force: true, recursive: true })
  }
})

test('personal routing balances the pool and final results without replacing out-of-range destinations', async () => {
  const { addDrivingTimes } = await import('../../spot-comparison/routes.mjs')
  const { preferenceGroup } = await import('../../../src/domain/preferenceBalance.ts')
  const food = Array.from({ length: 24 }, (_, i) => ({
    name: `食事${i}`,
    area: '架空',
    tags: ['和食'],
  }))
  const places = Array.from({ length: 12 }, (_, i) => ({
    name: `自然${i}`,
    area: '架空',
    tags: ['自然'],
  }))
  let calls = 0
  const result = await addDrivingTimes([...food, ...places], query, {
    apiKey: 'fixture',
    fetcher: async (_url, options) => {
      calls++
      const { destinations } = JSON.parse(options.body)
      assert.equal(destinations.length, 20)
      assert.equal(destinations.filter((d) => d.waypoint.address.includes('自然')).length, 10)
      return new Response(
        JSON.stringify(
          destinations.map((_, i) => ({
            originIndex: 0,
            destinationIndex: i,
            status: {},
            condition: 'ROUTE_EXISTS',
            duration: i % 2 === 1 && i > 3 ? '18001s' : '7200s',
            distanceMeters: 100000,
          })),
        ),
      )
    },
  })
  assert.equal(calls, 1)
  assert.equal(result.spots.filter((s) => preferenceGroup(s) === 'food').length, 5)
  assert.equal(result.spots.filter((s) => preferenceGroup(s) === 'places').length, 2)
  assert.equal(result.excluded, 8)
})
