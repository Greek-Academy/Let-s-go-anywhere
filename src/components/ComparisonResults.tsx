import { HiddenSpotsEmpty } from './HiddenSpotsEmpty'
import { seasonalEmptyMessage } from '../domain/seasonalSearch'
import type { ReactNode } from 'react'
import type { WebSearchResult } from '../domain/webSearch'
import { providerNames } from '../domain/recommendations'
import { WebSpotCard } from './WebSpotCard'
import { EmptyState } from './ui'
import { GoogleSearchAttribution } from './GoogleSearchAttribution'
import { preferenceGroup, preferenceGroups } from '../domain/preferenceBalance'

export function ComparisonResults({
  result,
  personal = false,
  leadingCards,
  allHidden = false,
}: {
  result: WebSearchResult
  personal?: boolean
  leadingCards?: ReactNode
  allHidden?: boolean
}) {
  const seasonalEmpty = seasonalEmptyMessage(result.query, result.seasonalOmitted)
  const searchFailed = result.reports?.some((report) => report.state === 'failed')
  return (
    <div className="comparison-results">
      {allHidden && !leadingCards ? (
        <HiddenSpotsEmpty />
      ) : personal ? (
        <>
          {preferenceGroups.map(({ key, label }) => {
            const spots = result.spots.filter((spot) => preferenceGroup(spot) === key)
            return (
              <section className="personal-recommendation-group" key={key} aria-label={label}>
                <h3>{label}</h3>
                {spots.length ? (
                  <div className="event-list">
                    {spots.map((spot) => (
                      <WebSpotCard key={spot.id} spot={spot} personal />
                    ))}
                  </div>
                ) : (
                  <p className="personal-recommendation-note">
                    今回は、好みや条件に合う新しい{label}の候補が見つかりませんでした。
                  </p>
                )}
              </section>
            )
          })}
        </>
      ) : result.spots.length || leadingCards ? (
        <div className="event-list">
          {leadingCards}
          {result.spots.map((spot) => (
            <WebSpotCard key={spot.id} spot={spot} personal={personal} />
          ))}
        </div>
      ) : (
        <EmptyState
          title={
            searchFailed
              ? '検索を完了できませんでした'
              : (seasonalEmpty ?? 'この条件の候補はありません')
          }
          description={
            searchFailed
              ? '少し時間をおいて、上の検索ボタンからもう一度お試しください。'
              : seasonalEmpty
                ? 'シーズン外、または期間を確認できない候補は表示していません。別の楽しみ方でも探せます。'
                : result.query.drive?.duration === '1時間以内'
                  ? '片道の時間を変えると、同じ出発地と趣味でほかの候補を探せます。'
                  : '希望の言葉や出発地を変えて探せます。'
          }
        />
      )}
      {result.searchAttribution && <GoogleSearchAttribution html={result.searchAttribution.html} />}
      {!!result.duplicates && (
        <p className="small muted">重なった提案{result.duplicates}件をまとめました。</p>
      )}
      {result.query.purpose === 'events' && (
        <p className="notice">
          開催日・会場を出典からAIが整理した候補です。開催の変更や中止、予約の要否は、訪問前に主催者の情報で確認してください。件数を増やすための自動再検索はしません。
        </p>
      )}
      {result.reports
        ?.filter((r) => r.state === 'failed')
        .map((r) => (
          <p className="notice" role="alert" key={r.provider}>
            {providerNames[r.provider]}：{r.error} 自動では再検索しません。
          </p>
        ))}
    </div>
  )
}
