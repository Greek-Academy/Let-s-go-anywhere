import { useDiscoveryLocation } from '../state/DiscoveryLocationState'
import { useEffect, useState } from 'react'
import type { DiscoveryRegion } from '../data/regions'
import { railStation, stationLabel } from '../domain/railStations'
import { StationPicker } from './StationPicker'
import { BottomSheet, Choice, PrimaryButton } from './ui'

export function DiscoveryRegionSheet({
  value,
  preferStation = false,
  onRouteLocation,
  stationId,
  originId,
  onSave,
  onClose,
}: {
  value: DiscoveryRegion
  preferStation?: boolean
  onRouteLocation?: () => void
  stationId?: string | null
  originId?: string | null
  onSave: (region: 'origin' | 'station' | 'all', stationId: string | null) => void
  onClose: () => void
}) {
  const gps = useDiscoveryLocation()
  useEffect(() => () => gps.cancel(), [gps.cancel])
  const origin = railStation(originId)
  const [mode, setMode] = useState<'origin' | 'station' | 'location'>(
    preferStation
      ? 'station'
      : gps.enabled || (!origin && !stationId)
        ? 'location'
        : value === 'origin' && origin
          ? 'origin'
          : 'station',
  )
  const [chosen, setChosen] = useState<string | null>(railStation(stationId)?.id ?? null)
  return (
    <BottomSheet title="出発地を選ぶ・変更する" onClose={onClose}>
      <p className="body-copy">
        現在地をドライブの出発地にできます。位置情報を使わない場合は、駅を出発地に指定できます。
      </p>
      <div className="region-choices">
        {origin && (
          <Choice
            title="保存した駅から出発"
            description={stationLabel(origin)}
            selected={mode === 'origin'}
            onClick={() => {
              gps.cancel()
              setMode('origin')
            }}
          />
        )}
        <Choice
          title="駅を出発地にする"
          description="駅名を入力して選ぶ"
          selected={mode === 'station'}
          onClick={() => {
            gps.cancel()
            setMode('station')
          }}
        />
        <Choice
          title="現在地から出発"
          description="位置情報を取得して探す"
          selected={mode === 'location'}
          onClick={() => setMode('location')}
        />
        {mode === 'location' && (
          <div className="notice discovery-location-notice">
            <p>
              許可したときだけ一度取得します。位置は約100m単位に丸め、
              {onRouteLocation
                ? '経路や休憩候補を調べるときに目的地と一緒にGoogle Mapsへ送ります。'
                : 'ホームの検索ボタンを押したときに接続先のAI（OpenAI・Anthropic、またはGoogleのGemini）へ、経路計算が有効な場合はGoogle Mapsへ送ります。Brave検索を利用する場合は、近くの駅・地域名と検索条件をBraveへ送ります。'}
            </p>
            <p className="small muted">
              座標は端末や検索結果の保管先に保存しません。取得から10分間は車探しにも利用します。地図を開くと、地図の配信元に表示する区画が伝わります。一時的なタブ・アプリの切り替えでは検索を続け、再読み込みや終了で位置を破棄します。送信先での扱いは各社のデータポリシーに従います。
            </p>
            {((value === 'origin' && origin) || (value === 'station' && stationId)) && (
              <p className="small">
                現在地は今回だけ使います。次に開いたときは、前の出発駅を表示します。
              </p>
            )}
            {gps.error && (
              <p className="field-error" role="alert">
                {gps.error}
              </p>
            )}
          </div>
        )}
        {mode === 'station' && (
          <StationPicker label="出発する駅" value={chosen} onChange={setChosen} />
        )}
      </div>
      <p className="small muted">
        {onRouteLocation
          ? 'この場所までの経路・休憩候補・車探しの出発地を設定します。「見つける」の出発地にも反映します。自動では検索しません。'
          : 'この操作では出発地だけを設定します。行き先はホームの検索ボタンから探せます。'}
      </p>
      {mode === 'location' ? (
        <PrimaryButton
          disabled={gps.loading}
          onClick={async () => {
            if (await gps.locate()) {
              onRouteLocation?.()
              onClose()
            }
          }}
        >
          {gps.loading ? '現在地を取得中…' : '現在地を取得して設定'}
        </PrimaryButton>
      ) : (
        <PrimaryButton
          disabled={mode === 'origin' ? !origin : !railStation(chosen)}
          onClick={() => {
            gps.reset()
            onSave(mode, mode === 'station' ? chosen : null)
            onClose()
          }}
        >
          この駅を出発地にする
        </PrimaryButton>
      )}
      {value === 'station' && stationId && (
        <button
          className="text-button centered"
          onClick={() => {
            gps.reset()
            onSave('all', null)
            onClose()
          }}
        >
          前回の出発駅を消す
        </button>
      )}
    </BottomSheet>
  )
}
