import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { onIdTokenChanged } from 'firebase/auth'
import { AppStateContext, useApp } from '../../state/AppState'
import type { AppState, StateContext } from '../../state/AppState'
import { restoreLocation } from '../../domain/savedMap'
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
  // A persistent Undo belongs to the account and storage mode that created it.
  // Login and enabling sync are separate transitions. Never replay a command across either.
  const uid = auth.currentUser?.uid
  const previousScope = useRef({ uid, controller, enabled })
  useLayoutEffect(() => {
    const old = previousScope.current
    if (old.uid === uid && old.controller === controller && old.enabled === enabled) return
    previousScope.current = { uid, controller, enabled }
    if (device.messageAction) device.toast('')
  }, [uid, controller, enabled, device.messageAction, device.toast])
  const sameScope = () =>
    auth.currentUser?.uid === uid &&
    current.current === controller &&
    enabled === Boolean(controller?.enabled && auth.currentUser?.emailVerified)
  const latest = useRef(device)
  latest.current = device
  const apply = (fn: (s: AppState) => AppState, durable: boolean) => {
    // A stale account callback must never fall back to writing to the guest key.
    const local = latest.current
    const sync = controller
    if (!enabled || !sync || !sameScope()) return Promise.resolve(false)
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
          if (!sameScope() || device.storageProtected || controller?.readOnly) return
          const saved = view.savedEvents.includes(id)
          const binding = view.placeLocations.find((b) => b.recordKey === 'outing_' + id)
          void apply(
            (s) => ({
              ...s,
              savedEvents: saved ? s.savedEvents.filter((v) => v !== id) : [...s.savedEvents, id],
            }),
            false,
          )
          if (!saved) return device.toast('行きたいに保存しました')
          device.toast('行きたいから外しました', {
            label: '元に戻す',
            run: async () => {
              const ok = await apply(
                (s) =>
                  s.savedEvents.includes(id)
                    ? s
                    : restoreLocation({ ...s, savedEvents: [...s.savedEvents, id] }, binding),
                true,
              )
              if (sameScope())
                device.toast(
                  ok
                    ? '行きたいに戻しました'
                    : '保存できませんでした。同期の状態を確認してください。',
                )
            },
          })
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
  // Check the live auth state too, including the interval before React handles a user change.
  const action = account.messageAction
  const guarded = action
    ? {
        ...account,
        messageAction: {
          ...action,
          run: () => {
            if (!sameScope() || account.storageProtected || controller?.readOnly)
              return device.toast('')
            action.run()
          },
        },
      }
    : account
  return (
    <Context.Provider value={{ controller, enabled, email, guest: device.state }}>
      <AppStateContext.Provider value={guarded}>{children}</AppStateContext.Provider>
    </Context.Provider>
  )
}
