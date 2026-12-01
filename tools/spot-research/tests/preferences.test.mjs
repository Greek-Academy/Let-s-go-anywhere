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
