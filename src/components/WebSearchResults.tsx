import { visibleWebSpots } from '../domain/hiddenSpots'
import { HiddenSpotsEmpty } from './HiddenSpotsEmpty'
import { seasonalEmptyMessage } from '../domain/seasonalSearch'
import { ComparisonResults } from './ComparisonResults'
import { useWebSearch } from '../state/WebSearchState'
import { useApp } from '../state/AppState'
import { WebSpotCard } from './WebSpotCard'
import { EmptyState } from './ui'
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
  // Reveal the whole list when ordinary results arrive. `loading` also covers
  // the optional personal search, which must not delay these cards.
  const leadingCards =
    result && promotedMatches.length ? (
      <PromotedSpotResults key={JSON.stringify(submittedQuery)} matches={promotedMatches} />
    ) : undefined
  const hasCards = Boolean(result?.spots.length || leadingCards)
  const allHidden = Boolean(result && !hasCards && (ordinaryCandidates.length || promotedHidden))
  return (
    <section className="web-search-results" aria-label="Web検索の結果" aria-busy={loading}>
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
      {result && (
        <>
          {!!result.omitted && (
            <p className="small muted">
              出典・形式・所要時間・シーズンなどの確認で{result.omitted}件を除外しました。
            </p>
          )}
        </>
      )}
      {status?.demo && <p className="small muted">動作確認用の架空の候補です。</p>}
      {state.savedWebSpots.length > 0 && (
        <p className="small muted">保存した行き先は「行きたい」から確認できます。</p>
      )}
    </section>
  )
}
