import test from 'node:test'
import assert from 'node:assert/strict'
import { reservationFromEvidence } from '../../spot-comparison/reservations.mjs'
import {
  decodePlaceReservation,
  mergePlaceReservation,
} from '../../../src/domain/placeReservation.ts'
import {
  buildComparisonRequest,
  buildGeminiEvidenceRequest,
  parseComparisonResponse,
} from '../../spot-comparison/core.mjs'
import { comparisonSample } from '../../spot-comparison/sample.mjs'

const url = 'https://example.com/visitor-guide'
const date = '2026-12-07'
const name = 'サンプル美術館'
const input = (evidence = `${name}は日時指定の完全予約制です。`, requirement = 'required') => ({
  requirement,
  evidence,
})
const extract = (value, claims = [value.evidence], place = name) =>
  reservationFromEvidence(value, url, date, claims, place)

test('reservation evidence retains its source, retrieval date and conditional scope', () => {
  assert.deepEqual(extract(input()), { ...input(), sourceUrl: url, checkedAt: date })
  const conditional = input(
    `${name}の土曜の制作体験は要予約です。展示の見学は予約不要です。`,
    'conditional',
  )
  assert.deepEqual(extract(conditional), { ...conditional, sourceUrl: url, checkedAt: date })
  assert.equal(extract(input(), undefined, '別の美術館'), undefined)
  assert.equal(reservationFromEvidence(input(), url, date, undefined, name), undefined)
  assert.equal(extract(input(), [`${name}の展示を楽しめます。`]), undefined)
  const titled = input('入館は日時指定の完全予約制です。')
  assert.ok(extract(titled, [`${name}のご案内\n${titled.evidence}`]))
  assert.equal(extract(titled, [`別の美術館のご案内\n${titled.evidence}`]), undefined)
  assert.equal(
    extract(input('無料（完全予約制）'), [
      `${name}のご案内\n**入場料**: 無料（完全予約制）\n休館日：毎週月曜`,
    ])?.evidence,
    '入場料: 無料（完全予約制）',
  )
  const row = `${name} 住所：東京都新宿区 入場料：無料（完全事前予約制）`
  assert.equal(
    extract(input('入場料：無料（完全事前予約制）'), [`近郊施設の紹介\n${row}\n別の施設の案内`])
      ?.evidence,
    row,
  )
})

test('unknown, recommended, available, negated and truncated rules cannot become mandatory', () => {
  for (const text of [
    '予約不要',
    '予約できます',
    '予約をおすすめします',
    '予約が必要ではありません',
    '予約は必要ありません',
    '予約制ではない',
    '以前は予約制でしたが現在は予約不要です',
    '予約制を廃止しました',
    '予約が必要ですか？',
    '予約が必要かどうかはお問い合わせください',
  ]) {
    assert.equal(extract(input(`${name}は${text}。`)), undefined, text)
  }
  assert.equal(
    extract(input(`${name}は予約が必要`), [`${name}は予約が必要ではありません。`]),
    undefined,
  )
  assert.deepEqual(extract(input(`${name}は予約制。`), [`団体で利用する場合、${name}は予約制。`]), {
    requirement: 'conditional',
    evidence: `団体で利用する場合、${name}は予約制。`,
    sourceUrl: url,
    checkedAt: date,
  })
  for (const patch of [
    { requirement: 'not_required' },
    { sourceUrl: 'javascript:alert(1)' },
    { sourceUrl: 'https://127.0.0.1/' },
    { sourceUrl: 'https://x:secret@example.com/' },
    { checkedAt: '2026-02-30' },
    { evidence: '' },
  ]) {
    assert.equal(decodePlaceReservation({ ...extract(input()), ...patch }), undefined)
  }
})

test('a newer search without evidence clears a saved claim; conflicting scopes are not combined', () => {
  const reservation = extract(input())
  const older = { reservation, retrievedAt: '2026-12-06T03:00:00Z' }
  const newer = { retrievedAt: '2026-12-07T03:00:00Z' }
  assert.equal(mergePlaceReservation(older, newer), undefined)
  assert.equal(mergePlaceReservation(newer, older), undefined)
  assert.equal(mergePlaceReservation({}, { reservation }), reservation)
  assert.equal(
    mergePlaceReservation(
      { reservation },
      { reservation: { ...reservation, requirement: 'conditional' } },
    ),
    undefined,
  )
})

test('ordinary and personal provider parsing only accepts excerpts tied to the selected source', () => {
  for (const personal of [false, true]) {
    const query = {
      stationId: '1130208',
      region: '東京都 新宿駅周辺',
      theme: '美術館',
      ...(personal ? { purpose: 'preferences', preferenceTags: ['アート'] } : {}),
    }
    const response = comparisonSample('gemini', query)
    const candidate = JSON.parse(response.candidates[0].content.parts[0].text).spots[0]
    const value = { ...candidate, name, sourceId: 's0', reservation: input() }
    response.candidates[0].content.parts[0].text = JSON.stringify({ spots: [value] })
    const evidence = {
      text: '架空の検索資料',
      sources: [{ id: 's0', url, claims: [input().evidence] }],
    }
    const parse = () =>
      parseComparisonResponse('gemini', response, query, undefined, evidence, new Date(date))
    assert.deepEqual(parse().spots[0].reservation, extract(input()))
    evidence.sources[0].claims = [`${name}の展示案内です。`]
    assert.equal(parse().spots.length, 1)
    assert.equal(parse().spots[0].reservation, undefined)
    const request = buildGeminiEvidenceRequest(query, evidence)
    assert.ok(
      request.generationConfig.responseFormat.text.schema.properties.spots.items.required.includes(
        'reservation',
      ),
    )
    assert.match(
      request.systemInstruction.parts.map((p) => p.text).join(' '),
      /booking link.*NOT evidence/,
    )
    for (const provider of ['openai', 'anthropic']) {
      const request = buildComparisonRequest(provider, query)
      assert.match(request.instructions ?? request.system, /Set reservation to null/)
    }
  }
})
