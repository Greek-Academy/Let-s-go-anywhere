import { useNeedsParticipation } from './participation'
import { resolveDiscoveryRegion } from '../domain/discoveryRegion'
import { restoreLocation } from '../domain/savedMap'
import { filterSeasonalResult } from '../domain/seasonalSearch'
import { useJapanDate } from '../hooks/useJapanDate'
import { decodeDriveQuery, driveQuery, driveTheme, homeDriveMode } from '../domain/driveSearch'
import type { DriveQuery } from '../domain/driveSearch'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { parseWebSearchResult, sameWebSpot } from '../domain/webSearch'
import { groupPlaces } from '../domain/placeIdentity'
import type { WebSearchResult, WebSpot } from '../domain/webSearch'
import { useApp } from './AppState'
import {
  LOCATION_REGION,
  sameCenter,
  validDiscoveryCenter,
  withoutSearchCoordinates,
} from '../domain/discoveryLocation'
import type { DiscoveryCenter } from '../domain/discoveryLocation'
import { useDiscoveryLocation } from './DiscoveryLocationState'
import { railStation, stationRegion } from '../domain/railStations'
import { searchTheme, searchThemeError } from '../domain/searchTheme'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import { firebasePilot } from '../firebase/config'
import { isNativeApp } from '../platform/runtime'
import { placeLookupQuery } from '../domain/placeLookup'
import { preferenceQuery } from '../domain/preferenceQuery'
import { inferPlacePreferences } from '../domain/placePreferences'
import {
  removeSavedWebPlace,
  saveWebPlace,
  withStoredCategories,
} from '../domain/placeCategoryState'
import { useContent } from '../content/ContentProvider'

export interface SearchDraft {
  drive?: DriveQuery
  location?: DiscoveryCenter
  stationId?: string | null
  region: string | null
  theme: string
  category: string
  tag: string
}
type SearchMethod = 'comparison' | 'legacy'
interface SearchStatus {
  searchProvider?: 'comparison' | 'gemini' | 'brave'
  kind?: 'comparison'
  demo: boolean
  configured: boolean
  token?: string
  enabled?: boolean
  globalRemaining?: number | null
  attemptCount?: number
  busy: boolean
  maxAttempts: number | null
  attempts: unknown[]
}
export type SearchPhase =
  'idle' | 'connecting' | 'waiting' | 'searching' | 'preparing' | 'complete' | 'error'
type HomeSearchOptions = { retry?: boolean; stationId?: string; interactive?: boolean }
interface SearchContext {
  needsParticipation: boolean
  canRestore: boolean
  recentResults: WebSearchResult[]
  previous: boolean
  restored: boolean

  discoverTab: 'search' | 'personal'
  setDiscoverTab: (tab: 'search' | 'personal') => void
  personal: PersonalSearch | null
  preferences: ReturnType<typeof inferPlacePreferences>
  startHomeSearch: (options?: HomeSearchOptions) => void
  homeSearchState: 'idle' | 'locating' | 'ready' | 'done'
  searchPhase: SearchPhase
  cancelHomeSearch: () => void
  savedSpots: WebSpot[]
  active: boolean
  loading: boolean
  waiting: boolean
  cancelSearch: () => void
  error: string
  result: WebSearchResult | null
  submittedQuery: WebSearchResult['query'] | null
  status: SearchStatus | null
  search: (draft: SearchDraft, method?: SearchMethod) => Promise<void>
  showSamples: () => void
  restoreComparison: () => Promise<void>
  toggleSaved: (spot: WebSpot) => void
}
interface PersonalSearch {
  result: WebSearchResult | null
  loading: boolean
  error: string
}
const Context = createContext<SearchContext | null>(null)
const unavailable =
  'この版では行き先の検索を利用できません。保存済みの場所は「行きたい」で確認できます。'
const localSearchAvailable =
  !isNativeApp &&
  ['localhost', '127.0.0.1'].includes(location.hostname) &&
  (import.meta.env.DEV || firebasePilot?.mode === 'emulator')

