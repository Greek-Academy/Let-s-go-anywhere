import { useSyncExternalStore } from 'react'
import { publicSearchOrigin } from '../domain/publicSearchConfig'

// Only the participation flag is exposed to the UI. Credentials stay in the auth module.
let joined = false
export const searchSessionEvent = 'driveplus-search-session-change'
export function setParticipation(value: boolean) {
  joined = value
  window.dispatchEvent(new Event(searchSessionEvent))
}
function subscribe(onChange: () => void) {
  window.addEventListener(searchSessionEvent, onChange)
  return () => window.removeEventListener(searchSessionEvent, onChange)
}
export function useNeedsParticipation() {
  return useSyncExternalStore(subscribe, () => Boolean(publicSearchOrigin) && !joined)
}
