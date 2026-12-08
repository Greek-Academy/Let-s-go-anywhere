import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { firebasePilot } from '../firebase/config'
import type { PromotedSpot } from '../domain/promotedSpots'
import { useApp } from './AppState'

const Context = createContext({
  spots: [] as PromotedSpot[],
  loading: false,
  error: '',
  refresh: () => {},
})
export function PromotedSpotsProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const { memoryOnly } = useApp()
  const enabled =
    !!firebasePilot &&
    !memoryOnly &&
    (pathname === '/discover' || pathname.startsWith('/promoted-spots/'))
  const [state, setState] = useState({ spots: [] as PromotedSpot[], loading: true, error: '' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled) {
      setState({ spots: [], loading: false, error: '' })
      return
    }
    let alive = true
    let unsubscribe = () => {}
    const fail = () => {
      if (alive)
        setState({
          spots: [],
          loading: false,
          error: '運営からの紹介を取得できませんでした。接続を確認して再読み込みできます。',
        })
    }
    setState({ spots: [], loading: true, error: '' })
    let timer = setTimeout(fail, 12000)
    void import('../firebase/promotedSpots')
      .then(({ watchPromotedSpots }) => {
        if (!alive) return
        unsubscribe = watchPromotedSpots(
          false,
          (spots, fromCache) => {
            if (!alive) return
            clearTimeout(timer)
            if (fromCache) {
              if (!navigator.onLine) {
                fail()
                return
              }
              setState({ spots: [], loading: true, error: '' })
              timer = setTimeout(fail, 12000)
            } else setState({ spots, loading: false, error: '' })
          },
          fail,
        )
      })
      .catch(fail)
    const offline = () => fail()
    window.addEventListener('offline', offline)
    return () => {
      alive = false
      clearTimeout(timer)
      unsubscribe()
      window.removeEventListener('offline', offline)
    }
  }, [enabled, attempt])
  return (
    <Context.Provider
      value={{
        ...(enabled ? state : { spots: [], loading: false, error: '' }),
        refresh: () => setAttempt((v) => v + 1),
      }}
    >
      {children}
    </Context.Provider>
  )
}
export const usePromotedSpots = () => useContext(Context)