// This flag is a capability hint only. Never store the query, location or search response here.
const restoreKey = 'driveplus.comparison.available'
function hasComparison() {
  try {
    return sessionStorage.getItem(restoreKey) === 'yes'
  } catch {
    return false
  }
}
function rememberComparison(available: boolean) {
  try {
    if (available) sessionStorage.setItem(restoreKey, 'yes')
    else sessionStorage.removeItem(restoreKey)
  } catch {
    /* Optional storage. */
  }
}
function failureText(error: unknown) {
  if (error instanceof Error && /[ぁ-んァ-ン一-龠]/u.test(error.message)) return error.message
  return '検索結果を受け取れませんでした。通信環境を確かめて、もう一度お試しください。'
}
async function requestApi(path: string, options: RequestInit = {}) {
  if (publicSearchOrigin) {
    const { publicSearchFetch } = await import('../firebase/publicSearch')
    return publicSearchFetch(path.replace('/api/spot-search/', ''), options)
  }
  return fetch(path, options)
}
class SearchBusyError extends Error {}
const busyMessages = new Set([
  '別の検索を実行中です。完了してから操作してください。',
  '比較検索中です。結果を待ってください。',
  '検索中です。結果を待ってください。',
])
function pauseForSearch(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, 2000)
    signal.addEventListener('abort', stop, { once: true })
  })
}
async function json(response: Response): Promise<unknown> {
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('検索サーバーから結果を受け取れませんでした。接続を確認してください。')
  const data = await response.json()
  if (response.status === 409 && busyMessages.has(data?.error))
    throw new SearchBusyError(data.error)
  if (!response.ok)
    throw new Error(typeof data?.error === 'string' ? data.error : '検索を完了できませんでした。')
  return data
}
function readStatus(value: unknown, method: SearchMethod): SearchStatus {
  const s = value as SearchStatus
  if (
    !s ||
    typeof s.demo !== 'boolean' ||
    typeof s.configured !== 'boolean' ||
    typeof s.busy !== 'boolean' ||
    (publicSearchOrigin
      ? typeof s.enabled !== 'boolean' ||
        s.globalRemaining !== null ||
        (s.maxAttempts !== null && (!Number.isSafeInteger(s.maxAttempts) || s.maxAttempts < 1)) ||
        !Number.isSafeInteger(s.attemptCount) ||
        s.attemptCount! < 0 ||
        s.demo
      : typeof s.token !== 'string' || !/^[a-f0-9]{64}$/.test(s.token)) ||
    (!publicSearchOrigin &&
      (method === 'comparison'
        ? s.maxAttempts !== null && (!Number.isSafeInteger(s.maxAttempts) || s.maxAttempts < 1)
        : s.maxAttempts !== 3)) ||
    !Array.isArray(s.attempts) ||
    (s.maxAttempts !== null && s.attempts.length > s.maxAttempts)
  )
    throw new Error('検索の利用状態を確認できません。自動では再検索しません。')
  return { ...s, ...(method === 'comparison' ? { kind: 'comparison' as const } : {}) }
}

/** Independent result: lookup never updates home search filters, results or history. */
export async function lookupPlaceByName(
  name: string,
  signal: AbortSignal,
): Promise<WebSearchResult> {
  return additionalComparison(placeLookupQuery(name), signal)
}
async function additionalComparison(
  query: WebSearchResult['query'],
  signal: AbortSignal,
  expectedMode?: WebSearchResult['mode'],
): Promise<WebSearchResult> {
  if (!publicSearchOrigin && (!import.meta.env.DEV || isNativeApp)) throw new Error(unavailable)
  const config = readStatus(
    await json(
      await requestApi('/api/spot-search/comparison-status', {
        signal,
        cache: 'no-store',
      }),
    ),
    'comparison',
  )
  if (expectedMode && expectedMode !== (config.demo ? 'sample' : 'live'))
    throw new Error('検索の接続先が変わりました。もう一度検索してください。')
  if (!config.configured || config.enabled === false)
    throw new Error('場所検索は現在利用できません。時間をおいてお試しください。')
  if (config.busy) throw new Error('別の検索を実行中です。完了してから検索してください。')
  if (
    !config.demo &&
    config.maxAttempts !== null &&
    (config.attemptCount ?? config.attempts.length) >= config.maxAttempts
  )
    throw new Error('検索の利用上限に達しました。保存した場所は引き続き確認できます。')
  signal.throwIfAborted()
  const result = await parseWebSearchResult(
    await json(
      await requestApi('/api/spot-search/compare', {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          ...(!publicSearchOrigin ? { 'X-Pilot-Token': config.token! } : {}),
        },
        body: JSON.stringify(query),
      }),
    ),
    query,
  )
  if (
    result.kind !== 'comparison' ||
    result.mode !== (config.demo ? 'sample' : 'live') ||
    (config.searchProvider === 'brave') !== (result.searchBackend === 'brave')
  )
    throw new Error('検索元と結果が一致しません。もう一度画面を開いてください。')
  if (result.reports?.every((report) => report.state === 'failed'))
    throw new Error(
      result.reports[0].error ?? '検索を完了できませんでした。時間をおいてお試しください。',
    )
  return result
}

