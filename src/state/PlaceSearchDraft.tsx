import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'

type Lookup = { entry: string; purpose: 'visited' | 'saved'; name: string }
type DraftContext = {
  draft: Lookup | null
  pause: (purpose: Lookup['purpose'], name: string) => void
  clear: () => void
}
const Context = createContext<DraftContext | null>(null)

// Only retain an in-progress lookup for the round trip to participation.
// Browser history gets a navigation key, never the name or any credentials.
export function PlaceSearchDraftProvider({ children }: { children: ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const email = usePersonalSync()?.email
  const [pending, setPending] = useState<(Lookup & { account?: string }) | null>(null)
  const entry = location.pathname === '/search/access' ? location.state?.lookupEntry : location.key
  const draft =
    pending && pending.entry === entry && (!pending.account || pending.account === email)
      ? pending
      : null
  useEffect(() => {
    if (!draft) setPending(null)
    else if (email && !draft.account) setPending({ ...draft, account: email })
  }, [draft, email])
  return (
    <Context.Provider
      value={{
        draft,
        pause(purpose, name) {
          setPending({ entry: location.key, purpose, name, account: email })
          navigate('/search/access', { state: { lookupEntry: location.key } })
        },
        clear: () => setPending(null),
      }}
    >
      {children}
    </Context.Provider>
  )
}
export function usePlaceSearchDraft() {
  const value = useContext(Context)
  if (!value) throw new Error('Missing place search draft context')
  return value
}
