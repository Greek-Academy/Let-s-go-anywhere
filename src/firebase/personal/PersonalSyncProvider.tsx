import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { onIdTokenChanged } from 'firebase/auth'
import { AppStateContext, useApp } from '../../state/AppState'
import type { AppState, StateContext } from '../../state/AppState'
import { firebasePilot } from '../config'
import { getFirebaseClient } from '../client'
import { PersonalSyncController } from './controller'
import { projectState, valuesFromState, equal } from './model'

interface SyncContext {
  controller: PersonalSyncController | null
  email: string
  enabled: boolean
  guest: AppState
}
const Context = createContext<SyncContext | null>(null)
export function usePersonalSync() {
  return useContext(Context)
}
export function PersonalSyncProvider({ children }: { children: ReactNode }) {
  const device = useApp()
  if (!firebasePilot || device.memoryOnly) return children
  return <Connected device={device}>{children}</Connected>
}
function Connected({ device, children }: { device: StateContext; children: ReactNode }) {
  const [controller, setController] = useState<PersonalSyncController | null>(null)
  const [, render] = useState(0)
  const [email, setEmail] = useState('')
  const current = useRef<PersonalSyncController | null>(null)
  const [{ auth, db }] = useState(getFirebaseClient)
  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, (user) => {
      if (current.current?.uid === user?.uid && user?.emailVerified) return
      current.current?.dispose()
      current.current = null
      setController(null)
      setEmail(user?.email ?? '')
      if (!user?.emailVerified) return
      const sync = new PersonalSyncController(
        db,
        user.uid,
        () => auth.currentUser?.uid === user.uid && auth.currentUser.emailVerified,
        () => render((n) => n + 1),
      )
      current.current = sync
      setController(sync)
      void sync.load()
    })
    return () => {
      unsubscribe()
      current.current?.dispose()
      current.current = null
    }
  }, [auth, db])
  const enabled =
    !!controller?.enabled &&
    auth.currentUser?.uid === controller.uid &&
    !!auth.currentUser?.emailVerified
  const view = enabled ? projectState(device.state, controller!.cache) : device.state
  const latest = useRef({ device, view, controller, enabled })
  latest.current = { device, view, controller, enabled }
  const apply = (fn: (s: AppState) => AppState, durable: boolean) => {
    const { device: local, controller: sync, enabled: active } = latest.current
    if (!active || !sync || auth.currentUser?.uid !== sync.uid) {
      if (durable) return local.updateAndSave(fn)
      local.update(fn)
      return Promise.resolve(true)
    }
    const before = projectState(local.state, sync.cache)
    let next: AppState
    try {
      next = fn(before)
    } catch {
      return Promise.resolve(false)
    }
    let saved: Promise<boolean>
    try {
      saved = sync.change(valuesFromState(before), valuesFromState(next))
    } catch {
      local.toast('同期するデータを確認できません。変更を保存しませんでした。')
      return Promise.resolve(false)
    }
    // Account data never enters the legacy guest key. Non-synced preferences still work locally.
    const guest = {
      ...next,
      savedEvents: local.state.savedEvents,
      savedWebSpots: local.state.savedWebSpots,
      visitedPlaces: local.state.visitedPlaces,
      placeLocations: [
        ...local.state.placeLocations.filter((b) => !b.recordKey.startsWith('link_')),
        ...next.placeLocations.filter((b) => b.recordKey.startsWith('link_')),
      ],
    }
    if (!equal(guest, local.state)) {
      if (durable)
        return Promise.all([saved, local.updateAndSave(() => guest)]).then((r) => r.every(Boolean))
      local.update(() => guest)
    }
    return saved
  }
  const account: StateContext = enabled
    ? {
        ...device,
        state: view,
        storageProtected: device.storageProtected || !!controller?.readOnly,
        update: (fn) => {
          void apply(fn, false)
        },
        updateAndSave: (fn) => apply(fn, true),
        toggleEvent: (id) => {
          void apply(
            (s) => ({
              ...s,
              savedEvents: s.savedEvents.includes(id)
                ? s.savedEvents.filter((v) => v !== id)
                : [...s.savedEvents, id],
            }),
            false,
          )
          device.toast('保存状態を変更しました。同期状況は「個人データの同期」で確認できます。')
        },
        reset: async () => {
          try {
            await controller!.clearDeviceCache()
          } catch (e) {
            device.toast((e as Error).message)
            return false
          }
          return device.reset()
        },
      }
    : device
  return (
    <Context.Provider value={{ controller, enabled, email, guest: device.state }}>
      <AppStateContext.Provider value={account}>{children}</AppStateContext.Provider>
    </Context.Provider>
  )
}
