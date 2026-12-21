import test from 'node:test'
import assert from 'node:assert/strict'
import { reservationFromEvidence } from '../../spot-comparison/reservations.mjs'
import {
  decodePlaceReservation,
  mergePlaceReservation,
  withoutReservationClaims,
} from '../../../src/domain/placeReservation.ts'
import {
  buildComparisonRequest,
  buildGeminiEvidenceRequest,
  parseComparisonResponse,
} from '../../spot-comparison/core.mjs'
import { comparisonSample } from '../../spot-comparison/sample.mjs'
import { mergePlace } from '../../../src/domain/placeIdentity.ts'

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
  assert.match(
    extract(input('無料（完全予約制）'), [
      `${name}のご案内\n**入場料**: 無料（完全予約制）。\n休館日：毎週月曜`,
    ])?.evidence,
    /入場料: 無料（完全予約制）.*休館日/u,
  )
  const row = `${name} 住所：東京都新宿区 入場料：無料（完全事前予約制）`
  assert.ok(extract(input('入場料：無料（完全事前予約制）'), [`近郊施設の紹介\n${row}`])?.evidence)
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
    '予約制ではございません',
    '予約制じゃありません',
    '予約制ではなく自由入場です',
    '予約が必要なわけではありません',
    '「完全予約制」ではありません',
    '予約が必要かもしれません',
    '予約制の予定です',
    '予約制に変更予定です',
    '以前は完全予約制です',
    '完全予約制です。現在は予約不要です',
    '要予約ではありません。完全予約制です',
    '予約制限があります',
    '完全予約制と言われていますが誤りです',
    '非予約制です',
    '【要予約】とありますが任意です',
    '【完全予約制】という表示例です',
    '完全予約制です。月曜日は休館です。予約不要です',
    '完全予約制です。予約 不要です',
    '「要予約」と書かれていたのは昔のことです',
    '「予約必須」は誤情報です',
    '「予約が必要です」とは言い切れません',
    '完全予約制です。これは昔の説明で、現在は必須ではない',
  ]) {
    for (const requirement of ['required', 'conditional'])
      assert.equal(extract(input(`${name}は${text}。`, requirement)), undefined, text)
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
  assert.equal(mergePlaceReservation({}, { reservation }), undefined)
  assert.equal(
    mergePlaceReservation(
      { reservation },
      { reservation: { ...reservation, requirement: 'conditional' } },
    ),
    undefined,
  )
})

test('line wrapping cannot hide negations, group scope, weekday limits or exceptions', () => {
  const headed = extract(input('要予約です。'), [`${name} 団体専用の案内\n要予約です。`])
  assert.equal(headed?.requirement, 'conditional')
  assert.ok(headed.evidence.includes('団体専用'))
  assert.equal(
    extract(input('要予約です。'), [
      `以前の案内です。展示の説明です。周辺の説明です。${name}は要予約です。`,
    ]),
    undefined,
  )
  for (const separator of ['\n', '\r\n', '\n\n', ' ']) {
    assert.equal(
      extract(input('予約が必要'), [
        `${name}の案内${separator}予約が必要${separator}ではありません。`,
      ]),
      undefined,
    )
    for (const scope of ['団体で利用する場合のみ', '水曜日の入館は', '２０ 名以上の利用は']) {
      const result = extract(input('要予約です。'), [
        `${name}の案内\n${scope}${separator}要予約です。`,
      ])
      assert.equal(result?.requirement, 'conditional')
      assert.ok(result.evidence.includes(scope))
    }
    const exception = extract(input('完全予約制です。'), [
      `${name}の案内\n完全予約制です。${separator}ただし展示のみは予約不要です。`,
    ])
    assert.equal(exception?.requirement, 'conditional')
    assert.ok(exception.evidence.includes('ただし展示のみは予約不要'))
  }
  const long = `${name}の案内\n団体の場合のみ。${'展示の説明です。'.repeat(40)}要予約です。`
  assert.equal(extract(input('要予約です。'), [long]), undefined)
})

test('affirmative labels remain usable while ambiguous subjects and malformed evidence stay unknown', () => {
  for (const rule of [
    '完全予約制',
    '事前予約制です。',
    '要予約',
    '予約必須。',
    '予約が必要です。',
    '予約が必要となります。',
    '完全予約制となっております。',
    '【完全予約制】',
    '【完全予約制】。ご予約のないお客様は入場できません。',
  ]) {
    assert.ok(extract(input(rule), [`${name}の案内\n${rule}`]), rule)
  }
  assert.equal(
    extract(input('要予約です。'), [`${name}について。隣の美術館は要予約です。`]),
    undefined,
  )
  assert.equal(extract(input('要予約です。'), [`${name}別館の案内\n要予約です。`]), undefined)
  assert.equal(
    extract(input('要予約です。'), [`${name}（別館）の案内\n要予約です。`], `${name}（本館）`),
    undefined,
  )
  assert.equal(extract(input(), [input().evidence, `${name}は予約不要です。`]), undefined)
  assert.equal(extract(input(), [null]), undefined)
  assert.equal(extract({ ...input(), unsupported: true }), undefined)
  const mixed = `${name}は完全予約制ではありません。別館は完全予約制です。`
  assert.equal(extract(input(mixed)), undefined)
})

