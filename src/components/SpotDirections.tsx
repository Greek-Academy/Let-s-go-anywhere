import { useState } from 'react'
import { Map } from 'lucide-react'
import { resolveDiscoveryRegion } from '../domain/discoveryRegion'
import { useApp } from '../state/AppState'
import { useDiscoveryLocation } from '../state/DiscoveryLocationState'
import type { WebSearchResult, WebSpot } from '../domain/webSearch'
import { ExternalModal } from './ExternalLinkModal'
import { PrimaryButton } from './ui'

/** Directions always need a second action, even if a station was already chosen. */
export function SpotDirections({
  spot,
  query,
  compact = false,
}: {
  spot: WebSpot
  query?: Pick<WebSearchResult['query'], 'stationId'> | null
  compact?: boolean
}) {
  const { state } = useApp()
  const gps = useDiscoveryLocation()
  const [open, setOpen] = useState(false)
  if (spot.mode === 'sample') return null
  const stationId =
    query !== undefined
      ? query?.stationId
      : gps.enabled
        ? undefined
        : resolveDiscoveryRegion(
            state.discover.region,
            state.profile.stationId,
            state.discover.stationId,
          )?.id
  const name = spot.event?.venue ?? spot.name
  return (
    <>
      <PrimaryButton
        icon={Map}
        variant={compact ? 'ghost' : 'secondary'}
        className="spot-directions"
        onClick={() => setOpen(true)}
      >
        {compact ? '経路を調べる' : 'Google マップでルートを見る'}
      </PrimaryButton>
      {open && (
        <ExternalModal
          title="アプリの外で車の経路を調べます"
          request={{ type: 'directions', name, area: spot.area, stationId, mode: spot.mode }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
