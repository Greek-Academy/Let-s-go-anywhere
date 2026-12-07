import { seasonalEmptyMessage } from '../domain/seasonalSearch'
import { ComparisonResults } from './ComparisonResults'
import { useWebSearch } from '../state/WebSearchState'
import { useApp } from '../state/AppState'
import { WebSpotCard } from './WebSpotCard'
import { EmptyState } from './ui'
import { PersonalRecommendations } from './PersonalRecommendations'
import { PromotedSpotResults, PromotedSpotStatus } from './PromotedSpotResults'
import { excludePromotedDuplicates } from '../domain/promotedSpots'
import type { matchingPromotedSpots, PromotedSpot } from '../domain/promotedSpots'

export function WebSearchResults({
  excludedPromoted = [],
  promotedMatches = [],
  promotedSearch = false,
}: {
  excludedPromoted?: PromotedSpot[]
  promotedMatches?: ReturnType<typeof matchingPromotedSpots>
  promotedSearch?: boolean
}) {
  const {
    result: rawResult,
    submittedQuery,
    loading,
    waiting,
    cancelSearch,
    error,
    status,
  } = useWebSearch()
  const result = rawResult
    ? { ...rawResult, spots: excludePromotedDuplicates(rawResult.spots, excludedPromoted) }
    : null
  const { state } = useApp()
  // Describe the displayed result, even when the user has since edited the next search.
  const query = result?.query ?? submittedQuery
  const drive = query?.drive
  // Reveal the whole list when ordinary results arrive. `loading` also covers
  // the optional personal search, which must not delay these cards.
  const leadingCards =
    result && promotedMatches.length ? (
      <PromotedSpotResults key={JSON.stringify(submittedQuery)} matches={promotedMatches} />
    ) : undefined
  const hasCards = Boolean(result?.spots.length || leadingCards)
  const fromHobbies = drive?.mode === 'default' && drive.hobbies.length > 0
  const basis = fromHobbies
    ? '選んだ趣味をもとに、'
    : drive?.mode === 'free'
      ? '入力した希望をもとに、'
      : drive?.mode === 'conditions'
        ? '選んだ条件に合わせて、'
        : ''
  return (
    <section className="web-search-results" aria-label="Web検索の結果" aria-busy={loading}>
      {hasCards && query?.purpose !== 'events' && drive?.mode !== 'events' && (
        <header className="drive-results-intro">
          <h2>{fromHobbies ? '好きなことから、次の行き先へ。' : '次のドライブ、どこへ行こう？'}</h2>
          <p>
            {drive
              ? `${basis}出発地から片道${drive.duration}を目安に、ドライブスポットを探しました。`
              : '入力した希望をもとに、立ち寄りたいスポットを集めました。'}
          </p>
        </header>
      )}
      {result && promotedSearch && <PromotedSpotStatus />}
      {result?.kind === 'comparison' ? (
        <ComparisonResults result={result} leadingCards={leadingCards} />
      ) : hasCards ? (
        <div className="event-list">
          {leadingCards}
          {result?.spots.map((spot) => (
            <WebSpotCard key={spot.id} spot={spot} />
          ))}
        </div>
      ) : result ? (
        <EmptyState
          title={
            seasonalEmptyMessage(result.query, result.seasonalOmitted) ??
            '出典のある候補が見つかりませんでした'
          }
          description="希望の言葉を変えて探せます。自動では再検索しません。"
        />
      ) : null}
      {loading && !result && (
        <div className="notice" role="status">
          <div>
            <p>
              {waiting
                ? '前の検索が終わるのを待っています。このままお待ちください。'
                : '候補を探しています。最大2分ほどかかる場合があります。'}
            </p>
            {waiting && (
              <button className="text-button" onClick={cancelSearch}>
                待機をやめる
              </button>
            )}
          </div>
        </div>
      )}
      {error && (
        <p className="notice web-search-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          {!!result.omitted && (
            <p className="small muted">
              出典・形式・所要時間・シーズンなどの確認で{result.omitted}件を除外しました。
            </p>
          )}
          <PersonalRecommendations excludedPromoted={excludedPromoted} />
        </>
      )}
      {status?.demo && (
        <p className="small muted">
          架空サンプルで接続を確認中です。実検索・API費用は発生しません。
        </p>
      )}
      {state.savedWebSpots.length > 0 && (
        <p className="small muted">保存したWeb候補は「行きたい」から確認できます。</p>
      )}
    </section>
  )
}
