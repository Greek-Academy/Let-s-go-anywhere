import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ExternalModal } from '../components/ExternalLinkModal'
import { PromotedSpotImage } from '../components/PromotedSpotResults'
import { EmptyState, Header, InfoRows, PrimaryButton, Tag } from '../components/ui'
import { promotedIsActive } from '../domain/promotedSpots'
import { useJapanDate } from '../hooks/useJapanDate'
import { usePromotedSpots } from '../state/PromotedSpotsState'

export default function PromotedSpotDetail() {
  const { id } = useParams()
  const { spots, loading, error, refresh } = usePromotedSpots()
  const today = useJapanDate()
  const spot = spots.find((spot) => spot.id === id && promotedIsActive(spot, today))
  const navigate = useNavigate()
  const [external, setExternal] = useState(false)
  return (
    <div className="screen event-detail">
      <Header back title="紹介スポット" />
      {loading ? (
        <p className="page-pad" role="status">
          掲載情報を読み込み中…
        </p>
      ) : !spot ? (
        <div className="page-pad">
          <EmptyState
            title={
              error ? '掲載情報を取得できませんでした' : 'このスポットは現在掲載されていません'
            }
            description="掲載を終了したスポットや、掲載期間外の紹介は表示しません。"
            action="見つけるに戻る"
            onAction={() => navigate('/discover')}
          />
          {error && (
            <PrimaryButton variant="secondary" onClick={refresh}>
              再読み込み
            </PrimaryButton>
          )}
        </div>
      ) : (
        <>
          <PromotedSpotImage key={`${spot.id}:${spot.revision}`} spot={spot} />
          <div className="page-pad detail-body">
            {spot.sponsored && <Tag tone="peach">PR</Tag>}
            <h1>{spot.name}</h1>
            <p className="detail-subtitle">{spot.area}</p>
            <p className="body-copy">{spot.summary}</p>
            {spot.image && <p className="small muted">画像：{spot.imageCredit}</p>}
            <InfoRows
              rows={[
                ['所在地', spot.address],
                [
                  '掲載期間',
                  `${spot.startsOn || '開始日の指定なし'} 〜 ${spot.endsOn || '終了日の指定なし'}`,
                ],
                [
                  '情報更新日',
                  new Date(spot.updatedAt).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' }),
                ],
                ['車での所要時間・駐車場', '未確認'],
              ]}
            />
            <p className="notice">
              運営が登録した紹介情報です。営業時間・料金・アクセスは、訪問前に公式サイトで確認してください。
            </p>
            <PrimaryButton onClick={() => setExternal(true)}>公式サイトを確認</PrimaryButton>
          </div>
          {external && (
            <ExternalModal
              title={spot.name}
              request={{ type: 'personal', url: spot.officialUrl }}
              onClose={() => setExternal(false)}
            />
          )}
        </>
      )}
    </div>
  )
}
