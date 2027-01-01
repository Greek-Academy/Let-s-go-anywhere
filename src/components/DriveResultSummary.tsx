import { useEffect, useState } from 'react'
import { useApp } from '../state/AppState'
import { visibleWebSpots } from '../domain/hiddenSpots'
import { excludePromotedDuplicates } from '../domain/promotedSpots'
import type { PromotedSpot } from '../domain/promotedSpots'
import type { WebSearchResult } from '../domain/webSearch'
import { queryLabel } from '../domain/driveSummary'
import { searchDate } from './WebSpotCard'

export function DriveResultSummary({
  result,
  edited,
  restored,
  disabled,
  excluded,
  promotedCount,
  onRepeat,
}: {
  result: WebSearchResult
  edited: boolean
  restored: boolean
  disabled: boolean
  excluded: PromotedSpot[]
  promotedCount: number
  onRepeat: () => void
}) {
  const { state } = useApp()
  const spots = visibleWebSpots(
    excludePromotedDuplicates(result.spots, excluded),
    state.hiddenWebSpots,
  )
  const count = spots.length + promotedCount
  const [, refresh] = useState(0)
  const expires = Math.min(
    ...spots
      .flatMap((s) => [
        s.googlePhoto?.expiresAt,
        s.googleRating?.expiresAt,
        s.travel?.status === 'calculated' ? s.travel.expiresAt : undefined,
      ])
      .flatMap((v) => (v ? [Date.parse(v)] : [])),
  )
  const expired = expires <= Date.now() || !!result.query.locationSearch
  useEffect(() => {
    if (!Number.isFinite(expires) || expired) return
    const check = () => refresh((n) => n + 1)
    const timer = setTimeout(check, Math.max(1, expires - Date.now() + 1))
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [expires, expired])
  return (
    <div className="drive-query-summary">
      <h2>
        {restored
          ? '前回の候補'
          : edited
            ? '変更前の検索結果'
            : count
              ? '今回のおすすめ'
              : '今回の検索条件'}
        {count > 0 && '（' + count + '件）'}
      </h2>
      <p>{queryLabel(result.query)}</p>
      {restored && (
        <p className="drive-time-notice">{searchDate(result.retrievedAt)}の検索結果です。</p>
      )}
      {expired && count > 0 ? (
        <>
          <p className="drive-time-notice">
            {result.query.locationSearch
              ? '現在地の利用を終了しました。'
              : '表示期限を過ぎた写真・評価・所要時間は表示していません。'}
            新しい情報は再検索で確認できます。
          </p>
          {result.query.drive && (
            <button className="text-button" disabled={disabled} onClick={onRepeat}>
              {result.query.locationSearch ? '出発地を選び直す' : '同じ条件で探し直す'}
            </button>
          )}
        </>
      ) : (
        Number.isFinite(expires) && (
          <p className="drive-time-notice">
            Google Mapsの写真・評価・所要時間は取得から10分間表示されます。
          </p>
        )
      )}
    </div>
  )
}
