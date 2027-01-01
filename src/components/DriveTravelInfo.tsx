import { Clock3 } from 'lucide-react'
import type { DriveTravel } from '../domain/driveSearch'
import { travelTimeLabel } from '../domain/driveSearch'

export function DriveTravelInfo({
  travel,
  compact = false,
  showAttribution = true,
  origin,
}: {
  travel?: DriveTravel
  compact?: boolean
  showAttribution?: boolean
  origin?: string
}) {
  const current =
    travel && travel.status !== 'unconfirmed' && Date.parse(travel.expiresAt) > Date.now()
      ? travel
      : null
  if (compact)
    return (
      <div className="drive-travel-info drive-travel-compact">
        <p>
          <Clock3 size={16} aria-hidden="true" />
          <span>
            {current
              ? `車で片道 約${travelTimeLabel(current.durationSeconds)}`
              : '車での所要時間は未確認'}
          </span>
        </p>
        {current?.status === 'calculated' && showAttribution && (
          <span className="drive-maps-attribution" translate="no">
            Google Maps
          </span>
        )}
        {current?.status === 'sample' && (
          <span className="small muted">操作確認用の架空の時間</span>
        )}
      </div>
    )
  return (
    <div className="drive-travel-info">
      <p>
        <Clock3 size={16} aria-hidden="true" />
        <strong>
          {current
            ? `車で片道 約${travelTimeLabel(current.durationSeconds)}`
            : travel?.status === 'calculated'
              ? '所要時間の表示期間が終了しました'
              : '車での所要時間は未確認'}
        </strong>
      </p>
      {current ? (
        <>
          <p className="small">
            {origin && origin + '発 · '}
            {current.status === 'sample' ? (
              '操作確認用の架空の時間'
            ) : (
              <span className="drive-maps-attribution" translate="no">
                Google Maps
              </span>
            )}{' '}
            · 約{Math.round(current.distanceMeters / 1000)}km
            {current.status === 'calculated' &&
              ' · ' +
                new Date(current.checkedAt).toLocaleTimeString('ja-JP', {
                  timeZone: 'Asia/Tokyo',
                  hour: '2-digit',
                  minute: '2-digit',
                }) +
                '取得'}
          </p>
          <p className="small muted">
            {current.status === 'calculated'
              ? '渋滞や休憩を含まない目安です。'
              : '実際の移動時間ではありません。'}
          </p>
        </>
      ) : (
        <p className="small muted">
          {travel?.status === 'unconfirmed'
            ? '検索時に経路を取得できませんでした。'
            : '出発前に、現在の経路と所要時間をご確認ください。'}
        </p>
      )}
    </div>
  )
}

export function TravelInformation() {
  return (
    <details className="travel-information small muted">
      <summary>所要時間・評価の情報について</summary>
      <p>Google Mapsの所要時間・写真・評価は取得から10分間だけ表示し、リストには保存しません。</p>
      <p>
        概略の出発地と候補名・地域から計算しています。経路計算や評価・写真の表示にはGoogle
        Mapsの利用規約とプライバシーポリシーが適用されます。候補の名前と地域をGoogleに送り、評価と写真を取得します。写真の読み込み時には配信元へ接続します。
      </p>
      <p>
        湖や山など住所がない場所の確認には、スポットの位置と
        <a href="https://maps.gsi.go.jp/" target="_blank" rel="noopener noreferrer">
          国土地理院の情報
        </a>
        を加工して利用する場合があります。送るのはスポットの位置で、ご自身の現在地ではありません。
      </p>
      <p>
        <a
          href="https://maps.google.com/help/terms_maps/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Google Mapsの利用規約
        </a>
        {' · '}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">
          プライバシーポリシー
        </a>
      </p>
    </details>
  )
}
