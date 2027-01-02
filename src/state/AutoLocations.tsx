import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useApp, type AppState } from './AppState'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'
import { locationQueryFor, uniqueLocation } from '../domain/automaticLocation'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import { isNativeApp } from '../platform/runtime'
import { searchSavedLocation } from './savedLocationSearch'
import { useNeedsParticipation } from './participation'

const Progress = createContext(0)
export const useLocatingCount = () => useContext(Progress)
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
  const scope = sync?.enabled ? sync.controller?.uid : null
  const onMap = useLocation().pathname === '/map'
  const needsParticipation = useNeedsParticipation()
  const enabled = Boolean(
    supported && !app.memoryOnly && !app.storageProtected && !needsParticipation,
  )
  const [count, setCount] = useState(0)
  const latest = useRef(app)
  latest.current = app
  const schedule = useRef<() => void>(() => {})
  const showMap = useRef(onMap)
  showMap.current = onMap
  useEffect(() => {
    setCount(0)
    if (!enabled) return
    const controller = new AbortController()
    const attempted = new Set<string>()
    const pending = new Set<string>()
    let previous = missing(latest.current.state)
    let viewing = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let busy = false
    let nextAt = 0
    const pump = async () => {
      timer = undefined
      const key = pending.values().next().value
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
    schedule.current = () => {
      const current = missing(latest.current.state)
      for (const key of pending) if (!current.has(key)) pending.delete(key)
      const opened = showMap.current && !viewing
      let budget = opened ? 5 : 0
      for (const key of current.keys()) {
        if (attempted.has(key) || pending.has(key)) continue
        if (!previous.has(key) && pending.size < 5) pending.add(key)
        else if (budget > 0 && pending.size < 5) {
          pending.add(key)
          budget--
        }
      }
      viewing = showMap.current
      previous = current
      start()
    }
    schedule.current()
    return () => {
      schedule.current = () => {}
      controller.abort()
      clearTimeout(timer)
    }
  }, [scope, enabled])
  useEffect(
    () => schedule.current(),
    [app.state.savedWebSpots, app.state.visitedPlaces, app.state.placeLocations, onMap],
  )
  return <Progress.Provider value={count}>{children}</Progress.Provider>
}
