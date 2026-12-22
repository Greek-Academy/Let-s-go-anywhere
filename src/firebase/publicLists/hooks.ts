import { useEffect, useRef, useState } from 'react'
import { firebaseMessage } from '../client'
import type { PublicListsRepository, ListDetail } from './repository'

export function useListDetail(repo: PublicListsRepository, id: string, uid: string | null) {
  const [data, setData] = useState<ListDetail | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let alive = true,
      generation = 0
    setData(null)
    setError('')
    setLoading(true)
    const fail = (e: unknown) => {
      if (!alive) return
      generation++
      setData(null)
      setLoading(false)
      setError(
        (e as { code?: string })?.code === 'permission-denied'
          ? '現在表示できません。'
          : firebaseMessage(e),
      )
    }
    const timer = setTimeout(() => fail({ code: 'unavailable' }), 12000)
    const offline = () => fail({ code: 'unavailable' })
    window.addEventListener('offline', offline)
    let unsubscribe = () => {}
    try {
      unsubscribe = repo.watch(
        id,
        (list) => {
          const version = ++generation
          setData((current) =>
            current?.list.visibility === list?.visibility && current?.list.ownerId === list?.ownerId
              ? current
              : null,
          )
          if (
            !list ||
            list.visibility === 'deleted' ||
            (list.visibility !== 'public' && list.ownerId !== uid)
          ) {
            clearTimeout(timer)
            setLoading(false)
            setError('現在表示できません。')
            return
          }
          setLoading(true)
          void (async () => {
            const items = await repo.items(id),
              current = await repo.read(id)
            if (!alive || version !== generation) return
            if (!current || current.revision !== list.revision) return
            clearTimeout(timer)
            setData({ list: current, items })
            setLoading(false)
            setError('')
          })().catch((e) => {
            if (version === generation) fail(e)
          })
        },
        fail,
      )
    } catch (e) {
      fail(e)
    }
    return () => {
      alive = false
      generation++
      clearTimeout(timer)
      unsubscribe()
      window.removeEventListener('offline', offline)
    }
  }, [repo, id, uid, retry])
  return { data, error, loading, refresh: () => setRetry((v) => v + 1) }
}
export function useListAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const lock = useRef(false),
    alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const run = async <T>(action: () => Promise<T>): Promise<{ value: T } | null> => {
    if (lock.current) return null
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const value = await action()
      return alive.current ? { value } : null
    } catch (e) {
      if (alive.current) setError(firebaseMessage(e))
      return null
    } finally {
      lock.current = false
      if (alive.current) setBusy(false)
    }
  }
  return { busy, error, run }
}
