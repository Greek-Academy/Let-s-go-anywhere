import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useApp, type AppState } from './AppState'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'
import { filterSavedMapPlaces, savedMapPlaces } from '../domain/savedMap'
import { locationQueryFor, uniqueLocation } from '../domain/automaticLocation'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import { isNativeApp } from '../platform/runtime'
import { searchSavedLocation } from './savedLocationSearch'
import { useNeedsParticipation } from './participation'

const batchLimit = 5
const Progress = createContext({ count: 0, remaining: 0, more: () => {} })
export const useLocationProgress = () => useContext(Progress)
const supported =
  publicSearchOrigin ||
  (import.meta.env.DEV && !isNativeApp && ['localhost', '127.0.0.1'].includes(location.hostname))

function missing(state: AppState) {
  const known = new Set(state.placeLocations.map((b) => b.recordKey))
  const spots = [
    ...state.savedWebSpots,
    ...state.visitedPlaces.flatMap((v) => (v.kind === 'web' ? [v.spot] : [])),
  ]
  const queries = new Map<string, { name: string; area: string }>()
  for (const spot of spots) {
    const key = 'web_' + spot.id
    if (known.has(key)) continue
    const query = locationQueryFor(spot)
    if (query) queries.set(key, query)
  }
  return queries
}

export function AutoLocations({ children }: { children: React.ReactNode }) {
  const app = useApp()
  const sync = usePersonalSync()
  const account = sync?.enabled ? sync.controller : null
  const onMap = useLocation().pathname === '/map'
  const needsParticipation = useNeedsParticipation()
  const enabled = Boolean(
    supported && !app.memoryOnly && !app.storageProtected && !needsParticipation,
  )
  const [count, setCount] = useState(0)
  const [remaining, setRemaining] = useState(0)
  const latest = useRef(app)
  latest.current = app
  const schedule = useRef<(more?: boolean) => void>(() => {})
  const showMap = useRef(onMap)
  showMap.current = onMap
  useEffect(() => {
    setCount(0)
    setRemaining(0)
    if (!enabled) return
    const controller = new AbortController()
    const attempted = new Set<string>()
    const pending = new Map<string, 'save' | 'map'>()
    let previous = missing(latest.current.state)
    let lastFilter = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    let busy = false
    let nextAt = 0
    const pump = async () => {
      timer = undefined
      const key = pending.keys().next().value
      if (!key || controller.signal.aborted) return
      pending.delete(key)
      const query = missing(latest.current.state).get(key)
      busy = true
      if (query) {
        attempted.add(key)
        try {
          const write = latest.current.update
          const result = await searchSavedLocation(
            query,
            AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
            true,
          )
          const location = uniqueLocation(query, result)
          if (location && !controller.signal.aborted) {
            write((s) => {
              // A manual correction, unsave or account switch always wins.
              const current = missing(s).get(key)
              if (!current || current.name !== query.name || current.area !== query.area) return s
              return {
                ...s,
                placeLocations: [...s.placeLocations, { recordKey: key, location }],
                savedMap: { ...s.savedMap, positioned: false },
              }
            })
          }
        } catch {
          // Keep the save intact. The map offers manual lookup even when offline.
        }
        nextAt = Date.now() + 1200
      }
      busy = false
      if (!controller.signal.aborted) start()
    }
    function start() {
      setCount(pending.size + Number(busy))
      if (!busy && !timer && pending.size)
        timer = setTimeout(() => void pump(), Math.max(150, nextAt - Date.now()))
    }
    // Only a new save or opening the map triggers work. No polling, GPS, social
    // post text, profile, notes, user ratings or automatic retries.
    schedule.current = (more = false) => {
      const state = latest.current.state
      const current = missing(state)
      // Drop an old attempt only after the underlying record disappears. Resaving
      // can then reuse the server cache, but a normal rerender never retries it.
      const present = new Set([...current.keys(), ...state.placeLocations.map((b) => b.recordKey)])
      for (const key of attempted) if (!present.has(key)) attempted.delete(key)
      const filter = showMap.current
        ? JSON.stringify([state.savedMap.filter, state.savedMap.ratings])
        : ''
      const opening = filter && (filter !== lastFilter || more)
      lastFilter = filter
      const visible = filter
        ? new Set(
            filterSavedMapPlaces(savedMapPlaces(state, []), state.savedMap).flatMap(
              (place) => place.recordKeys,
            ),
          )
        : new Set<string>()
      for (const [key, source] of pending)
        if (!current.has(key) || (source === 'map' && !visible.has(key))) pending.delete(key)
      let deferred = 0
      for (const key of current.keys()) {
        if (attempted.has(key) || pending.has(key)) continue
        // An incoming Firebase snapshot isn't a save made on this device.
        const localSave =
          !previous.has(key) &&
          (!account ||
            account.cache.pending.some(
              (change) => change.value?.type === 'web' && 'web_' + change.value.id === key,
            ))
        if (localSave && pending.size < batchLimit) pending.set(key, 'save')
        else if (visible.has(key)) {
          if (opening && pending.size < batchLimit) pending.set(key, 'map')
          else deferred++
        }
      }
      setRemaining(deferred)
      previous = current
      start()
    }
    schedule.current()
    return () => {
      schedule.current = () => {}
      controller.abort()
      clearTimeout(timer)
    }
  }, [account, enabled])
  useEffect(
    () => schedule.current(),
    [
      app.state.savedWebSpots,
      app.state.visitedPlaces,
      app.state.placeLocations,
      app.state.savedMap.filter,
      app.state.savedMap.ratings,
      onMap,
    ],
  )
  return (
    <Progress.Provider value={{ count, remaining, more: () => schedule.current(true) }}>
      {children}
    </Progress.Provider>
  )
}
