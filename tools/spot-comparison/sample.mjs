import { searchHobbies } from '../../src/domain/hobbyBalance.ts'
import { searchActivities } from '../../src/domain/activityMatches.ts'
import { PLACE_LOOKUP_PURPOSE } from '../../src/domain/placeLookup.ts'
import { PREFERENCE_PURPOSE } from '../../src/domain/preferenceQuery.ts'

// Synthetic provider envelopes exercise the same parsing and deduplication path; no network.
export function comparisonSample(provider, query) {
  const hobbies = searchHobbies(query.drive)
  const activities = searchActivities(query.drive)
  const spots =
    query.purpose === PLACE_LOOKUP_PURPOSE
      ? [
          {
            name: `${query.theme}（検索サンプル）`,
            area: '日本・確認用の所在地',
            summary:
              '名前を入力して場所を選ぶ操作確認用のサンプルです。実検索の結果ではありません。',
            matchReason: '入力した名前に対応する候補を表示する操作のサンプルです。',
            sourceUrl: 'https://example.com/place-lookup',
            tags: [],
          },
        ]
      : Array.from({ length: 10 }, (_, i) => {
          const hobby = hobbies[i % hobbies.length]
          const activity = activities[i % activities.length]
          const index =
            (provider === 'anthropic' && i >= 2 ? i + 10 : i) +
            (query.purpose === PREFERENCE_PURPOSE ? 30 : 0)
          const tagSets = [
            ['カフェ', 'コーヒー', '落ち着いた雰囲気'],
            ['自然', '景色'],
            ['和食'],
            ['洋食'],
            ['カフェ', 'スイーツ'],
            ['アート'],
          ]
          const kinds = [
            '小さな喫茶店',
            '緑のテラス',
            '和食のお店',
            '街角のビストロ',
            'お菓子の工房',
            'アートのあるお店',
          ]
          return {
            ...(hobby ? { matchedHobbies: [hobby] } : {}),
            ...(activity ? { matchedActivities: [activity] } : {}),
            ...(query.purpose === 'events'
              ? {
                  event: {
                    startDate: query.eventDates.start,
                    endDate: query.eventDates.end,
                    occursOn: [...new Set([query.eventDates.start, query.eventDates.end])],
                    venue: `架空の会場${index + 1}`,
                    timeText: '10:00〜16:00（架空）',
                    status: 'scheduled',
                  },
                }
              : {}),
            name: `${query.purpose === 'events' ? 'イベント' : ''}サンプル${String(index + 1).padStart(2, '0')}・${query.purpose === 'events' ? ['週末マルシェ', '公園の音楽会', '郷土料理フェア', '街角の映画祭', 'お菓子づくり体験', '小さな作品展'][index % 6] : kinds[index % 6]}`,
            area: `${query.region}・架空のエリア`,
            summary:
              query.purpose === 'events'
                ? '日付からイベントを探す操作を確かめる架空の候補です。実在の催しではありません。'
                : 'お店選びの操作を確かめる架空の候補です。実在するお店の情報ではありません。',
            matchReason: `${provider === 'gemini' ? 'Gemini' : provider === 'openai' ? 'OpenAI' : 'Claude'}の提案例です。${kinds[index % 6]}を楽しむ休日を想定しています。${hobby ? `趣味「${hobby}」との対応も架空のテスト設定です。` : ''}`,
            sourceUrl: `https://example.com/shops/${index + 1}`,
            tags:
              query.purpose === PREFERENCE_PURPOSE
                ? query.preferenceTags.filter((t) => tagSets.flat().includes(t)).slice(0, 3)
                : tagSets[index % 6],
          }
        })
  if (provider === 'gemini')
    return {
      candidates: [
        {
          finishReason: 'STOP',
          content: { parts: [{ text: JSON.stringify({ spots }) }] },
          groundingMetadata: {
            webSearchQueries: ['架空のドライブ先'],
            groundingChunks: spots.map((s) => ({ web: { uri: s.sourceUrl, title: s.name } })),
            searchEntryPoint: {
              renderedContent:
                '<div style="padding:12px;font-family:sans-serif">Google検索の関連候補（架空サンプル）</div>',
            },
          },
        },
      ],
    }
  if (provider === 'openai')
    return {
      status: 'completed',
      output: [
        {
          type: 'web_search_call',
          status: 'completed',
          action: { type: 'search', sources: spots.map((s) => ({ url: s.sourceUrl })) },
        },
        {
          type: 'message',
          content: [{ type: 'output_text', text: JSON.stringify({ spots }), annotations: [] }],
        },
      ],
    }
  return {
    stop_reason: 'end_turn',
    content: [
      { type: 'text', text: '検索します。' },
      {
        type: 'web_search_tool_result',
        content: spots.map((s) => ({ type: 'web_search_result', url: s.sourceUrl, title: s.name })),
      },
      {
        type: 'text',
        text: JSON.stringify({ spots }),
        citations: spots.map((s) => ({ type: 'web_search_result_location', url: s.sourceUrl })),
      },
    ],
  }
}
