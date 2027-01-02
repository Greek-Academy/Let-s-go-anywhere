import { visibleWebSpots } from '../domain/hiddenSpots'
import { seasonalEmptyMessage } from '../domain/seasonalSearch'
import { useApp } from '../state/AppState'
import { useWebSearch } from '../state/WebSearchState'
import { newPreferenceCandidates } from '../domain/placePreferences'
import { PREFERENCE_CARD_LABEL } from '../domain/preferenceQuery'
import { ComparisonResults } from './ComparisonResults'
import { excludePromotedDuplicates } from '../domain/promotedSpots'
import type { PromotedSpot } from '../domain/promotedSpots'

export function PersonalRecommendations({
  excludedPromoted = [],
  onSearch,
  departure,
  onRefresh,
}: {
  excludedPromoted?: PromotedSpot[]
  onSearch: () => void
  departure?: string
  onRefresh: () => void
}) {
  const { state } = useApp()
  const { result, personal, preferences, loading, error, needsParticipation } = useWebSearch()
  const originalCandidates = personal?.result
    ? excludePromotedDuplicates(
        newPreferenceCandidates(personal.result.spots, result?.spots ?? [], state),
        excludedPromoted,
      )
    : []
  const candidates = visibleWebSpots(originalCandidates, state.hiddenWebSpots)
  const allHidden = originalCandidates.length > 0 && candidates.length === 0
  const changed =
    personal?.result &&
    JSON.stringify(preferences.topics) !== JSON.stringify(personal.result.query.preferenceTags)
  return (
    <section
      className="personal-recommendations"
      aria-label={PREFERENCE_CARD_LABEL}
      aria-busy={loading}
    >
      {loading && !personal?.result ? (
        <p className="personal-recommendation-note" role="status">
          好みに合いそうな場所を探しています。「通常検索」では先に届いた結果をご覧いただけます。
        </p>
      ) : personal?.error ? (
        <p className="notice" role="alert">
          あなた向けのおすすめ：{personal.error} 自動では再検索しません。
        </p>
      ) : !personal?.result &&
        (error || result?.reports?.some((report) => report.state === 'failed')) ? (
        <p className="notice" role="alert">
          通常検索を完了できなかったため、おすすめを取得できませんでした。「通常検索」で出発地や接続状況を確認して、もう一度お試しください。
        </p>
      ) : !preferences.topics.length ? (
        <p className="personal-recommendation-note">
          気になる場所を「行きたい」に保存したり、行った場所に評価を付けると、次の検索からあなた向けのおすすめが育ちます。
        </p>
      ) : personal?.result ? (
        <>
          {changed && (
            <p className="small muted">記録や評価の変更は、次の検索でおすすめに反映します。</p>
          )}
          {!candidates.length &&
            !allHidden &&
            !personal.result.reports?.some((report) => report.state === 'failed') && (
              <p className="personal-recommendation-note">
                {seasonalEmptyMessage(personal.result.query, personal.result.seasonalOmitted) ??
                  '今回は、通常の検索結果や記録済みの場所とは別の候補が見つかりませんでした。'}
              </p>
            )}
          <ComparisonResults
            result={{ ...personal.result, spots: candidates }}
            personal
            allHidden={allHidden}
          />
        </>
      ) : (
        <p className="personal-recommendation-note">
          {departure
            ? '保存した場所や評価は、次の検索からおすすめに反映されます。'
            : '「通常検索」で出発地を選んで検索すると、保存した場所や評価からあなた向けのおすすめも探します。'}
        </p>
      )}
      {departure &&
        preferences.topics.length > 0 &&
        !needsParticipation &&
        (!personal?.result || changed) && (
          <button
            type="button"
            className="button button-primary"
            disabled={loading}
            onClick={onRefresh}
          >
            {departure}からおすすめを探す
          </button>
        )}
      <button className="text-button" onClick={onSearch}>
        通常検索で条件を確認する
      </button>
    </section>
  )
}
