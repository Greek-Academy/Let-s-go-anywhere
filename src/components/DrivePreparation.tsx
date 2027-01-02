import { CarFront, ClipboardCheck, Pencil } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { WebSearchResult } from '../domain/webSearch'
import { useCarDeparture } from '../hooks/useCarDeparture'
import { useApp } from '../state/AppState'
import { PrimaryButton } from './ui'
import './drivePreparation.css'

export function DrivePreparation({
  destination,
  query,
  outingId,
  spotId,
  goal,
}: {
  destination: string
  query?: WebSearchResult['query']
  outingId?: string
  spotId?: string
  goal?: string
}) {
  const cars = useCarDeparture(destination, query)
  const { update } = useApp()
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <section className="drive-preparation" aria-label="お出かけの準備">
      {!spotId && (
        <PrimaryButton icon={CarFront} variant="secondary" onClick={cars.open}>
          {cars.label}
        </PrimaryButton>
      )}
      <section className="drive-check">
        <h3>運転に不安があるときは（任意）</h3>
        <p className="body-copy">
          駐車や高速道路など、気になる場面と運転の知識を振り返れます。運転技能や安全性の判定は行いません。
        </p>
        <PrimaryButton
          icon={ClipboardCheck}
          variant="secondary"
          onClick={() => {
            update((s) => ({ ...s, memo: { ...s.memo, goal: goal || destination } }))
            navigate('/check', {
              state: {
                outingId,
                tab: location.state?.tab || 'discover',
                returnTitle: destination,
                returnIndex: window.history.state?.idx,
              },
            })
          }}
        >
          運転の不安・知識をチェック
        </PrimaryButton>
      </section>
      {!outingId && (
        <button
          className="text-button drive-note"
          onClick={() =>
            navigate('/profile/notes', { state: { returnTitle: destination, spotId } })
          }
        >
          <Pencil size={16} /> あとで確認することをメモ
        </button>
      )}
    </section>
  )
}
