import { WebSpotSeason } from '../components/WebSpotSeason'
import { filterSeasonalResult, preferCurrentSeasons } from '../domain/seasonalSearch'
import { selectSeasonalVariants } from '../domain/seasonalVariants'
import { japanDate } from '../domain/dates'
import { GoogleSearchAttribution } from '../components/GoogleSearchAttribution'
import { VisitButton } from '../components/VisitButton'
import { webDestination } from '../domain/visitedPlaces'
import { WebEventSchedule } from '../components/WebEventSchedule'
import { WebSpotFacts } from '../components/WebSpotFacts'
import { TravelInformation } from '../components/DriveTravelInfo'
import { WebSpotReservation } from '../components/WebSpotReservation'
import { RestStops } from '../components/RestStops'
import { RouteComparison } from '../components/RouteComparison'
import { SpotDirections } from '../components/SpotDirections'
import { DrivePreparation } from '../components/DrivePreparation'
import { RecommendationBadges, RecommendationFeatures } from '../components/RecommendationFeedback'
import { providerNames } from '../domain/recommendations'
import { ShareCandidateButton } from '../sharing/components'
import { fromWebSpot } from '../sharing/candidates'
import { ArrowLeft, CheckCircle2, Heart, RotateCcw } from 'lucide-react'
import { useRef } from 'react'
import type { WebSpot, WebSearchResult } from '../domain/webSearch'
import { sameWebSpot } from '../domain/webSearch'
import { queryLabel } from '../domain/driveSummary'
import { matchingSearch } from '../domain/savedSearch'
import { railStation, stationLabel } from '../domain/railStations'
import { mergePlace } from '../domain/placeIdentity'
import { withStoredCategories } from '../domain/placeCategoryState'
import { PlaceCategoryEditor } from '../components/PlaceCategoryEditor'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../state/AppState'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'
import { useWebSearch } from '../state/WebSearchState'
import {
  EmptyState,
  Header,
  IconButton,
  PrimaryButton,
  SectionHeading,
  useBack,
} from '../components/ui'
import {
  WebSpotLabels,
  WebSpotImage,
  WebSpotSource,
  WebSpotStatus,
  searchDate,
} from '../components/WebSpotCard'
import './savedSpots.css'

function RepeatSearch({ query }: { query?: WebSearchResult['query'] }) {
  const navigate = useNavigate()
  const { loading } = useWebSearch()
  const drive = query?.drive
  if (!query || !drive || drive.mode === 'events' || query.purpose) return null
  const station = railStation(query.stationId)
  const repeat = Boolean(station || query.location)
  return (
    <section className="repeat-spot-search">
      <h2>もう一度、周辺の候補を探す</h2>
      <p>{queryLabel(query)}</p>
      <PrimaryButton
        icon={RotateCcw}
        variant="secondary"
        disabled={loading}
        onClick={() => navigate('/discover', { state: { repeatMode: drive.mode } })}
      >
        {repeat ? '同じ条件で探し直す' : '出発地を選んで探す'}
      </PrimaryButton>
      <p className="small muted">新しい検索では、候補が変わることがあります。</p>
    </section>
  )
}

