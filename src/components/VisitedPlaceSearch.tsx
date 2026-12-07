import { PlaceSearch } from './PlaceSearch'

export function VisitedPlaceSearch({ onClose }: { onClose: () => void }) {
  return <PlaceSearch purpose="visited" onClose={onClose} />
}
