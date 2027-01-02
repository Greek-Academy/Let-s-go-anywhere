import { CarFront, Pencil } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { WebSearchResult } from '../domain/webSearch'
import { useCarDeparture } from '../hooks/useCarDeparture'
import { PrimaryButton } from './ui'
import './drivePreparation.css'

export function DrivePreparation({
  destination,
  query,
  outingId,
  spotId,
}: {
  destination: string
  query?: WebSearchResult['query']
  outingId?: string
  spotId?: string
}) {
  const cars = useCarDeparture(destination, query)
  const navigate = useNavigate()
  return (
    <section className="drive-preparation" aria-label="お出かけの準備">
      {!spotId && (
        <PrimaryButton icon={CarFront} variant="secondary" onClick={cars.open}>
          {cars.label}
        </PrimaryButton>
      )}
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