export function WebSpotDetail() {
  const sync = usePersonalSync()
  const { id } = useParams()
  const { state, storageProtected } = useApp()
  const { result, personal, toggleSaved, savedSpots, recentResults } = useWebSearch()
  const navigate = useNavigate()
  const location = useLocation()
  const tab = location.state?.tab
  const back = useBack(
    tab === 'map'
      ? '/map'
      : tab === 'visited'
        ? '/visited'
        : tab === 'saved'
          ? '/saved'
          : '/discover',
  )
  const visited = state.visitedPlaces.find((place) => place.kind === 'web' && place.id === id)
  const visitedSpot = visited?.kind === 'web' ? visited.spot : undefined
  const original = state.savedWebSpots.find((s) => s.id === id) ?? visitedSpot
  const fromList = ['saved', 'visited', 'map'].includes(tab)
  // Never substitute an unrelated search's departure or travel time for the saved snapshot.
  const matched = fromList && original ? matchingSearch(recentResults, original) : undefined
  const searchResults = location.state?.personal
    ? [personal?.result, result]
    : [result, personal?.result]
  const sourceResult = fromList
    ? matched?.result
    : searchResults.find((r) =>
        r?.spots.some((s) => s.id === id || (original && sameWebSpot(s, original))),
      )
  const found =
    matched?.spot ??
    sourceResult?.spots.find((s) => s.id === id || (original && sameWebSpot(s, original)))
  const stored = savedSpots.find((s) => s.id === id || (original && sameWebSpot(s, original)))
  const merged =
    stored && found
      ? fromList
        ? {
            ...mergePlace(stored, found),
            travel: found.travel,
            googleRating: found.googleRating,
            googlePhoto: found.googlePhoto,
          }
        : mergePlace(found, stored)
      : (stored ?? found ?? visitedSpot)
  // Saved evidence must not reintroduce an expired search purpose into a current result.
  const preferred = merged?.seasonalVariants
    ? preferCurrentSeasons(merged.seasonalVariants, japanDate(new Date()))
    : undefined
  const current =
    merged && found && sourceResult && !fromList
      ? filterSeasonalResult({ ...sourceResult, spots: [merged] }).spots[0]
      : merged && preferred
        ? selectSeasonalVariants(merged, (variant) => preferred.includes(variant))
        : merged
  // Keep this view usable after removing a saved item, until leaving the screen.
  const last = useRef<{ id: string | undefined; spot: WebSpot } | null>(null)
  if (current) last.current = { id, spot: current }
  const snapshot = current ?? (last.current && last.current.id === id ? last.current.spot : null)
  const spot = snapshot ? withStoredCategories(snapshot, state) : null
  const saved = Boolean(spot && state.savedWebSpots.some((s) => sameWebSpot(s, spot)))
  if (!spot)
    return (
      <div className="screen">
        <Header back title="Webで見つけた候補" />
        <EmptyState
          title="この候補を表示できません"
          description="未保存の検索結果は、再読み込みすると消えます。「行きたい」や「行ったところ」に保存した候補から開くか、検索画面へ戻ってください。"
          action="行きたいを見る"
          onAction={() => navigate('/saved')}
        />
      </div>
    )
  const station = railStation(sourceResult?.query.stationId)
  const origin = station
    ? stationLabel(station)
    : sourceResult?.query.location
      ? '検索時の現在地付近'
      : undefined
  return (
    <div className="screen event-detail spot-detail">
      <header className="detail-hero-actions">
        <button className="text-button" aria-label="戻る" onClick={back}>
          <ArrowLeft size={20} aria-hidden="true" />
          {tab === 'saved'
            ? '行きたい'
            : tab === 'visited'
              ? '行ったところ'
              : tab === 'map'
                ? '地図'
                : 'おすすめ'}
          に戻る
        </button>
        <IconButton
          icon={Heart}
          label={saved ? '行きたいから外す' : '行きたいに保存'}
          aria-pressed={saved}
          disabled={storageProtected}
          className={saved ? 'heart-active' : ''}
          onClick={() => toggleSaved(spot)}
        />
      </header>
      <div className="detail-hero">
        <WebSpotImage spot={spot} eager />
      </div>
      <div className="detail-body page-pad">
        <h1>{spot.name}</h1>
        <div className="spot-location">
          <p>{spot.area}</p>
          <WebSpotLabels spot={spot} personal={sourceResult?.query.purpose === 'preferences'} />
          {spot.mode === 'sample' && <WebSpotStatus spot={spot} />}
        </div>
        <p className="body-copy">{spot.summary}</p>
        {saved ? (
          <div className="saved-spot-actions">
            <PrimaryButton
              icon={CheckCircle2}
              variant="secondary"
              onClick={() => (tab === 'saved' ? back() : navigate('/saved'))}
            >
              行きたいに保存済み・一覧を見る
            </PrimaryButton>
            <button
              className="text-button"
              disabled={storageProtected}
              onClick={() => toggleSaved(spot)}
            >
              外す
            </button>
          </div>
        ) : (
          <PrimaryButton icon={Heart} disabled={storageProtected} onClick={() => toggleSaved(spot)}>
            行きたいに保存
          </PrimaryButton>
        )}
        <p className="small muted spot-storage">
          {sync?.enabled ? 'ログイン中のアカウントに同期します。' : 'この端末に保存します。'}
        </p>
        <WebSpotFacts spot={spot} origin={origin} saved={saved} />
        <SpotDirections spot={spot} query={sourceResult?.query} />
        {fromList && <RepeatSearch query={sourceResult?.query} />}
        <VisitButton destination={webDestination(spot)} />
        <section className="spot-checks">
          <h2>出かける前に確かめること</h2>
          <p>
            {spot.mode === 'sample'
              ? '架空の検索サンプルです。出典リンクも動作確認用です。'
              : '営業時間・料金・駐車場の入口は未確認です。施設の公式サイトなどで最新情報をご確認ください。'}
          </p>
          <WebSpotReservation spot={spot} />
          <WebEventSchedule spot={spot} />
          <WebSpotSeason spot={spot} />
          {spot.mode === 'live' && <WebSpotStatus spot={spot} />}
          <p className="small muted">
            AIが検索情報を整理しました。検索日時は{searchDate(spot.retrievedAt)}
            です（情報の確認日ではありません）。
          </p>
          <WebSpotSource spot={spot} />
          <TravelInformation />
          {found && sourceResult?.searchAttribution && (
            <GoogleSearchAttribution html={sourceResult.searchAttribution.html} />
          )}
        </section>
        <DrivePreparation destination={spot.name} query={sourceResult?.query} />
        <RouteComparison spot={spot} query={sourceResult?.query} />
        <RestStops spot={spot} query={sourceResult?.query} />
        <ShareCandidateButton candidate={fromWebSpot(spot)} />
        <PlaceCategoryEditor spot={spot} />
        <SectionHeading title={spot.event ? 'イベントを提案した理由' : '希望に合うと考えた理由'} />
        <RecommendationBadges spot={spot} />
        {spot.recommendations ? (
          spot.recommendations.map((r) => (
            <div className="recommendation-reason" key={r.provider}>
              <h3>{providerNames[r.provider]}の提案理由</h3>
              <p className="body-copy">{r.reason}</p>
            </div>
          ))
        ) : (
          <p className="body-copy">{spot.matchReason}</p>
        )}
        <RecommendationFeatures spot={spot} />
      </div>
    </div>
  )
}
