import { useCarDeparture } from '../hooks/useCarDeparture'
import { DrivePreparation } from '../components/DrivePreparation'
import { QuickDriveEdit } from '../components/QuickDriveEdit'
import { DriveResultSummary } from '../components/DriveResultSummary'
import { driveLabel, queryLabel, sameSearch } from '../domain/driveSummary'
import { seasonalEmptyMessage } from '../domain/seasonalSearch'
import type { WebSearchResult } from '../domain/webSearch'
import './discoverSearch.css'
import { useDiscoveryLocation } from '../state/DiscoveryLocationState'
import { usePromotedSpots } from '../state/PromotedSpotsState'
import {
  matchingPromotedSpots,
  excludePromotedDuplicates,
  promotedHiddenId,
  promotedSpotCandidate,
} from '../domain/promotedSpots'
import { hiddenSpotRecord, sameHiddenSpot, visibleWebSpots } from '../domain/hiddenSpots'
import { firebasePilot } from '../firebase/config'
import { useJapanDate } from '../hooks/useJapanDate'
import { LOCATION_REGION } from '../domain/discoveryLocation'
import { driveQuery, driveTheme, homeDriveMode } from '../domain/driveSearch'
import type { DriveChoices, DriveMode } from '../domain/driveSearch'
import { DriveConditions, HobbyChoices, MoodChoices } from '../components/DriveSearchControls'
import type { SearchDraft } from '../state/WebSearchState'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import { ShareCandidateButton } from '../sharing/components'
import { VisitButton } from '../components/VisitButton'
import { outingDestination } from '../domain/visitedPlaces'
import { fromOuting } from '../sharing/candidates'
import { ExternalModal } from '../components/ExternalLinkModal'
import { evaluateOuting, outingStateLabels } from '../domain/outingLifecycle'
import { OutingImage, OutingStatus, OutingPhotoCredit } from '../components/OutingStatus'
import { useContent, useContentTime } from '../content/ContentProvider'
import { useId, useState, useEffect, useRef } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CarFront,
  ExternalLink,
  Heart,
  Leaf,
  Link2,
  MapPin,
  MoreHorizontal,
  Plus,
  PencilLine,
  Search,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { normalizeSavedUrl, savedUrlKey } from '../domain/savedUrls'
import { resolveDiscoveryRegion } from '../domain/discoveryRegion'
import { railStation, stationLabel, stationRegion } from '../domain/railStations'
import { DiscoveryRegionSheet } from '../components/DiscoveryRegionSheet'

import { useApp } from '../state/AppState'
import { OutingConditions } from '../components/TripConditions'

import { ArrivalTeaser } from './Arrival'
import { EventCard } from '../components/Cards'
import { useWebSearch } from '../state/WebSearchState'
import { WebSearchResults } from '../components/WebSearchResults'
import { DiscoverIntro } from '../components/DiscoverIntro'
import { PersonalRecommendations } from '../components/PersonalRecommendations'
import { DriveGuideEntry } from './DriveGuide'
import {
  BottomSheet,
  Chip,
  EmptyState,
  Header,
  IconButton,
  InfoRows,
  PrimaryButton,
  SampleNote,
  SectionHeading,
  Tag,
  useBack,
} from '../components/ui'

