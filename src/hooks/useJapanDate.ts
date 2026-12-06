import { useEffect, useState } from 'react'
import { japanDate } from '../domain/dates'

/** Re-evaluate visible results at midnight and after returning to the app, without a search. */
export function useJapanDate() {
  const [date, setDate] = useState(() => japanDate(new Date()))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const now = new Date()
      const today = japanDate(now)
      setDate(today)
      const midnight = Date.parse(today + 'T00:00:00+09:00') + 86400000
      timer = setTimeout(refresh, Math.max(100, midnight - now.getTime() + 50))
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return date
}