export function WebSearchProvider({ children }: { children: ReactNode }) {
  const { state, update, updateAndSave, toast, memoryOnly, storageProtected } = useApp()
  const { outings, source } = useContent()
  const gps = useDiscoveryLocation()
  const needsParticipation = useNeedsParticipation()
  const launchStarted = useRef(false)
  const launchSequence = useRef(0)
  const launchStation = useRef<string | undefined>(undefined)
  const launchDrive = useRef<DriveQuery | null>(null)
  const [searchPhase, setSearchPhase] = useState<SearchPhase>('idle')
  const [startup, setStartup] = useState<'idle' | 'locating' | 'ready' | 'done'>('idle')
  const locationRequest = useRef(false)
  const requestCenter = useRef<DiscoveryCenter | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [discoverTab, setDiscoverTab] = useState<'search' | 'personal'>('search')
  type ViewKey = 'places' | 'default' | 'conditions'
  type View = {
    active: boolean
    error: string
    result: WebSearchResult | null
    restored?: boolean
    submittedQuery: WebSearchResult['query'] | null
    personal: PersonalSearch | null
  }
  const emptyView = (): View => ({
    active: false,
    error: '',
    result: null,
    submittedQuery: null,
    personal: null,
  })
  const [views, setViews] = useState<Record<ViewKey, View>>({
    places: emptyView(),
    default: emptyView(),
    conditions: emptyView(),
  })
  const viewKey: ViewKey =
    state.discover.driveMode === 'default' || state.discover.driveMode === 'conditions'
      ? state.discover.driveMode
      : 'places'
  const requestView = useRef<ViewKey>('places')
  const { active, error, result: rawResult, personal: rawPersonal, submittedQuery } = views[viewKey]
  const today = useJapanDate()
  const recentResults = useMemo(
    () =>
      Object.values(views)
        .flatMap((v) => [v.result, v.personal?.result])
        .filter((v): v is WebSearchResult => Boolean(v))
        .map((v) => filterSeasonalResult(v, today))
        .sort((a, b) => Date.parse(b.retrievedAt) - Date.parse(a.retrievedAt)),
    [views, today],
  )
  const previous = Boolean(active && (error || (loading && searchPhase !== 'preparing')))
  const displayed =
    rawResult ??
    (previous ? (recentResults.find((v) => v.query.purpose !== 'preferences') ?? null) : null)
  const result = useMemo(
    () => (displayed ? filterSeasonalResult(displayed, today) : null),
    [displayed, today],
  )
  const personal = useMemo(
    () =>
      rawPersonal
        ? {
            ...rawPersonal,
            result: rawPersonal.result ? filterSeasonalResult(rawPersonal.result, today) : null,
          }
        : null,
    [rawPersonal, today],
  )
  const preferences = useMemo(
    () => inferPlacePreferences(state, outings, result?.mode ?? 'live', source === 'sample'),
    [state.savedWebSpots, state.savedEvents, state.visitedPlaces, outings, result?.mode, source],
  )
  const setActive = (active: boolean) =>
    setViews((v) => ({ ...v, [viewKey]: { ...v[viewKey], active } }))
  const setError = (error: string) =>
    setViews((v) => ({ ...v, [viewKey]: { ...v[viewKey], error } }))
  const setResult = (result: WebSearchResult | null) =>
    setViews((v) => ({ ...v, [viewKey]: { ...v[viewKey], result, restored: false } }))
  const setPersonal = (personal: PersonalSearch | null) =>
    setViews((v) => ({ ...v, [viewKey]: { ...v[viewKey], personal } }))
  const [status, setStatus] = useState<SearchStatus | null>(null)
  const running = useRef(false)
  const sequence = useRef(0)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    setViews(
      (v) =>
        Object.fromEntries(
          Object.entries(v).map(([key, view]) => [
            key,
            {
              ...view,
              submittedQuery:
                view.submittedQuery?.location &&
                !sameCenter(view.submittedQuery.location, gps.fix?.center)
                  ? null
                  : view.submittedQuery,
              result: view.result?.query.location
                ? withoutSearchCoordinates(view.result)
                : view.result,
              personal: view.personal
                ? {
                    ...view.personal,
                    result: view.personal.result?.query.location
                      ? withoutSearchCoordinates(view.personal.result)
                      : view.personal.result,
                  }
                : null,
            },
          ]),
        ) as Record<ViewKey, View>,
    )
    if (locationRequest.current && !sameCenter(requestCenter.current, gps.fix?.center)) {
      sequence.current++
      controller.current?.abort()
      running.current = false
      locationRequest.current = false
      setLoading(false)
      setWaiting(false)
      setSearchPhase('error')
      const key = requestView.current
      setViews((v) => ({
        ...v,
        [key]: {
          ...v[key],
          personal: null,
          error: '現在地の利用を終了しました。保存した候補は「行きたい」で確認できます。',
        },
      }))
    }
  }, [gps.fix])
  useEffect(() => {
    const clear = () => {
      if (!memoryOnly && !publicSearchOrigin) rememberComparison(false)
      setDiscoverTab('search')
      launchStarted.current = false
      launchSequence.current++
      launchStation.current = undefined
      setStartup('idle')
      setSearchPhase('idle')
      sequence.current++
      controller.current?.abort()
      running.current = false
      locationRequest.current = false
      setLoading(false)
      setWaiting(false)
      setViews({
        places: emptyView(),
        default: emptyView(),
        conditions: emptyView(),
      })
      setStatus(null)
    }
    // Deleting saved data also ends the in-memory search session. Otherwise old
    // cards survive without their origin/time and the next onboarding skips startup.
    if (!state.onboarded) clear()
    if (!publicSearchOrigin) return
    window.addEventListener('driveplus-search-session-change', clear)
    return () => {
      window.removeEventListener('driveplus-search-session-change', clear)
      controller.current?.abort()
    }
  }, [state.onboarded])
  const showSamples = () => {
    sequence.current++
    setSearchPhase('idle')
    controller.current?.abort()
    running.current = false
    locationRequest.current = false
    setLoading(false)
    setWaiting(false)
    setActive(false)
    setError('')
  }
  const search = async (draft: SearchDraft, method: SearchMethod = 'comparison') => {
    if (running.current) return
    if (needsParticipation) {
      setError('検索にはメール確認と参加コードの入力が必要です。')
      setSearchPhase('error')
      return
    }
    setActive(true)
    setViews((v) => ({ ...v, [viewKey]: { ...v[viewKey], submittedQuery: null } }))
    setError('')
    setStatus(null)
    setSearchPhase('error')
    if (publicSearchOrigin && method !== 'comparison') {
      setError('公開テストはOpenAI・Claudeの比較検索を選んでください。')
      return
    }
    if (method === 'legacy' && (draft.location || draft.region !== '京都府')) {
      setError(
        'Web検索は京都市のみ対応しています。「探す地域」を京都府にすると、その中の京都市を検索します。',
      )
      return
    }
    if (
      method === 'comparison' &&
      (draft.location
        ? !validDiscoveryCenter(draft.location) ||
          draft.region !== LOCATION_REGION ||
          !!draft.stationId
        : !railStation(draft.stationId) ||
          draft.region !== stationRegion(railStation(draft.stationId)!))
    ) {
      setError(
        '出発する駅を入力して、候補から選んでください。現在地から探す場合は、位置を取得し直してください。',
      )
      return
    }
    let drive: DriveQuery | undefined
    try {
      drive = draft.drive ? decodeDriveQuery(draft.drive) : undefined
    } catch {
      setError('検索条件を確認してください。')
      return
    }
    if (draft.category === 'イベント' || drive?.mode === 'events') {
      setError('イベント検索は終了しました。ホームからドライブ先を探してください。')
      return
    }
    const theme = drive ? driveTheme(drive, draft.theme) : searchTheme(draft.theme, draft.tag)
    const inputError = drive
      ? searchThemeError(theme, '') && '気になる場所や、したいことを1〜80文字で入力してください。'
      : searchThemeError(draft.theme, draft.tag)
    if (inputError) {
      setError(inputError)
      return
    }
    const query: WebSearchResult['query'] = {
      ...(drive ? { drive } : {}),
      region: method === 'comparison' ? draft.region! : '京都市',
      theme,
      ...(method === 'comparison'
        ? draft.location
          ? { location: draft.location }
          : { stationId: draft.stationId! }
        : {}),
    }
    // Match curated listings to the submitted criteria, not the form being edited.
    // The result view reveals them together with the ordinary search response.
    setViews((v) => ({ ...v, [viewKey]: { ...v[viewKey], submittedQuery: query } }))
    if (memoryOnly || (!publicSearchOrigin && !localSearchAvailable)) {
      setError(unavailable)
      return
    }
    const statusPath = `/api/spot-search/${method === 'comparison' ? 'comparison-status' : 'status'}`
    requestView.current = viewKey
    locationRequest.current = !!draft.location
    requestCenter.current = draft.location
    running.current = true
    setLoading(true)
    setSearchPhase('connecting')
    const request = ++sequence.current
    const abort = new AbortController()
    controller.current = abort
    // Waiting and the provider request have separate deadlines. Only an explicit busy
    // rejection can be retried: timeouts/network failures may already have been charged.
    let timer = setTimeout(() => abort.abort(), 130_000)
    let sent = false
    let waitingForSlot = false
    let waitDeadline: number | null = null
    const waitForSlot = async () => {
      abort.signal.throwIfAborted()
      waitDeadline ??= Date.now() + 120_000
      if (Date.now() >= waitDeadline)
        throw new Error(
          '検索が混み合っています。時間をおいて、検索ボタンからもう一度お試しください。',
        )
      waitingForSlot = true
      setWaiting(true)
      setSearchPhase('waiting')
      await pauseForSearch(abort.signal)
    }
    try {
      while (true) {
        abort.signal.throwIfAborted()
        const config = readStatus(
          await json(await requestApi(statusPath, { signal: abort.signal, cache: 'no-store' })),
          method,
        )
        if (request !== sequence.current) return
        setStatus(config)
        if (!config.configured)
          throw new Error('検索サービスの接続準備中です。時間をおいてもう一度お試しください。')
        if (publicSearchOrigin && config.enabled === false)
          throw new Error(
            '新しい検索は現在停止しています。保存した候補は「行きたい」で確認できます。',
          )
        if (config.busy) {
          await waitForSlot()
          continue
        }
        if (
          !config.demo &&
          config.maxAttempts !== null &&
          (config.attemptCount ?? config.attempts.length) >= config.maxAttempts
        )
          throw new Error(
            publicSearchOrigin
              ? `この接続先の検索上限（${config.maxAttempts}回）に達しました。保存した候補は引き続き確認できます。`
              : `今回の検索は累計${config.maxAttempts}回までです。取得済みの「行きたい」は引き続き確認できます。`,
          )
        waitingForSlot = false
        setWaiting(false)
        clearTimeout(timer)
        timer = setTimeout(() => abort.abort(), 130_000)
        sent = true
        setSearchPhase('searching')
        let response: unknown
        try {
          response = await json(
            await requestApi(`/api/spot-search/${method === 'comparison' ? 'compare' : 'search'}`, {
              method: 'POST',
              signal: abort.signal,
              headers: {
                'Content-Type': 'application/json',
                ...(!publicSearchOrigin ? { 'X-Pilot-Token': config.token! } : {}),
              },
              body: JSON.stringify(query),
            }),
          )
        } catch (e) {
          if (!(e instanceof SearchBusyError)) throw e
          // Another tab can acquire the slot between GET status and POST compare.
          sent = false
          clearTimeout(timer)
          timer = setTimeout(
            () => abort.abort(),
            Math.max(1, (waitDeadline ?? Date.now() + 120_000) - Date.now()) + 10_000,
          )
          await waitForSlot()
          continue
        }
        if (request !== sequence.current) return
        setSearchPhase('preparing')
        const next = await parseWebSearchResult(response, query)
        if ((config.searchProvider === 'brave') !== (next.searchBackend === 'brave'))
          throw new Error('検索元と接続先が一致しません。画面を更新してお試しください。')
        if ((method === 'comparison') !== (next.kind === 'comparison'))
          throw new Error('検索方法と結果が一致しません。')
        if ((config.demo ? 'sample' : 'live') !== next.mode)
          throw new Error('検索モードと結果が一致しません。')
        if (
          !next.spots.length &&
          next.reports?.some((report) => report.state === 'failed') &&
          recentResults.some((entry) => !entry.query.purpose && entry.spots.length)
        ) {
          const message = next.reports.find((report) => report.state === 'failed')?.error
          throw new Error(
            message || '検索を完了できませんでした。時間をおいて、もう一度お試しください。',
          )
        }
        if (request === sequence.current) {
          setResult(next)
          if (!publicSearchOrigin)
            rememberComparison(
              method === 'comparison' &&
                config.searchProvider !== 'brave' &&
                config.searchProvider !== 'gemini',
            )
          setPersonal(null)
        }
        if (request !== sequence.current) return
        const preference = inferPlacePreferences(state, outings, next.mode, source === 'sample')
        // Snapshot the history for this search. Saving/rating, changing tabs or hobbies
        // never triggers a request; normal results appear before this optional second call.
        if (
          method === 'comparison' &&
          preference.topics.length &&
          next.reports?.some((report) => report.state === 'completed')
        ) {
          setPersonal({ result: null, loading: true, error: '' })
          clearTimeout(timer)
          timer = setTimeout(() => abort.abort(), 130_000)
          try {
            const recommended = await additionalComparison(
              preferenceQuery(query, preference.topics),
              abort.signal,
              next.mode,
            )
            if (request === sequence.current)
              setPersonal({ result: recommended, loading: false, error: '' })
          } catch (error) {
            if (request === sequence.current)
              setPersonal({
                result: null,
                loading: false,
                error: abort.signal.aborted
                  ? '好みのおすすめを受け取れませんでした。通常の検索結果は引き続き確認できます。'
                  : failureText(error),
              })
          }
        }
        break
      }
    } catch (e) {
      if (request === sequence.current) {
        setSearchPhase('error')
        setError(
          abort.signal.aborted
            ? waitingForSlot
              ? '検索が混み合っています。時間をおいて、検索ボタンからもう一度お試しください。'
              : '検索に時間がかかっています。時間をおいてもう一度お試しください。自動では再検索しません。'
            : failureText(e),
        )
      }
    } finally {
      clearTimeout(timer)
      if (request === sequence.current) {
        if (sent) {
          try {
            const updated = readStatus(
              await json(
                await requestApi(statusPath, {
                  cache: 'no-store',
                  signal: AbortSignal.timeout(5000),
                }),
              ),
              method,
            )
            if (request === sequence.current) setStatus(updated)
          } catch {
            if (request === sequence.current) setStatus(null)
          }
        }
        if (request === sequence.current) {
          running.current = false
          locationRequest.current = false
          setLoading(false)
          setWaiting(false)
          setSearchPhase((phase) => (phase === 'preparing' ? 'complete' : phase))
        }
      }
    }
  }
  // Kept in the app provider: visiting another tab/detail does not start a paid search again.
  // A fresh app load (or a new signed-in session) gets one automatic attempt, with no retries.
  const startHomeSearch = (options: HomeSearchOptions = {}) => {
    if (
      !options.interactive &&
      (memoryOnly || (!publicSearchOrigin && (!import.meta.env.DEV || isNativeApp)))
    )
      return
    if (
      needsParticipation ||
      (!options.interactive &&
        (resolveDiscoveryRegion(
          state.discover.region,
          state.profile.stationId,
          state.discover.stationId,
        ) ||
          gps.enabled)) ||
      (launchStarted.current && !options.retry) ||
      !state.onboarded ||
      running.current ||
      gps.loading
    )
      return
    // Also consume an unsupported/cancelled attempt, so entering home never auto-retries it.
    launchStarted.current = true
    const attempt = ++launchSequence.current
    launchStation.current = options.stationId
    const mode = homeDriveMode(state.driveChoices)
    launchDrive.current = driveQuery(mode, state.driveChoices, state.profile.interests)
    setViews((views) => ({ ...views, [mode]: emptyView() }))
    setSearchPhase('idle')
    update((s) => ({
      ...s,
      discover: {
        ...s.discover,
        category: 'おすすめ',
        driveMode: mode,
        usageSamples: false,
        ...(options.stationId ? { region: 'station', stationId: options.stationId } : {}),
      },
    }))
    if (memoryOnly || (!publicSearchOrigin && !localSearchAvailable)) {
      setStartup('done')
      setSearchPhase('error')
      setViews((views) => ({
        ...views,
        [mode]: { ...emptyView(), active: true, error: unavailable },
      }))
      return
    }
    if (options.stationId) {
      gps.reset()
      setStartup('ready')
      return
    }
    if (gps.fix) {
      setStartup('ready')
      return
    }
    setStartup('locating')
    void gps.locate().then((ok) => {
      if (attempt === launchSequence.current) setStartup(ok ? 'ready' : 'done')
    })
  }
  const cancelHomeSearch = () => {
    launchStarted.current = true
    launchSequence.current++
    setStartup('done')
    gps.cancel()
    showSamples()
  }
  useEffect(() => {
    if (startup !== 'ready') return
    setStartup('done')
    // A different search/selection made while GPS was pending takes precedence.
    const drive = launchDrive.current
    if (!drive || viewKey !== drive.mode || running.current) return
    const station = railStation(launchStation.current)
    if (!station && !gps.fix) return
    void search({
      drive,
      region: station ? stationRegion(station) : LOCATION_REGION,
      ...(station ? { stationId: station.id } : { location: gps.fix!.center }),
      theme: driveTheme(drive, ''),
      category: 'おすすめ',
      tag: '',
    })
  }, [startup, gps.fix, viewKey])
  const restoreComparison = async () => {
    if (running.current) return
    if (needsParticipation) {
      setError('検索にはメール確認と参加コードの入力が必要です。')
      setSearchPhase('error')
      return
    }
    setActive(true)
    setError('')
    if (
      memoryOnly ||
      (!publicSearchOrigin &&
        (!import.meta.env.DEV ||
          isNativeApp ||
          !['localhost', '127.0.0.1'].includes(location.hostname)))
    ) {
      setError(unavailable)
      return
    }
    running.current = true
    setLoading(true)
    const request = ++sequence.current
    const abort = new AbortController()
    controller.current = abort
    const timer = setTimeout(() => abort.abort(), 10_000)
    try {
      const config = readStatus(
        await json(
          await requestApi('/api/spot-search/comparison-status', {
            cache: 'no-store',
            signal: abort.signal,
          }),
        ),
        'comparison',
      )
      if (request !== sequence.current) return
      setStatus(config)
      const response = await json(
        await requestApi('/api/spot-search/comparison-result', {
          headers: { ...(!publicSearchOrigin ? { 'X-Pilot-Token': config.token! } : {}) },
          cache: 'no-store',
          signal: abort.signal,
        }),
      )
      if (!response)
        throw new Error(
          publicSearchOrigin
            ? '開ける結果がありません。まだ検索していない、検索を完了できなかった、または7日間の保存期間を過ぎた可能性があります。'
            : '前回の比較結果はまだありません。検索を実行すると、このMacで開き直せます。',
        )
      const candidate = response as { query?: WebSearchResult['query'] }
      if (typeof candidate.query?.region !== 'string' || typeof candidate.query?.theme !== 'string')
        throw new Error('保存された検索条件を確認できません。')
      if (candidate.query.purpose === 'events' || candidate.query.drive?.mode === 'events')
        throw new Error('イベント検索は終了しました。保存した候補は「行きたい」で確認できます。')
      const next = await parseWebSearchResult(response, {
        region: candidate.query.region,
        theme: candidate.query.theme,
        purpose: candidate.query.purpose,
        eventDates: candidate.query.eventDates,
        drive: candidate.query.drive,
      })
      if (next.kind !== 'comparison' || next.mode !== (config.demo ? 'sample' : 'live'))
        throw new Error('保存された検索方法を確認できません。')
      if (request === sequence.current) {
        const restoredKey =
          next.query.drive?.mode === 'default' || next.query.drive?.mode === 'conditions'
            ? next.query.drive.mode
            : 'places'
        setViews((v) => ({
          ...v,
          [restoredKey]: {
            active: true,
            error: '',
            result: next,
            restored: true,
            submittedQuery: next.query,
            personal: null,
          },
        }))
        update((s) => ({
          ...s,
          discover: {
            ...s.discover,
            category: 'おすすめ',
            driveMode: restoredKey === 'places' ? 'free' : restoredKey,
          },
        }))
      }
    } catch (e) {
      if (request === sequence.current)
        setError(
          e instanceof Error && !(e instanceof TypeError)
            ? e.message
            : '前回の結果を開けませんでした。通信環境を確認して、もう一度お試しください。',
        )
    } finally {
      clearTimeout(timer)
      if (request === sequence.current) {
        running.current = false
        setLoading(false)
        setWaiting(false)
      }
    }
  }
  const toggleSaved = (spot: WebSpot) => {
    if (storageProtected) {
      toast('元の保存データを保護しています。保存状態の案内を確認してください。')
      return
    }
    const saved = state.savedWebSpots.find((s) => sameWebSpot(s, spot))
    if (!saved && state.savedWebSpots.length >= 500) {
      toast('Web候補は500件までです。不要な候補を解除してから保存してください。')
      return
    }
    update((s) => (saved ? removeSavedWebPlace(s, spot) : saveWebPlace(s, spot)))
    if (!saved) {
      toast('行きたいに保存しました')
      return
    }
    const location = state.placeLocations.find((item) => item.recordKey === 'web_' + saved.id)
    toast('行きたいから外しました', {
      label: '元に戻す',
      run: async () => {
        const ok = await updateAndSave((current) => {
          const next = saveWebPlace(current, saved)
          return next === current ? current : restoreLocation(next, location)
        })
        toast(ok ? '行きたいに戻しました' : '保存できませんでした。保存の状態を確認してください。')
      },
    })
  }
  return (
    <Context.Provider
      value={{
        needsParticipation,
        canRestore:
          !memoryOnly &&
          !needsParticipation &&
          (Boolean(publicSearchOrigin) || (localSearchAvailable && hasComparison())),
        recentResults,
        previous,
        restored: !!views[viewKey].restored,
        discoverTab,
        setDiscoverTab,
        personal,
        preferences,
        startHomeSearch,
        homeSearchState: startup,
        searchPhase,
        cancelHomeSearch,
        savedSpots: groupPlaces(state.savedWebSpots).map((s) => withStoredCategories(s, state)),
        active,
        loading,
        waiting,
        cancelSearch: showSamples,
        error,
        result,
        submittedQuery,
        status,
        search,
        showSamples,
        restoreComparison,
        toggleSaved,
      }}
    >
      {children}
    </Context.Provider>
  )
}

export function useWebSearch() {
  const value = useContext(Context)
  if (!value) throw new Error('WebSearchProvider is required')
  return value
}
