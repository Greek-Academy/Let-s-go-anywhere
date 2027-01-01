import { Check, MapPinCheck } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../state/AppState'
import { addVisitedPlace, MAX_VISITED_PLACES, sameDestination } from '../domain/visitedPlaces'
import type { VisitDestination } from '../domain/visitedPlaces'
import { PrimaryButton } from './ui'
import { VisitRating } from './VisitRating'

export function VisitButton({ destination }: { destination: VisitDestination }) {
  const { state, update, toast, storageProtected } = useApp()
  const navigate = useNavigate()
  const visited = state.visitedPlaces.find((place) => sameDestination(place, destination))
  return (
    <>
      <PrimaryButton
        icon={visited ? Check : MapPinCheck}
        variant={destination.kind === 'web' ? 'ghost' : 'secondary'}
        className="visit-place-button"
        disabled={!visited && storageProtected}
        onClick={() => {
          if (visited) {
            navigate('/visited')
            return
          }
          if (storageProtected) return
          if (state.visitedPlaces.length >= MAX_VISITED_PLACES) {
            toast(`行ったところは${MAX_VISITED_PLACES}件までです。不要な記録を削除してください。`)
            return
          }
          const recordedAt = new Date().toISOString()
          update((s) => ({
            ...s,
            visitedPlaces: addVisitedPlace(
              s.visitedPlaces,
              destination,
              recordedAt,
              s.savedWebSpots,
            ),
          }))
          toast('行ったところに追加しました')
        }}
      >
        {visited ? '行ったところに追加済み・一覧を見る' : '行ったところに追加'}
      </PrimaryButton>
      {visited && <VisitRating place={visited} />}
    </>
  )
}
