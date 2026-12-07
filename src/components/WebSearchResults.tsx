import { visibleWebSpots } from '../domain/hiddenSpots'
import { HiddenSpotsEmpty } from './HiddenSpotsEmpty'
import { seasonalEmptyMessage } from '../domain/seasonalSearch'
import { ComparisonResults } from './ComparisonResults'
import { useWebSearch } from '../state/WebSearchState'
import { useApp } from '../state/AppState'
import { WebSpotCard } from './WebSpotCard'
import { EmptyState } from './ui'
import { CarFront, Compass } from 'lucide-react'
import { PromotedSpotResults, PromotedSpotStatus } from './PromotedSpotResults'
import { excludePromotedDuplicates } from '../domain/promotedSpots'
import type { matchingPromotedSpots, PromotedSpot } from '../domain/promotedSpots'

export function WebSearchResults({
  excludedPromoted = [],
  promotedMatches = [],
  promotedSearch = false,
  promotedHidden = false,
}: {
  excludedPromoted?: PromotedSpot[]
  promotedMatches?: ReturnType<typeof matchingPromotedSpots>
  promotedSearch?: boolean
  promotedHidden?: boolean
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
  const { state } = useApp()
  const ordinaryCandidates = rawResult
    ? excludePromotedDuplicates(rawResult.spots, excludedPromoted)
    : []
  // Preserve the response for details and immediate restoration without another search.
  const result = rawResult
    ? { ...rawResult, spots: visibleWebSpots(ordinaryCandidates, state.hiddenWebSpots) }
    : null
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
  const allHidden = Boolean(result && !hasCards && (ordinaryCandidates.length || promotedHidden))
  const fromHobbies = drive?.mode === 'default' && drive.hobbies.length > 0
  const basis = fromHobbies
    ? '選んだ趣味から'
    : drive?.mode === 'conditions'
      ? '選んだ気分・条件から'
      : drive?.mode === 'default'
        ? '出発地から'
        : 'あなたの希望から'
  return (
    <section className="web-search-results" aria-label="Web検索の結果" aria-busy={loading}>
      {hasCards && query?.purpose !== 'events' && drive?.mode !== 'events' && (
        <header className="drive-results-intro">
          <p className="drive-results-kicker">
            <span className="drive-results-symbol" aria-hidden="true">
              <Compass size={14} strokeWidth={1.7} />
            </span>
            {basis}
            <span className="drive-results-rule" aria-hidden="true" />
          </p>
          <h2>
            <span>次のドライブ、</span>
            <span className="drive-results-accent">ここから。</span>
          </h2>
          {drive ? (
            <p className="drive-results-distance">
              <CarFront size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>
                片道 <strong>{drive.duration}</strong> を目安に
              </span>
            </p>
          ) : (
            <p className="drive-results-caption">立ち寄りたいスポットを集めました。</p>
          )}
        </header>
      )}
      {result && promotedSearch && <PromotedSpotStatus />}
      {result?.kind === 'comparison' ? (
        <ComparisonResults result={result} leadingCards={leadingCards} allHidden={allHidden} />
      ) : hasCards ? (
        <div className="event-list">
          {leadingCards}
          {result?.spots.map((spot) => (
            <WebSpotCard key={spot.id} spot={spot} />
          ))}
        </div>
      ) : allHidden ? (
        <HiddenSpotsEmpty />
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
