import { CalendarDays, ExternalLink } from 'lucide-react'
import { useJapanDate } from '../hooks/useJapanDate'
import { seasonStatus, seasonWindow } from '../domain/seasonalSearch'
import type { WebSpot } from '../domain/webSearch'

export function WebSpotSeason({ spot, compact = false }: { spot: WebSpot; compact?: boolean }) {
  const today = useJapanDate()
  const season = spot.season
  if (!season) return null
  const status = seasonStatus(season, today)
  const window = seasonWindow(season.period, season.checkedAt)
  const label = window.basis === 'typical' ? '例年の見頃の目安' : '出典に記載された見頃'
  if (compact)
    return (
      <p className="spot-season-summary">
        <CalendarDays size={14} aria-hidden="true" />
        <span>
          {season.topic} · {label}
          <br />
          {season.period}
        </span>
      </p>
    )
  return (
    <section className="spot-season" aria-label="シーズンの期間">
      <div className="spot-season-heading">
        <CalendarDays size={20} aria-hidden="true" />
        <h2>{season.topic}のシーズン</h2>
      </div>
      <p className="spot-season-label">{label}</p>
      <p className="spot-season-period">{season.period}</p>
      {season.current && (
        <p className="small">
          出典の状況（{season.current.asOf}時点）：{season.current.evidence}
        </p>
      )}
      <p className="small">
        {status === 'before'
          ? '現在は記載されたシーズンの開始前です。'
          : status === 'after'
            ? '記載されたシーズンは終了しています。'
            : status === 'unknown'
              ? '現在のシーズン状況は確認できません。'
              : season.current?.asOf === today
                ? '情報日時点で見頃と報告されています。最新の状況は出典で確認してください。'
                : window.basis === 'typical'
                  ? '現在は例年の見頃の範囲内です。今年の状況は出典で確認してください。'
                  : '現在は出典に記載された期間内です。実際の見頃は天候などで変わります。'}
      </p>
      <p className="small muted">
        検索情報をAIが整理しています。取得日：{season.checkedAt}
        。訪問前に最新の状況をご確認ください。
      </p>
      <a className="text-button" href={season.sourceUrl} target="_blank" rel="noopener noreferrer">
        <ExternalLink size={14} aria-hidden="true" />
        見頃の出典を確認
      </a>
    </section>
  )
}
