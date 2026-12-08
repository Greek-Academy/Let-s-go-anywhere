import { CalendarCheck, ExternalLink } from 'lucide-react'
import type { WebSpot } from '../domain/webSearch'

export function WebSpotReservation({ spot }: { spot: WebSpot }) {
  const reservation = spot.reservation
  return (
    <section className="spot-reservation" aria-label="予約について">
      <div className="spot-reservation-heading">
        <CalendarCheck size={20} aria-hidden="true" />
        <h2>
          {reservation
            ? reservation.requirement === 'conditional'
              ? '予約が必要（条件あり）'
              : '予約が必要'
            : '予約の要否は未確認'}
        </h2>
      </div>
      {reservation ? (
        <>
          <p className="small muted">
            {spot.mode === 'sample' ? '架空の出典の記載（サンプル）' : '出典の記載'}
          </p>
          <blockquote>{reservation.evidence}</blockquote>
          <p className="small muted">
            検索情報をAIが整理しています。取得日：{reservation.checkedAt}
            。予約の対象・日時・最新の条件を出典で確認してください。
          </p>
          <a
            className="text-button"
            href={reservation.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            <ExternalLink size={14} aria-hidden="true" />
            予約条件の出典を確認
          </a>
        </>
      ) : (
        <p className="small muted">訪問前に施設の公式情報で予約の要否をご確認ください。</p>
      )}
    </section>
  )
}