export function SnsSheet({ onClose }: { onClose: () => void }) {
  const { state, update, toast } = useApp()
  const navigate = useNavigate()
  const errorId = useId()
  const [duplicate, setDuplicate] = useState(false)
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    try {
      const normalized = normalizeSavedUrl(url)
      if (state.links.some((l) => savedUrlKey(l.url) === normalized.key)) {
        setDuplicate(true)
        setError('この投稿はすでに保存されています。保存済みの内容を確認できます。')
        return
      }
      const { url: clean, source } = normalized
      update((s) => ({
        ...s,
        links: [
          ...s.links,
          {
            id: crypto.randomUUID(),
            url: clean,
            originalUrl: url.trim(),
            title: title.trim() || `${source}で見つけたお出かけ`,
            source,
            addedAt: new Date().toISOString(),
          },
        ],
      }))
      toast('リンクを行きたいに保存しました')
      onClose()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'URLを確認してください。')
    }
  }
  return (
    <BottomSheet title="SNSで見つけた場所を追加" onClose={onClose}>
      <div className="sns-intro">
        <div className="round-icon">
          <Link2 size={26} />
        </div>
        <p>
          その「行ってみたい」を、
          <br />
          ここに残しておきましょう。
        </p>
      </div>
      <form onSubmit={submit} noValidate>
        <label className="field-label">
          投稿のURL
          <input
            autoFocus
            type="url"
            maxLength={2048}
            aria-invalid={!!error}
            aria-describedby={error ? errorId : undefined}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              setDuplicate(false)
              setError('')
            }}
            placeholder="https://www.tiktok.com/..."
            required
          />
        </label>
        <label className="field-label">
          自分用のタイトル <span>任意</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="気になっていた海辺のカフェ"
            maxLength={80}
          />
        </label>
        {error && (
          <p className="field-error" role="alert" id={errorId}>
            {error}
          </p>
        )}
        {duplicate && (
          <PrimaryButton
            variant="secondary"
            onClick={() => {
              onClose()
              navigate('/saved?type=events')
            }}
          >
            保存済みリンクを見る
          </PrimaryButton>
        )}
        <div className="notice">
          「リンクとして保存・内容未確認」で残します。開催日や場所を自動で補完することはありません。
        </div>
        <PrimaryButton type="submit" icon={Plus}>
          行きたいに追加
        </PrimaryButton>
      </form>
    </BottomSheet>
  )
}
export function Discover() {
  const { outings, source } = useContent()
  const now = useContentTime()
  const { state, update, memoryOnly } = useApp()
  const web = useWebSearch()
  const cars = useCarDeparture('見つける')
  const location = useLocation()
  const [quickOpen, setQuickOpen] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [manualMode, setManualMode] = useState<DriveMode | null>(null)
  const promoted = usePromotedSpots()
  const today = useJapanDate()
  const gps = useDiscoveryLocation()
  const navigate = useNavigate()
  const [sns, setSns] = useState(false)
  const [regionOpen, setRegionOpen] = useState<boolean | 'station'>(false)
  const [hobbyDraft, setHobbyDraft] = useState<string[] | null>(null)
  const [moodDraft, setMoodDraft] = useState<DriveChoices['activities'] | null>(null)
  const [expandSearch, setExpandSearch] = useState(false)
  const resultsRef = useRef<HTMLDivElement>(null)
  const [searchMethod, setSearchMethod] = useState<'free' | 'conditions'>('free')
  const searchMethodId = useId()
  const discoverTabsId = useId()
  const [locationOpen, setLocationOpen] = useState(false)
  const [locationIntent, setLocationIntent] = useState<DriveMode>('default')
  const [pending, setPending] = useState<SearchDraft | null>(null)
  const [acquired, setAcquired] = useState(false)
  const samples = state.discover.usageSamples ?? false
  const setSamples = (usageSamples: boolean) =>
    update((s) => ({ ...s, discover: { ...s.discover, usageSamples } }))
  const mode = state.discover.driveMode ?? 'default'
  const selected = gps.enabled
    ? null
    : resolveDiscoveryRegion(
        state.discover.region,
        state.profile.stationId,
        state.discover.stationId,
      )
  const missingFix =
    gps.stale && !gps.enabled && !selected && !web.active && !web.needsParticipation
  const originLabel = missingFix
    ? '出発地を選んでください'
    : gps.enabled
      ? gps.fix
        ? '取得した現在地'
        : '現在地を再取得してください'
      : selected
        ? stationLabel(selected)
        : '現在地から行き先を探そう'
  const region = gps.enabled
    ? gps.fix
      ? LOCATION_REGION
      : null
    : selected
      ? stationRegion(selected)
      : null
  const promotedQuery = web.active ? (web.previous ? web.result?.query : web.submittedQuery) : null
  const promotedDrive = promotedQuery?.drive
  const promotedStation = railStation(promotedQuery?.stationId)
  const promotedCenter = promotedQuery?.location ?? promotedStation
  const promotedSearch = Boolean(
    firebasePilot &&
    !memoryOnly &&
    promotedCenter &&
    promotedDrive?.mode === 'conditions' &&
    promotedDrive.activities.length > 0,
  )
  const matchingPromoted = matchingPromotedSpots(
    promoted.spots,
    promotedCenter,
    promotedDrive,
    today,
    state.hiddenEvents,
  )
  const promotedMatches = matchingPromoted.filter(
    ({ spot }) =>
      !state.hiddenWebSpots.some((hidden) =>
        sameHiddenSpot(hidden, hiddenSpotRecord(promotedSpotCandidate(spot))),
      ),
  )
  // Registered cards own matching listings; a hidden listing must not reappear as an AI card.
  const excludedPromoted = [
    ...promotedMatches.map(({ spot }) => spot),
    ...promoted.spots.filter((spot) => state.hiddenEvents.includes(promotedHiddenId(spot.id))),
  ]
  const patch = (value: Partial<typeof state.discover>) =>
    update((s) => ({ ...s, discover: { ...s.discover, ...value } }))
  const draftFor = (
    nextMode: DriveMode,
    interests = state.profile.interests,
    choices = state.driveChoices,
  ): SearchDraft => {
    const drive = driveQuery(nextMode, choices, interests)
    return {
      drive,
      region,
      stationId: selected?.id,
      location: gps.enabled ? gps.fix?.center : undefined,
      theme: driveTheme(drive, state.discover.search),
      category: 'おすすめ',
      tag: '',
    }
  }
  const begin = (draft: SearchDraft) => {
    if (web.needsParticipation) {
      navigate('/search/access')
      return
    }
    const nextMode = draft.drive!.mode as DriveMode
    if (!draft.region && !(nextMode === 'free' && !draft.theme.trim())) {
      setLocationIntent(nextMode)
      setLocationOpen(true)
      return
    }
    patch({ category: 'おすすめ', driveMode: nextMode, usageSamples: false })
    setManualMode(null)
    setShowFilters(false)
    setExpandSearch(false)
    setSearchMethod('free')
    setPending(draft)
  }
  const requestSearch = (nextMode: DriveMode) => begin(draftFor(nextMode))
  const retry = (query: WebSearchResult['query']) => {
    const drive = query.drive
    if (!drive || drive.mode === 'events' || query.purpose) return
    const station = railStation(query.stationId)
    if (
      !station &&
      (!gps.fix ||
        !query.location ||
        query.location.lat !== gps.fix.center.lat ||
        query.location.lng !== gps.fix.center.lng)
    ) {
      setRegionOpen(true)
      return
    }
    if (station) gps.reset()
    const { duration, activities, road, timing, pace } = drive
    update((s) => ({
      ...s,
      profile: drive.mode === 'default' ? { ...s.profile, interests: drive.hobbies } : s.profile,
      driveChoices:
        drive.mode === 'free'
          ? { ...s.driveChoices, duration }
          : { duration, activities, road, timing, pace },
      discover: {
        ...s.discover,
        ...(station ? { region: 'station' as const, stationId: station.id } : {}),
        ...(drive.mode === 'free' ? { search: query.theme } : {}),
      },
    }))
    begin({
      drive,
      region: query.region,
      stationId: station?.id,
      location: query.location,
      theme: query.theme,
      category: 'おすすめ',
      tag: '',
    })
  }
  const handled = useRef<string | null>(null)
  useEffect(() => {
    if (handled.current === location.key) return
    const action = location.state
    if (!action?.repeatMode && !action?.editConditions) return
    handled.current = location.key
    navigate('/discover', { replace: true, state: null })
    web.setDiscoverTab('search')
    const query = web.recentResults.find(
      (r) => !r.query.purpose && r.query.drive?.mode === action.repeatMode,
    )?.query
    if (action.repeatMode && query) retry(query)
    else setQuickOpen(true)
  }, [location.key])
  // Do not prompt for location on launch. Use the last station until explicitly changed.
  const triedAuto = useRef(false)
  useEffect(() => {
    if (
      triedAuto.current ||
      state.discover.region === 'all' ||
      !state.onboarded ||
      web.active ||
      web.loading ||
      web.homeSearchState !== 'idle' ||
      gps.enabled ||
      selected ||
      web.needsParticipation ||
      publicSearchOrigin ||
      location.state?.editConditions ||
      location.state?.repeatMode
    )
      return
    let cancelled = false
    const timer = setTimeout(async () => {
      if (triedAuto.current) return
      try {
        const permission = await navigator.permissions?.query({ name: 'geolocation' })
        if (!cancelled && permission?.state === 'granted') {
          triedAuto.current = true
          web.startHomeSearch()
        }
      } catch {
        /* Browsers without a permission query require an explicit choice. */
      }
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [web.startHomeSearch])
  const chooseOrigin = (start: true | 'station') => {
    // Once the user chooses another departure, a pending retry must not start a search.
    triedAuto.current = true
    if (gps.loading) gps.cancel()
    setRegionOpen(start)
  }
  // Manual searches remain separate from the single automatic launch search.
  useEffect(() => {
    if (!pending || web.loading) return
    const expected = pending.drive?.mode
    if (expected !== mode) return
    setPending(null)
    document.getElementById('app-scroll')?.scrollTo(0, 0)
    void web.search(pending)
  }, [pending, mode, web.loading])
  useEffect(() => {
    if (!acquired || !gps.fix) return
    setAcquired(false)
    setExpandSearch(false)
    setManualMode(null)
    setSearchMethod('free')
    const searchMode =
      locationIntent === 'default' ? homeDriveMode(state.driveChoices) : locationIntent
    const drive = driveQuery(searchMode, state.driveChoices, state.profile.interests)
    patch({
      category: 'おすすめ',
      driveMode: searchMode,
    })
    setSamples(false)
    setPending({
      drive,
      region: LOCATION_REGION,
      location: gps.fix.center,
      theme: driveTheme(drive, state.discover.search),
      category: 'おすすめ',
      tag: '',
    })
  }, [acquired, gps.fix])
  const sampleOutings = outings.filter(
    (o) => evaluateOuting(o, now).recommendable && !state.hiddenEvents.includes(o.id),
  )
  const query = web.result?.query
  const intended = manualMode ?? (mode === 'default' ? homeDriveMode(state.driveChoices) : mode)
  const draft = draftFor(intended)
  const edited = Boolean(query && !web.loading && !sameSearch(query, draft))
  const currentLabel = driveLabel(draft.drive, draft.theme)
  const editMode =
    intended === 'free' && !draft.theme ? homeDriveMode(state.driveChoices) : intended
  const visibleSpots = web.result
    ? visibleWebSpots(
        excludePromotedDuplicates(web.result.spots, excludedPromoted),
        state.hiddenWebSpots,
      )
    : []
  const count = visibleSpots.length + (promotedSearch ? promotedMatches.length : 0)
  const canJump = !!web.result && !web.previous && count > 0
  const jumpToCandidates = () => {
    const first = resultsRef.current?.querySelector<HTMLElement>('.card-title-button')
    if (!first) return
    first.focus({ preventScroll: true })
    first.scrollIntoView({ block: 'center' })
  }
  const available = web.recentResults.filter((r) => !r.query.purpose && r.query.drive)
  const compact = Boolean(
    web.result && !edited && !showFilters && region && !web.error && !web.loading,
  )
  const seasonal =
    query && !web.result?.spots.length && seasonalEmptyMessage(query, web.result?.seasonalOmitted)
  const searchResults = web.active ? (
    <WebSearchResults
      excludedPromoted={excludedPromoted}
      promotedMatches={promotedSearch ? promotedMatches : []}
      promotedSearch={promotedSearch}
      promotedHidden={promotedSearch && promotedMatches.length < matchingPromoted.length}
    />
  ) : null
  return (
    <div
      className={`screen discover-screen drive-home ${web.result && web.discoverTab === 'search' ? 'with-results' : ''}`}
    >
      <Header />
      <div className="page-pad">
        <h1 className="sr-only">見つける</h1>
        <DiscoverIntro />
        <div className="discover-tabs" role="tablist" aria-label="見つけるの表示">
          {(
            [
              ['search', '通常検索'],
              ['personal', 'あなたへのおすすめ'],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`${discoverTabsId}-${tab}-tab`}
              aria-controls={`${discoverTabsId}-${tab}-panel`}
              aria-selected={web.discoverTab === tab}
              tabIndex={web.discoverTab === tab ? 0 : -1}
              onClick={() => web.setDiscoverTab(tab)}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                event.preventDefault()
                const next =
                  event.key === 'Home'
                    ? 'search'
                    : event.key === 'End'
                      ? 'personal'
                      : tab === 'search'
                        ? 'personal'
                        : 'search'
                web.setDiscoverTab(next)
                document.getElementById(`${discoverTabsId}-${next}-tab`)?.focus()
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`${discoverTabsId}-search-panel`}
          aria-labelledby={`${discoverTabsId}-search-tab`}
          hidden={web.discoverTab !== 'search'}
        >
          {publicSearchOrigin && (
            <div className="drive-search-access">
              {web.needsParticipation && (
                <p role="alert">検索にはログイン、メール確認と参加コードの入力が必要です。</p>
              )}
              <button className="text-button" onClick={() => navigate('/search/access')}>
                AI検索の参加・ログイン
              </button>
            </div>
          )}
          <div
            className={`drive-home-controls${compact && canJump && !expandSearch ? ' results-condensed' : ''}`}
          >
            {canJump && (
              <div className="drive-jump-row">
                <button type="button" className="drive-jump" onClick={jumpToCandidates}>
                  候補を見る（{count}件）
                </button>
                {compact && (
                  <button
                    type="button"
                    className="text-button drive-expand"
                    aria-expanded={expandSearch}
                    onClick={() => setExpandSearch(!expandSearch)}
                  >
                    {expandSearch ? '閉じる' : '探し方を変更'}
                  </button>
                )}
              </div>
            )}
            <section className="drive-origin-card" aria-label="出発地と趣味・気分から探す">
              <div className="drive-origin-row">
                <MapPin size={19} aria-hidden="true" />
                <div className="drive-origin-label drive-shared-origin">
                  <strong>{originLabel}</strong>
                  <p className="drive-active-choices">
                    <span>{currentLabel || '自由入力'}</span> ／ 片道{state.driveChoices.duration}
                  </p>
                </div>
                <button
                  className="drive-origin-change"
                  aria-label="出発地を選ぶ・変更する"
                  data-focus-key="discover-region"
                  onClick={() => chooseOrigin(true)}
                >
                  出発地を変更
                </button>
              </div>
              <div className={`drive-quick-buttons ${compact ? 'compact' : ''}`}>
                <button className="drive-quick-edit" onClick={() => setQuickOpen(true)}>
                  <SlidersHorizontal size={17} />
                  条件を変更する
                </button>
                <button
                  type="button"
                  className="drive-quick-more"
                  aria-expanded={showFilters}
                  onClick={() => setShowFilters(!showFilters)}
                  aria-label="趣味・気分を編集"
                >
                  {compact ? '趣味・気分' : '趣味・気分を編集'}
                </button>
                {compact && (
                  <button
                    className="drive-repeat"
                    disabled={gps.loading}
                    aria-label="この出発地からドライブ先を探す"
                    onClick={() => query && retry(query)}
                  >
                    もう一度探す
                  </button>
                )}
              </div>
              {showFilters && (
                <>
                  <section className="drive-home-hobbies" aria-label="おすすめに使う趣味">
                    <Leaf size={20} aria-hidden="true" />
                    <p>{state.profile.interests.join('・') || '趣味は未選択'}</p>
                    <button
                      className="text-button"
                      onClick={() => setHobbyDraft(state.profile.interests)}
                    >
                      趣味を変更する
                    </button>
                  </section>
                  <section aria-label="おすすめに使う気分">
                    <div className="drive-home-hobbies">
                      <Sparkles size={20} aria-hidden="true" />
                      <p aria-live="polite">
                        {state.driveChoices.activities.length
                          ? `今日の気分を優先：${state.driveChoices.activities.join('・')}`
                          : '気分は未選択・趣味から検索'}
                      </p>
                      <button
                        className="text-button"
                        onClick={() => setMoodDraft(state.driveChoices.activities)}
                      >
                        気分を変更する
                      </button>
                    </div>
                    {state.driveChoices.activities.length > 0 && (
                      <button
                        className="text-button"
                        onClick={() => {
                          setManualMode('default')
                          update((s) => ({
                            ...s,
                            driveChoices: { ...s.driveChoices, activities: [] },
                          }))
                        }}
                      >
                        気分を解除
                      </button>
                    )}
                  </section>
                </>
              )}
              {gps.error && !locationOpen && !regionOpen && !web.active && (
                <p className={missingFix ? 'drive-location-help' : 'field-error'} role="alert">
                  {gps.error}
                </p>
              )}
              {edited && (
                <p className="drive-edited" role="status">
                  条件を変更しました。検索すると候補が更新されます。
                </p>
              )}
              {!compact && (
                <PrimaryButton
                  icon={MapPin}
                  disabled={web.loading || gps.loading}
                  onClick={() =>
                    missingFix
                      ? web.startHomeSearch({ retry: true, interactive: true })
                      : requestSearch(editMode)
                  }
                >
                  {gps.loading
                    ? '現在地を取得中…'
                    : web.loading
                      ? 'おすすめを探しています…'
                      : missingFix
                        ? '現在地を再取得して探す'
                        : region
                          ? 'この出発地からドライブ先を探す'
                          : '現在地からドライブ先を探す'}
                </PrimaryButton>
              )}
              {!region && (
                <button className="text-button centered" onClick={() => chooseOrigin('station')}>
                  駅を選んで探す
                </button>
              )}
            </section>
            <section
              className="drive-search-card drive-request-card"
              aria-labelledby="drive-request-heading"
            >
              <h2 className="sr-only" id="drive-request-heading">
                気分・希望から探す
              </h2>
              <div className="drive-method-switch" role="group" aria-label="気分・希望の入力方法">
                <button
                  type="button"
                  aria-pressed={searchMethod === 'free'}
                  aria-controls={`${searchMethodId}-free`}
                  onClick={() => setSearchMethod('free')}
                >
                  <PencilLine size={18} aria-hidden="true" />
                  自由に書く
                </button>
                <button
                  type="button"
                  aria-pressed={searchMethod === 'conditions'}
                  aria-controls={`${searchMethodId}-conditions`}
                  onClick={() => setSearchMethod('conditions')}
                >
                  <SlidersHorizontal size={18} aria-hidden="true" />
                  気分から選ぶ
                </button>
              </div>
              <div id={`${searchMethodId}-free`} hidden={searchMethod !== 'free'}>
                <form
                  className="drive-free-search"
                  onSubmit={(e) => {
                    e.preventDefault()
                    requestSearch('free')
                  }}
                >
                  <label className="field-label">
                    <span className="sr-only">気になる場所や、したいこと</span>
                    <textarea
                      aria-label="お出かけを検索"
                      value={state.discover.search}
                      maxLength={80}
                      rows={1}
                      placeholder="例　海の見えるカフェ"
                      onChange={(e) => {
                        setManualMode('free')
                        patch({ search: e.target.value })
                      }}
                    />
                  </label>

                  <PrimaryButton type="submit" icon={Search} disabled={web.loading}>
                    この希望で探す
                  </PrimaryButton>
                </form>
              </div>
              <div id={`${searchMethodId}-conditions`} hidden={searchMethod !== 'conditions'}>
                <form
                  className="drive-mood-search"
                  onSubmit={(e) => {
                    e.preventDefault()
                    requestSearch('conditions')
                  }}
                >
                  <DriveConditions
                    value={state.driveChoices}
                    onChange={(driveChoices) => {
                      setManualMode('conditions')
                      update((s) => ({ ...s, driveChoices }))
                    }}
                  />
                  <PrimaryButton type="submit" icon={Search} disabled={web.loading}>
                    選んだ条件で探す
                  </PrimaryButton>
                  <p className="small muted">
                    自由入力とは別の検索です。ここで選んだ条件を出発地と組み合わせて探します。
                  </p>
                </form>
              </div>
              {available.length > 1 && (
                <div className="chips wrap drive-results-switch" aria-label="表示する検索結果">
                  {(
                    [
                      ['default', '趣味のおすすめ'],
                      ['free', '自由入力の結果'],
                      ['conditions', '条件の結果'],
                    ] as const
                  )
                    .filter(([driveMode]) =>
                      available.some((r) => r.query.drive?.mode === driveMode),
                    )
                    .map(([driveMode, label]) => (
                      <Chip
                        key={driveMode}
                        selected={mode === driveMode}
                        onClick={() => {
                          patch({ driveMode })
                          setManualMode(null)
                          document.getElementById('app-scroll')?.scrollTo(0, 0)
                          setSearchMethod('free')
                          setSamples(false)
                        }}
                      >
                        {label}
                      </Chip>
                    ))}
                </div>
              )}
            </section>
          </div>
          <div className="drive-home-feed" ref={resultsRef}>
            {web.result && !web.previous && (
              <DriveResultSummary
                result={web.result}
                edited={edited}
                restored={web.restored}
                disabled={web.loading}
                spots={visibleSpots}
                count={count}
                onRepeat={() => retry(web.result!.query)}
              />
            )}
            {web.error && (
              <p role="alert" className="notice web-search-error">
                {web.error}
              </p>
            )}
            {web.loading && web.searchPhase !== 'preparing' && (
              <div className="notice" role="status">
                {web.waiting
                  ? '前の検索が終わるのを待っています。このままお待ちください。'
                  : '候補を探しています。最大2分ほどかかる場合があります。'}
                {web.waiting && (
                  <button className="text-button" onClick={web.cancelSearch}>
                    待機をやめる
                  </button>
                )}
              </div>
            )}
            {!web.error && searchResults}
            {!web.loading &&
              (web.error ||
                (web.result?.spots.length === 0 &&
                  (!promotedSearch || !promotedMatches.length))) && (
                <div className="search-recovery">
                  {!web.error &&
                    !seasonal &&
                    query?.drive &&
                    query.drive.mode !== 'events' &&
                    query.drive.duration === '1時間以内' && (
                      <button
                        className="text-button"
                        onClick={() =>
                          retry({ ...query, drive: { ...query.drive!, duration: '1〜2時間' } })
                        }
                      >
                        片道1〜2時間で探す
                      </button>
                    )}
                  {web.submittedQuery && !web.needsParticipation && (
                    <button className="text-button" onClick={() => retry(web.submittedQuery!)}>
                      同じ条件でもう一度探す
                    </button>
                  )}
                  {seasonal &&
                    query?.drive?.mode === 'default' &&
                    !query.drive.hobbies.includes('自然') && (
                      <button
                        className="text-button"
                        onClick={() =>
                          retry({
                            ...query,
                            drive: { ...query.drive!, hobbies: [...query.drive!.hobbies, '自然'] },
                          })
                        }
                      >
                        「自然」も含めて探す
                      </button>
                    )}
                  <button className="text-button" onClick={() => setQuickOpen(true)}>
                    条件を見直す
                  </button>
                </div>
              )}
            {web.previous && query && (
              <p className="drive-previous">前の検索結果　{queryLabel(query)}</p>
            )}
            {web.error && searchResults}
            {!web.result &&
              !web.loading &&
              !web.error &&
              !web.canRestore &&
              state.savedWebSpots.length > 0 && (
                <p className="small muted">
                  保存した場所は「行きたい」から確認できます。新しい候補は検索ボタンで探せます。
                </p>
              )}
            {!web.result && !web.loading && !web.error && web.canRestore && (
              <button className="text-button centered" onClick={() => void web.restoreComparison()}>
                前回の候補を見る
              </button>
            )}
            <details className="drive-privacy small muted">
              <summary>現在地の使い方</summary>
              <p>
                現在地は約100m単位に丸め、趣味・気分の検索条件とともに接続先のAI（OpenAI・Anthropic、またはGoogleのGemini）に、経路計算のためGoogle
                Mapsに送ります。Brave検索では、近くの駅・地域名と検索条件をBraveへ送ります。車探しにも使います。地図を開くと、地図の配信元に表示する区画が伝わります。移動は追跡せず、位置は保存・共有しません。取得から10分経つか、再読み込みや終了で位置を破棄します。
              </p>
            </details>
          </div>
          {source === 'sample' && !web.active && (
            <>
              <button className="text-button centered" onClick={() => setSamples(!samples)}>
                {samples ? '操作用サンプルを閉じる' : '操作用サンプルを見る'}
              </button>
              {samples && (
                <>
                  <SampleNote>
                    操作確認用の既存サンプルです。現在地からの検索結果ではありません。
                  </SampleNote>
                  <div className="event-list">
                    {sampleOutings.map((o) => (
                      <EventCard key={o.id} outing={o} />
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          <button className="sns-banner" onClick={() => setSns(true)}>
            <span className="sns-banner-icon">
              <Link2 size={21} />
            </span>
            <span>
              <strong>SNSで見つけた「行きたい」も。</strong>
              <small>リンクを貼って、楽しみをひとつ追加</small>
            </span>
            <Plus size={18} />
          </button>
          <button className="car-banner" onClick={cars.open}>
            <CarFront size={31} />
            <span>
              <strong>{cars.label}</strong>
              <small>レンタカー・カーシェアの場所を確認</small>
            </span>
            <ArrowRight size={18} />
          </button>
          <DriveGuideEntry />
        </div>
        <div
          role="tabpanel"
          id={`${discoverTabsId}-personal-panel`}
          aria-labelledby={`${discoverTabsId}-personal-tab`}
          hidden={web.discoverTab !== 'personal'}
        >
          <PersonalRecommendations
            excludedPromoted={excludedPromoted}
            departure={selected ? selected.name + '駅' : gps.fix ? '現在地' : undefined}
            onRefresh={() => {
              if (!gps.loading && !web.loading && region) begin(draftFor(editMode))
            }}
            onSearch={() => {
              web.setDiscoverTab('search')
              document.getElementById(`${discoverTabsId}-search-tab`)?.focus()
            }}
          />
        </div>
      </div>
      {quickOpen && (
        <QuickDriveEdit
          origin={originLabel}
          duration={state.driveChoices.duration}
          hobbies={state.profile.interests}
          mode={editMode}
          currentLabel={currentLabel}
          onClose={() => setQuickOpen(false)}
          onSearch={(interests, duration, nextMode) => {
            const driveChoices = {
              ...state.driveChoices,
              duration,
              activities: nextMode === 'default' ? [] : state.driveChoices.activities,
            }
            update((s) => ({ ...s, profile: { ...s.profile, interests }, driveChoices }))
            setQuickOpen(false)
            setSearchMethod('free')
            begin(draftFor(nextMode, interests, driveChoices))
          }}
        />
      )}
      {sns && <SnsSheet onClose={() => setSns(false)} />}
      {hobbyDraft && (
        <BottomSheet title="趣味を変更する" onClose={() => setHobbyDraft(null)}>
          <HobbyChoices value={hobbyDraft} onChange={setHobbyDraft} />
          <PrimaryButton
            onClick={() => {
              update((s) => ({ ...s, profile: { ...s.profile, interests: hobbyDraft } }))
              setManualMode(homeDriveMode(state.driveChoices))
              setHobbyDraft(null)
            }}
          >
            この趣味にする
          </PrimaryButton>
        </BottomSheet>
      )}
      {moodDraft && (
        <BottomSheet title="気分を変更する" onClose={() => setMoodDraft(null)}>
          <MoodChoices hobbyFallback value={moodDraft} onChange={setMoodDraft} />
          <p className="small muted">変更後に出発地の検索ボタンを押すと、結果を更新します。</p>
          <PrimaryButton
            onClick={() => {
              update((s) => ({ ...s, driveChoices: { ...s.driveChoices, activities: moodDraft } }))
              setManualMode(moodDraft.length ? 'conditions' : 'default')
              setMoodDraft(null)
            }}
          >
            この気分にする
          </PrimaryButton>
        </BottomSheet>
      )}
      {regionOpen && (
        <DiscoveryRegionSheet
          preferStation={regionOpen === 'station'}
          value={state.discover.region}
          originId={state.profile.stationId}
          stationId={state.discover.stationId}
          onSave={(region, stationId) => {
            triedAuto.current = true
            patch({ region, stationId })
          }}
          onClose={() => setRegionOpen(false)}
        />
      )}
      {locationOpen && (
        <BottomSheet
          title="現在地からドライブ先を探す"
          onClose={() => {
            gps.cancel()
            setLocationOpen(false)
            setAcquired(false)
          }}
        >
          <p className="body-copy">
            現在地を一度取得し、その地点からドライブ先を探します。許可したあとに検索し、候補をホームに表示します。
          </p>
          {locationIntent === 'default' && (
            <p className="body-copy">
              {state.driveChoices.activities.length
                ? `優先する気分：${state.driveChoices.activities.join('・')}`
                : state.profile.interests.length
                  ? `検索に使う趣味：${state.profile.interests.join('・')}`
                  : '趣味は未選択のため、ジャンルを限定せずに探します。'}
            </p>
          )}
          <p className="small muted">
            約100m単位に丸めた位置と検索条件を接続先のAI（OpenAI・Anthropic、またはGoogleのGemini）へ、経路計算が有効な場合はGoogle
            Mapsへ送ります。Brave検索を利用する場合は、近くの駅・地域名と検索条件をBraveへ送ります。車探しにも使い、地図を開くと地図の配信元に表示する区画が伝わります。位置は端末・検索履歴・共有リストに保存せず、移動を追跡しません。取得から10分間だけメモリ内で利用します。一時的なタブ・アプリの切り替えでは検索を続け、再読み込みや終了で位置を破棄します。
          </p>
          <p className="small muted">
            記録から好みを見つけられる場合は、あなた向けの候補も追加で検索します。
          </p>
          {gps.error && (
            <p className="field-error" role="alert">
              {gps.error}
            </p>
          )}
          <PrimaryButton
            icon={MapPin}
            disabled={gps.loading || web.loading}
            onClick={async () => {
              if (await gps.locate()) {
                setLocationOpen(false)
                setAcquired(true)
              }
            }}
          >
            {gps.loading ? '現在地を取得中…' : '現在地を取得して検索'}
          </PrimaryButton>
          <PrimaryButton
            variant="secondary"
            onClick={() => {
              gps.cancel()
              setLocationOpen(false)
              setRegionOpen('station')
            }}
          >
            現在地を使わず、駅から探す
          </PrimaryButton>
        </BottomSheet>
      )}
    </div>
  )
}
export function EventDetail() {
  const { outings, source } = useContent()
  const now = useContentTime()
  const { id } = useParams()
  const outing = outings.find((o) => o.id === id)
  const navigate = useNavigate()
  const location = useLocation()
  const back = useBack(location.state?.tab === 'visited' ? '/visited' : '/discover')
  const { state, update, toggleEvent, toast } = useApp()
  const [external, setExternal] = useState<'official' | 'map' | 'sns' | null>(null)
  const [goalOpen, setGoalOpen] = useState(false)
  const saved = state.savedEvents.includes(id ?? '')
  if (!outing)
    return (
      <>
        <Header back={back} title="お出かけ" />
        <EmptyState
          title="お出かけが見つかりません"
          description="一覧から、別のお出かけを探せます。"
          action="見つけるに戻る"
          onAction={() => navigate('/discover')}
        />
      </>
    )
  const status = evaluateOuting(outing, now)
  if (status.state === 'withdrawn')
    return (
      <div className="screen">
        <Header back={back} title="お出かけ" />
        <div className="page-pad">
          <h1>このお出かけは掲載停止中です</h1>
          <OutingStatus outing={outing} detail />
          <p className="body-copy">以前の紹介・写真・アクセス情報は表示していません。</p>
          {saved && (
            <PrimaryButton variant="secondary" onClick={() => toggleEvent(outing.id)}>
              行きたいから外す
            </PrimaryButton>
          )}
          <PrimaryButton onClick={() => navigate('/discover')}>ほかのお出かけを探す</PrimaryButton>
        </div>
      </div>
    )
  const goal = state.goals[outing.id] ?? { companion: state.profile.companion, when: '', note: '' }
  const setGoal = (patch: Partial<typeof goal>) =>
    update((s) => ({ ...s, goals: { ...s.goals, [outing.id]: { ...goal, ...patch } } }))
  return (
    <div className="screen event-detail">
      <div className="detail-hero">
        <OutingImage outing={outing} />
        <div className="detail-hero-shade" />
        <div className="detail-hero-actions">
          <IconButton icon={ArrowLeft} label="戻る" onClick={back} />
          <div>
            <IconButton
              icon={Heart}
              label={saved ? '行きたいから外す' : '行きたいに保存'}
              className={saved ? 'heart-active' : ''}
              aria-pressed={saved}
              onClick={() => toggleEvent(outing.id)}
            />
            <IconButton
              icon={MoreHorizontal}
              label="情報源を確認"
              onClick={() => setExternal('official')}
            />
          </div>
        </div>
        <span className="hero-label">{outing.mood}</span>
      </div>
      <div className="detail-body page-pad">
        <OutingPhotoCredit outing={outing} />
        <div className="tags">
          {outing.tags.map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
          <Tag tone="neutral">サンプル</Tag>
        </div>
        <h1>{outing.title}</h1>
        <p className="detail-subtitle">{outing.subtitle}</p>
        <OutingStatus outing={outing} detail />
        <div className="detail-meta">
          <p>
            <MapPin size={15} />
            {outing.area}
          </p>
          <p>
            <CalendarDays size={15} />
            {status.dateLabel}
          </p>
        </div>
        <p className="body-copy">{outing.description}</p>
        <PrimaryButton
          icon={Heart}
          variant={saved ? 'secondary' : 'primary'}
          onClick={() => (saved ? navigate('/saved') : toggleEvent(outing.id))}
        >
          {saved ? '行きたいに保存済み・一覧を見る' : '行きたいに保存'}
        </PrimaryButton>
        {saved && (
          <button className="text-button" onClick={() => toggleEvent(outing.id)}>
            外す
          </button>
        )}
        <PrimaryButton variant="secondary" icon={MapPin} onClick={() => setExternal('map')}>
          地図・アクセスを確認
        </PrimaryButton>
        <VisitButton destination={outingDestination(outing)} />
        <ShareCandidateButton candidate={fromOuting(outing, now)} />
        <button className="text-button goal-link" onClick={() => setGoalOpen(true)}>
          <Plus size={15} />
          誰と・いつ・何をしたいかをメモ
        </button>
        <div className="divider" />
        <SectionHeading
          title="このお出かけに向けて"
          subtitle="楽しみが見つかったら、あなたのペースで。"
        />
        <DrivePreparation
          destination={outing.title}
          goal={goal.note || outing.title}
          outingId={outing.id}
        />
        <div className="divider" />
        <ArrivalTeaser outingId={outing.id} />
        <OutingConditions outingId={outing.id} />
        <SectionHeading title="お出かけの基本情報" />
        <InfoRows
          rows={[
            ['開催状態', `${outingStateLabels[status.state]}（サンプル）`],
            ['日時・期間', status.dateLabel],
            ['開催地', outing.area],
            ['料金', outing.price],
            ['参加・予約条件', '未確認'],
            ['主催者・施設', 'サンプルのため未確認'],
            ['駐車場・車での所要時間', '要確認'],
            ['発見元', `${outing.source}（サンプル）`],
            [
              '情報確認日',
              status.checkedAt ? `${status.checkedAt}（架空の確認記録）` : '再確認が必要です',
            ],
          ]}
        />
        <PrimaryButton
          variant="secondary"
          icon={ExternalLink}
          onClick={() => setExternal('official')}
        >
          公式情報を見る
        </PrimaryButton>
        {['X', 'TikTok'].includes(outing.source) && (
          <PrimaryButton variant="ghost" icon={Link2} onClick={() => setExternal('sns')}>
            関連SNS投稿を見る
          </PrimaryButton>
        )}
        <SampleNote />
      </div>
      {external && (
        <ExternalModal
          title={outing.title}
          kind={external}
          request={{
            type: 'listing',
            catalogSource: source,
            kind: external,
            links: outing.links,
            stopped: outing.lifecycle?.availability === 'withdrawn',
          }}
          onClose={() => setExternal(null)}
        />
      )}
      {goalOpen && (
        <BottomSheet title="このお出かけのメモ" onClose={() => setGoalOpen(false)}>
          <label className="field-label">
            誰と行きたい？
            <input
              value={goal.companion}
              onChange={(e) => setGoal({ companion: e.target.value })}
              placeholder="恋人・パートナー"
            />
          </label>
          <label className="field-label">
            いつ頃？
            <input
              value={goal.when}
              onChange={(e) => setGoal({ when: e.target.value })}
              placeholder="10月の週末"
            />
          </label>
          <label className="field-label">
            実現したいこと
            <textarea
              value={goal.note}
              onChange={(e) => setGoal({ note: e.target.value })}
              placeholder="湖のそばで、のんびり過ごしたい"
            />
          </label>
          <PrimaryButton
            onClick={() => {
              if (!saved) update((s) => ({ ...s, savedEvents: [...s.savedEvents, outing.id] }))
              toast('お出かけのメモを保存しました')
              setGoalOpen(false)
            }}
          >
            メモを保存
          </PrimaryButton>
        </BottomSheet>
      )}
    </div>
  )
}