test('three-way merging never revives a requirement cleared by a newer search or a same-time conflict', () => {
  const base = { name, area: '東京都新宿区', sourceUrl: url }
  const reservation = extract(input())
  const oldest = { ...base, retrievedAt: '2026-12-05T03:00:00Z', reservation }
  const middle = { ...base, retrievedAt: '2026-12-06T03:00:00Z', reservation }
  const latest = { ...base, retrievedAt: '2026-12-07T03:00:00Z' }
  for (const order of [
    [oldest, latest, middle],
    [latest, oldest, middle],
    [middle, oldest, latest],
    [oldest, middle, latest],
  ]) {
    const result = order.reduce(mergePlace)
    assert.equal(result.reservation, undefined)
    assert.equal(result.retrievedAt, latest.retrievedAt)
  }
  const conflict = { ...oldest, reservation: { ...reservation, requirement: 'conditional' } }
  assert.equal(mergePlace(mergePlace(oldest, conflict), oldest).reservation, undefined)
  assert.equal(
    mergePlaceReservation(oldest, {
      ...oldest,
      retrievedAt: '2026-12-05T12:00:00+09:00',
      reservation: undefined,
    }),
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
    const value = {
      ...candidate,
      name,
      summary: '作品を楽しめます。完全予約制です。',
      matchReason: '予約が必要な施設です。',
      sourceId: 's0',
      reservation: input(),
    }
    response.candidates[0].content.parts[0].text = JSON.stringify({ spots: [value] })
    const evidence = {
      text: '架空の検索資料',
      sources: [{ id: 's0', url, claims: [input().evidence] }],
    }
    const parse = () =>
      parseComparisonResponse('gemini', response, query, undefined, evidence, new Date(date))
    assert.deepEqual(parse().spots[0].reservation, extract(input()))
    assert.equal(parse().spots[0].summary, '作品を楽しめます。')
    assert.ok(!parse().spots[0].matchReason.includes('予約'))
    assert.ok(!parse().spots[0].recommendations[0].reason.includes('予約'))
    for (const [excerpt, claim] of [
      [`${name}は予約制ではございません。`, `${name}は予約制ではございません。`],
      ['予約が必要', `${name}の案内\n予約が必要\nではありません。`],
    ]) {
      response.candidates[0].content.parts[0].text = JSON.stringify({
        spots: [{ ...value, reservation: input(excerpt) }],
      })
      evidence.sources[0].claims = [claim]
      assert.equal(parse().spots[0].reservation, undefined)
    }
    response.candidates[0].content.parts[0].text = JSON.stringify({
      spots: [{ ...value, reservation: input('要予約です。') }],
    })
    evidence.sources[0].claims = [`${name}の案内\n団体で利用する場合のみ\n要予約です。`]
    assert.equal(parse().spots[0].reservation?.requirement, 'conditional')
    assert.ok(parse().spots[0].reservation?.evidence.includes('団体で利用する場合のみ'))
    // The same URL can occur in more than one grounded segment; the selected
    // source ID, not the first matching URL, owns the candidate's evidence.
    response.candidates[0].content.parts[0].text = JSON.stringify({
      spots: [{ ...value, sourceId: 's1' }],
    })
    evidence.sources[0].claims = [input().evidence]
    evidence.sources.push({ id: 's1', url, claims: [`${name}は予約不要です。`] })
    assert.equal(parse().spots[0].reservation, undefined)
    evidence.sources[0].claims = [`${name}は予約不要です。`]
    evidence.sources[1].claims = [input().evidence]
    assert.deepEqual(parse().spots[0].reservation, extract(input()))
    evidence.sources.pop()
    response.candidates[0].content.parts[0].text = JSON.stringify({ spots: [value] })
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

test('unverified booking statements do not leak through free-form descriptions', () => {
  assert.equal(
    withoutReservationClaims('作品を楽しめます。事前予約は不要です。庭もあります。'),
    '作品を楽しめます。庭もあります。',
  )
  assert.equal(
    withoutReservationClaims('予約 制ではございません。'),
    '詳しい特徴は出典で確認してください。',
  )
  assert.equal(
    withoutReservationClaims('Reservation is required.'),
    '詳しい特徴は出典で確認してください。',
  )
})
