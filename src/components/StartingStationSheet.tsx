import { useState } from 'react'
import { TrainFront } from 'lucide-react'
import { useApp } from '../state/AppState'
import { railStation } from '../domain/railStations'
import { BottomSheet, PrimaryButton } from './ui'
import { StationPicker } from './StationPicker'

export function StartingStationSheet({
  onSearch,
  onClose,
}: {
  onSearch: (stationId: string) => void
  onClose: () => void
}) {
  const { state } = useApp()
  const [stationId, setStationId] = useState(
    state.discover.stationId ?? state.profile.stationId ?? null,
  )
  const station = railStation(stationId)
  return (
    <BottomSheet title="駅を出発地にする" onClose={onClose}>
      <p className="body-copy">
        現在地は使いません。選んだ駅をこの端末に記憶し、次回も出発地として表示します。
      </p>
      <StationPicker label="出発する駅" value={stationId} onChange={setStationId} />
      <PrimaryButton
        icon={TrainFront}
        disabled={!station}
        onClick={() => station && onSearch(station.id)}
      >
        この駅から探す
      </PrimaryButton>
    </BottomSheet>
  )
}
